// A fake browser: sites on pbefocus.com subdomains, each embedding its own copy of the hub, all hub
// copies sharing one storage area (as browsers give every pbefocus.com subdomain one partition).
import { Y } from "./yjs.mjs";
import { startHub } from "../../shared/teams/hub-core.js";
import { connectTeams } from "../../shared/teams/client.js";

export { Y };
export const tick = () => new Promise((r) => setTimeout(r, 10));

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    failWrites: false,
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (this.failWrites) throw new Error("QuotaExceededError");
      map.set(k, String(v));
    },
  };
}

function fakeWindow() {
  const handlers = {};
  return {
    parent: {},
    addEventListener: (type, fn) => (handlers[type] = handlers[type] || []).push(fn),
    fire: (type, event) => (handlers[type] || []).forEach((fn) => fn(event)),
  };
}

// One hub partition; every hub copy hears storage events for the others' writes
export function hubPartition(initial = {}) {
  const data = memoryStorage(initial);
  const hubs = [];
  const channels = [];
  return {
    data,
    hubs,
    // A BroadcastChannel between the hub copies (delivers to every other copy, asynchronously)
    channel() {
      const me = { onmessage: null, postMessage(message) {
        for (const other of channels) if (other !== me) setTimeout(() => other.onmessage?.({ data: structuredClone(message) }), 0);
      } };
      channels.push(me);
      return me;
    },
    storageFor(win) {
      return {
        getItem: (k) => data.getItem(k),
        setItem(k, v) {
          data.setItem(k, v);
          for (const other of hubs) if (other !== win) other.fire("storage", { key: k });
        },
      };
    },
  };
}

const open = [];
export function closeAll() {
  open.splice(0).forEach((c) => c.close());
}

export function site(origin, partition, { storage = memoryStorage(), hubLoads = true, readOnly = false } = {}) {
  const doc = {
    body: {
      appendChild(frame) {
        if (hubLoads) setTimeout(() => frame.load(), 1);
      },
    },
    createElement() {
      const listeners = {};
      let hubWin = null;
      if (hubLoads) {
        hubWin = fakeWindow();
        partition.hubs.push(hubWin);
        startHub({ win: hubWin, storage: partition.storageFor(hubWin), Y, channel: partition.channel() });
      }
      return {
        style: {},
        setAttribute() {},
        addEventListener: (t, fn) => (listeners[t] = fn),
        load: () => listeners.load?.(),
        contentWindow: {
          postMessage(data, targetOrigin, ports) {
            if (targetOrigin !== "https://pbefocus.com") throw new Error("wrong hub origin " + targetOrigin);
            hubWin.fire("message", { origin, source: hubWin.parent, data, ports });
          },
        },
      };
    },
  };
  const client = connectTeams({ document: doc, storage, Y, readOnly });
  open.push(client);
  return client;
}

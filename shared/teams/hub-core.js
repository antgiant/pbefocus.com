// The logic of hub.html, kept apart so it can be tested without a browser.
import { SCHEMA, merge, normalize, sameState } from "./model.js";

export const HUB_KEY = "pbe-teams:v1";
const MAX_MESSAGE = 300000;
// Only pages on pbefocus.com and its subdomains, over https
export const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*pbefocus\.com$/;

export function startHub({ win, storage }) {
  const ports = new Set();

  function load() {
    try {
      return normalize(JSON.parse(storage.getItem(HUB_KEY)));
    } catch {
      return normalize(null);
    }
  }

  function save(state) {
    try {
      storage.setItem(HUB_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function broadcast(state, except) {
    for (const port of ports) {
      if (port !== except) port.postMessage({ type: "pbe-teams:state", state });
    }
  }

  function handle(port, data) {
    if (!data || typeof data !== "object") return;
    if (data.type === "pbe-teams:put") {
      if (JSON.stringify(data.state ?? null).length > MAX_MESSAGE) {
        port.postMessage({ type: "pbe-teams:error", id: data.id, error: "too_large" });
        return;
      }
      const before = load();
      const after = merge(before, data.state);
      const changed = !sameState(before, after);
      const saved = !changed || save(after);
      port.postMessage({ type: "pbe-teams:state", id: data.id, state: after, saved });
      if (changed) broadcast(after, port);
    } else if (data.type === "pbe-teams:get") {
      port.postMessage({ type: "pbe-teams:state", id: data.id, state: load() });
    }
  }

  function onMessage(event) {
    if (!ALLOWED_ORIGIN.test(event.origin)) return;
    if (event.source !== win.parent) return;
    if (event.data?.type !== "pbe-teams:connect" || event.data.schema !== SCHEMA || !event.ports?.[0]) return;
    const port = event.ports[0];
    ports.add(port);
    port.onmessage = (e) => handle(port, e.data);
    port.postMessage({ type: "pbe-teams:state", state: load(), hello: true });
  }

  // Another tab's copy of the hub saved a change: pass it on to the site that embeds this one
  function onStorage(event) {
    if (event.key === HUB_KEY) broadcast(load());
  }

  win.addEventListener("message", onMessage);
  win.addEventListener("storage", onStorage);
  return { load, ports };
}

// Site-side helper for the shared team and block settings. Vendor a copy into each site (the
// same way brand.css is copied) next to model.js, then:
//
//   import { connectTeams } from "./teams/client.js";
//   const teams = connectTeams();
//   teams.subscribe((state) => render(state));      // runs now and after every change, from any site
//   teams.update((state) => select(state, { teamId })); // changes it everywhere
//
// The site keeps its own copy too, so it works offline, in private browsing, or when the hub
// can't load; that copy is merged into the hub the next time it connects.

import { SCHEMA, merge, normalize, sameState } from "./model.js";

const DEFAULT_HUB = "https://pbefocus.com/shared/teams/hub.html";
const CACHE_KEY = "pbe-teams-cache:v1";
const HUB_TIMEOUT_MS = 4000;

export function connectTeams({ hubUrl = DEFAULT_HUB, storage = globalThis.localStorage, document: doc = globalThis.document, readOnly = false } = {}) {
  const listeners = new Set();
  let state = readCache();
  let port = null;
  let status = "connecting"; // "connecting" | "shared" | "this-site-only"
  let frame = null;
  let timer = null;
  let channel = null;

  function readCache() {
    try {
      return normalize(JSON.parse(storage?.getItem(CACHE_KEY)));
    } catch {
      return normalize(null);
    }
  }

  function writeCache() {
    try {
      storage?.setItem(CACHE_KEY, JSON.stringify(state));
    } catch {
      // No storage: the settings still work for this visit
    }
  }

  function emit() {
    for (const fn of listeners) {
      try {
        fn(state, status);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function accept(incoming) {
    const next = merge(state, incoming);
    const changed = !sameState(state, next);
    state = next;
    writeCache();
    // The hub may lack changes made here while it was out of reach
    if (port && !sameState(next, incoming)) port.postMessage({ type: "pbe-teams:put", state: next });
    return changed;
  }

  const ready = new Promise((resolve) => {
    if (!doc?.createElement || !hubUrl) {
      status = "this-site-only";
      resolve(status);
      return;
    }
    frame = doc.createElement("iframe");
    frame.src = hubUrl;
    frame.title = "PBEfocus.com shared settings";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
    timer = setTimeout(() => {
      if (status === "connecting") {
        status = "this-site-only";
        emit();
        resolve(status);
      }
    }, HUB_TIMEOUT_MS);
    frame.addEventListener("load", () => {
      channel = new MessageChannel();
      channel.port1.onmessage = (event) => {
        const data = event.data;
        if (data?.type !== "pbe-teams:state") return;
        if (!port) {
          port = channel.port1;
          status = "shared";
          clearTimeout(timer);
          accept(data.state);
          emit();
          resolve(status);
        } else if (accept(data.state)) {
          emit();
        }
      };
      frame.contentWindow.postMessage({ type: "pbe-teams:connect", schema: SCHEMA }, new URL(hubUrl).origin, [channel.port2]);
    });
    (doc.body || doc.documentElement).appendChild(frame);
  });

  return {
    ready,
    get state() {
      return state;
    },
    get status() {
      return status;
    },
    subscribe(fn) {
      listeners.add(fn);
      fn(state, status);
      return () => listeners.delete(fn);
    },
    // fn gets the current state and returns the changed one (use putTeam, select and the rest from model.js)
    update(fn) {
      if (readOnly) throw new Error("These settings are read-only on this page");
      const next = normalize(fn(state));
      if (sameState(state, next)) return state;
      state = merge(state, next);
      writeCache();
      if (port) port.postMessage({ type: "pbe-teams:put", state });
      emit();
      return state;
    },
    // Stops listening and removes the hidden frame (for tests and single-page apps)
    close() {
      clearTimeout(timer);
      channel?.port1.close();
      port = null;
      frame?.remove?.();
      listeners.clear();
    },
    // Changing only the pick is allowed even on read-only pages, so a kid can choose their block
    select(fn) {
      const next = normalize(fn(state));
      state = merge(state, { ...state, selection: next.selection });
      writeCache();
      if (port) port.postMessage({ type: "pbe-teams:put", state });
      emit();
      return state;
    },
  };
}

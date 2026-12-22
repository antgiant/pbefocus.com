// The logic of hub.html, kept apart so it can be tested without a browser.
//
// The hub keeps the one copy of the shared team and block list that every PBEfocus.com site on
// this device reads: a Yjs document saved in this page's storage, plus the device's current pick.
// Sites send Yjs updates; the hub merges them, saves, and passes them on to the other open sites
// and tabs. Older saved copies are merged in and never deleted.
import { SCHEMA, normalize, cleanSelection } from "./model.js";
import { createDoc, addFromState, fromBase64, toBase64 } from "./ydoc.js";

export const DOC_KEY = "pbe-teams:ydoc:v1";
export const SELECTION_KEY = "pbe-teams:selection:v1";
export const OLD_KEY = "pbe-teams:v1"; // the plain-data format before Yjs; read, never deleted
const MAX_MESSAGE = 2_000_000;
// Only pages on pbefocus.com and its subdomains, over https
export const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*pbefocus\.com$/;
const STORAGE_ORIGIN = "storage";
const CHANNEL_ORIGIN = "channel";

// `channel` is a BroadcastChannel shared by every copy of the hub in this browser, so a change
// reaches the other open sites at once even when saving fails; storage events are the fallback.
export function startHub({ win, storage, Y, channel = null }) {
  const ports = new Set();
  const doc = createDoc(Y);
  let lastSaveOk = true;
  let damagedUnsaved = false;

  function read(key) {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }

  // Read, merge, then write: another tab may have saved since this copy last looked, and its
  // changes must be in what this copy writes back
  function save() {
    if (damagedUnsaved) return;
    const stored = read(DOC_KEY);
    if (stored) {
      try {
        Y.applyUpdate(doc, fromBase64(stored), STORAGE_ORIGIN);
      } catch {
        // damaged: handled by loadStored on the next storage event
      }
    }
    try {
      storage.setItem(DOC_KEY, toBase64(Y.encodeStateAsUpdate(doc)));
      lastSaveOk = true;
    } catch {
      lastSaveOk = false; // the change still reaches the open sites; it is saved again on the next change
    }
  }

  function loadStored() {
    const stored = read(DOC_KEY);
    if (!stored) return;
    try {
      Y.applyUpdate(doc, fromBase64(stored), STORAGE_ORIGIN);
    } catch {
      // A damaged copy is set aside under its own name before anything is saved over it
      try {
        storage.setItem(`${DOC_KEY}:damaged:${Date.now()}`, stored);
      } catch {
        // Can't set it aside: then never save over it
        lastSaveOk = false;
        damagedUnsaved = true;
      }
    }
  }

  function loadSelection() {
    try {
      return cleanSelection(JSON.parse(read(SELECTION_KEY)));
    } catch {
      return cleanSelection(null);
    }
  }

  let selection = loadSelection();
  loadStored();
  const old = read(OLD_KEY);
  if (old) {
    try {
      const parsed = JSON.parse(old);
      addFromState(doc, parsed, STORAGE_ORIGIN);
      const oldSelection = normalize(parsed).selection;
      if (oldSelection.updatedAt > selection.updatedAt) selection = oldSelection;
    } catch {
      // Unreadable old copy: left in place
    }
  }
  save();

  doc.on("update", (update, origin) => {
    if (origin !== STORAGE_ORIGIN) save();
    const message = { type: "pbe-teams:update", update: toBase64(update) };
    for (const port of ports) if (port !== origin) port.postMessage(message);
    if (origin !== CHANNEL_ORIGIN && origin !== STORAGE_ORIGIN) channel?.postMessage(message);
  });

  if (channel) {
    channel.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === "pbe-teams:update" && typeof data.update === "string") {
        try {
          Y.applyUpdate(doc, fromBase64(data.update), CHANNEL_ORIGIN);
        } catch {
          // ignore a damaged message
        }
      } else if (data.type === "pbe-teams:selection") {
        setSelection(data.selection, CHANNEL_ORIGIN);
      }
    };
  }

  function setSelection(next, fromPort) {
    const clean = cleanSelection(next);
    if (clean.updatedAt <= selection.updatedAt) return;
    selection = clean;
    try {
      storage.setItem(SELECTION_KEY, JSON.stringify(selection));
    } catch {
      // Not saved; still passed on
    }
    for (const port of ports) if (port !== fromPort) port.postMessage({ type: "pbe-teams:selection", selection });
    if (fromPort !== CHANNEL_ORIGIN) channel?.postMessage({ type: "pbe-teams:selection", selection });
  }

  function handle(port, data) {
    if (!data || typeof data !== "object") return;
    if (data.type === "pbe-teams:update") {
      if (typeof data.update !== "string" || data.update.length > MAX_MESSAGE) return;
      try {
        Y.applyUpdate(doc, fromBase64(data.update), port);
      } catch {
        port.postMessage({ type: "pbe-teams:error", error: "bad_update" });
        return;
      }
      port.postMessage({ type: "pbe-teams:saved", saved: lastSaveOk });
    } else if (data.type === "pbe-teams:selection") {
      setSelection(data.selection, port);
    }
  }

  function onMessage(event) {
    if (!ALLOWED_ORIGIN.test(event.origin)) return;
    if (event.source !== win.parent) return;
    if (event.data?.type !== "pbe-teams:connect" || event.data.schema !== SCHEMA || !event.ports?.[0]) return;
    const port = event.ports[0];
    ports.add(port);
    port.onmessage = (e) => handle(port, e.data);
    port.postMessage({ type: "pbe-teams:hello", update: toBase64(Y.encodeStateAsUpdate(doc)), selection });
  }

  // Another tab's copy of the hub saved: merge what it saved (Yjs skips what this copy already has)
  function onStorage(event) {
    if (event.key === DOC_KEY) loadStored();
    if (event.key === SELECTION_KEY) {
      const latest = loadSelection();
      if (latest.updatedAt > selection.updatedAt) {
        selection = latest;
        for (const port of ports) port.postMessage({ type: "pbe-teams:selection", selection });
      }
    }
  }

  win.addEventListener("message", onMessage);
  win.addEventListener("storage", onStorage);
  return { doc, ports, get selection() { return selection; } };
}

// Two sites in two tabs, each embedding its own copy of the hub, sharing one storage partition
// the way browsers give pbefocus.com subdomains one partition for the pbefocus.com iframe.
import test from "node:test";
import assert from "node:assert/strict";
import { startHub } from "../shared/teams/hub-core.js";
import { connectTeams } from "../shared/teams/client.js";
import { putTeam, select, emptyState } from "../shared/teams/model.js";

const open = [];
test.after(() => open.forEach((c) => c.close()));
const tick = () => new Promise((r) => setTimeout(r, 5));

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

// One shared hub partition; every hub copy gets storage events for writes made by the others
function hubPartition() {
  const data = memoryStorage();
  const hubs = [];
  return {
    hubs,
    storageFor(win) {
      return {
        getItem: data.getItem,
        setItem(k, v) {
          data.setItem(k, v);
          for (const other of hubs) if (other !== win) other.fire("storage", { key: k });
        },
      };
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

// A site page at `origin` whose document makes iframes that run a hub copy in `partition`
function site(origin, partition, { hubLoads = true } = {}) {
  const doc = {
    body: { appendChild(frame) { if (hubLoads) setTimeout(() => frame.load(), 1); } },
    createElement() {
      const hubWin = fakeWindow();
      partition.hubs.push(hubWin);
      startHub({ win: hubWin, storage: partition.storageFor(hubWin) });
      const listeners = {};
      return {
        style: {},
        setAttribute() {},
        addEventListener: (t, fn) => (listeners[t] = fn),
        load: () => listeners.load(),
        contentWindow: {
          postMessage(data, targetOrigin, ports) {
            assert.equal(targetOrigin, "https://pbefocus.com");
            hubWin.fire("message", { origin, source: hubWin.parent, data, ports });
          },
        },
      };
    },
  };
  const client = connectTeams({ document: doc, storage: memoryStorage() });
  open.push(client);
  return client;
}

test("a team made on Quiz shows on Flash Cards, and a pick on Flash Cards shows on Quiz", async () => {
  const partition = hubPartition();
  const quiz = site("https://quiz.pbefocus.com", partition);
  const cards = site("https://flashcards.pbefocus.com", partition);
  assert.equal(await quiz.ready, "shared");
  assert.equal(await cards.ready, "shared");

  quiz.update((s) => putTeam(s, { id: "t1", name: "Wolves" }));
  await tick();
  assert.equal(cards.state.teams[0]?.name, "Wolves");

  const seen = [];
  quiz.subscribe((s) => seen.push(s.selection.teamId));
  cards.select((s) => select(s, { teamId: "t1" }));
  await tick();
  assert.equal(quiz.state.selection.teamId, "t1");
  assert.equal(seen.at(-1), "t1");
});

test("pages outside pbefocus.com get nothing", async () => {
  const partition = hubPartition();
  const owner = site("https://quiz.pbefocus.com", partition);
  await owner.ready;
  owner.update((s) => putTeam(s, { id: "t1", name: "Secret" }));
  await tick();
  for (const origin of ["https://evil.example", "http://quiz.pbefocus.com", "https://pbefocus.com.evil.example", "https://notpbefocus.com"]) {
    const outsider = site(origin, partition);
    outsider.update((s) => s); // no-op
    await tick();
    assert.equal(outsider.state.teams.length, 0, origin);
  }
});

test("works on its own when the hub can't load, and catches the hub up later", async () => {
  const partition = hubPartition();
  const storage = memoryStorage();
  // First visit: the hub never loads (offline, blocked), so the site keeps its own copy
  const blocked = track(connectTeams({ storage, document: { body: { appendChild() {} }, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }) } }));
  blocked.update((s) => putTeam(s, { id: "t9", name: "Made offline" }));
  assert.equal(blocked.state.teams[0].name, "Made offline");
  // Later: Karaoke is open with the hub working, then the first site comes back with the hub
  const karaoke = site("https://karaoke.pbefocus.com", partition);
  await karaoke.ready;
  const again = siteWithStorage("https://quiz.pbefocus.com", partition, storage);
  assert.equal(await again.ready, "shared");
  await tick();
  assert.equal(karaoke.state.teams.find((t) => t.id === "t9")?.name, "Made offline");
});

function siteWithStorage(origin, partition, storage) {
  return track(connectTeams({
    storage,
    document: {
      body: { appendChild(frame) { setTimeout(() => frame.load(), 1); } },
      createElement() {
        const hubWin = fakeWindow();
        partition.hubs.push(hubWin);
        startHub({ win: hubWin, storage: partition.storageFor(hubWin) });
        const listeners = {};
        return {
          style: {}, setAttribute() {},
          addEventListener: (t, fn) => (listeners[t] = fn),
          load: () => listeners.load(),
          contentWindow: { postMessage: (data, o, ports) => hubWin.fire("message", { origin, source: hubWin.parent, data, ports }) },
        };
      },
    },
  }));
}

function track(client) {
  open.push(client);
  return client;
}

test("read-only pages (kid views) can change the pick but not the teams", async () => {
  const kid = connectTeams({ document: null, storage: memoryStorage(), readOnly: true });
  assert.throws(() => kid.update((s) => putTeam(s, { name: "x" })));
  kid.select((s) => select(s, { slot: 3 }));
  assert.equal(kid.state.selection.slot, 3);
  assert.equal(kid.status, "this-site-only");
  assert.deepEqual(kid.state.teams, emptyState().teams);
});

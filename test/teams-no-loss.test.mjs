// Nothing anyone made is lost: across the switch to Yjs, while sites are apart, and when saving fails.
import test from "node:test";
import assert from "node:assert/strict";
import { site, hubPartition, memoryStorage, tick, closeAll, Y } from "./helpers/sites.mjs";
import { DOC_KEY, OLD_KEY, startHub } from "../shared/teams/hub-core.js";
import { connectTeams } from "../shared/teams/client.js";
import { emptyState, putTeam, putSeason, putBlock, select, withoutNames, encodeShare, decodeShare } from "../shared/teams/model.js";
import { createDoc, readDoc, writeDoc, fromBase64 } from "../shared/teams/ydoc.js";

test.after(closeAll);

function oldFormat() {
  let s = putSeason(emptyState(), { id: "s27", name: "2026-2027" }, 1000);
  s = putBlock(s, { id: "b1", seasonId: "s27", name: "Block 1", ranges: [{ book: "41-mark", chapter: 1 }] }, 1000);
  s = putTeam(s, { id: "t1", seasonId: "s27", name: "Wolves", slots: [{ number: 1, blockIds: ["b1"] }] }, 1000);
  return select(s, { seasonId: "s27", teamId: "t1" }, 1100);
}

test("a list saved in the old plain format is brought into Yjs, and the old copy is kept", async () => {
  const old = JSON.stringify(oldFormat());
  const partition = hubPartition({ [OLD_KEY]: old });
  const quiz = site("https://quiz.pbefocus.com", partition);
  await quiz.ready;
  assert.equal(quiz.state.teams[0].name, "Wolves");
  assert.equal(quiz.state.blocks[0].name, "Block 1");
  assert.equal(quiz.state.selection.teamId, "t1");
  assert.equal(partition.data.getItem(OLD_KEY), old, "the old copy is left exactly as it was");
  assert.ok(partition.data.getItem(DOC_KEY), "the new copy is saved beside it");
});

test("a site's own old-format copy is brought in too, and reaches the hub", async () => {
  const partition = hubPartition();
  const storage = memoryStorage({ "pbe-teams-cache:v1": JSON.stringify(oldFormat()) });
  const quiz = site("https://quiz.pbefocus.com", partition, { storage });
  const cards = site("https://flashcards.pbefocus.com", partition);
  await Promise.all([quiz.ready, cards.ready]);
  await tick();
  assert.equal(cards.state.teams[0]?.name, "Wolves");
  assert.ok(storage.getItem("pbe-teams-cache:v1"), "old copy kept");
});

test("changes made on two sites while apart are both kept when they meet", async () => {
  const partition = hubPartition();
  const quizStorage = memoryStorage();
  const cardsStorage = memoryStorage();
  // Both sites offline: no hub
  const quizOff = site("https://quiz.pbefocus.com", partition, { storage: quizStorage, hubLoads: false });
  const cardsOff = site("https://flashcards.pbefocus.com", partition, { storage: cardsStorage, hubLoads: false });
  quizOff.update((s) => putTeam(s, { id: "t1", name: "Made in Quiz" }));
  cardsOff.update((s) => putTeam(s, { id: "t2", name: "Made in Flash Cards" }));
  quizOff.close();
  cardsOff.close();
  // Back online, each with its saved copy
  const quiz = site("https://quiz.pbefocus.com", partition, { storage: quizStorage });
  const cards = site("https://flashcards.pbefocus.com", partition, { storage: cardsStorage });
  await Promise.all([quiz.ready, cards.ready]);
  await tick();
  const names = (s) => s.teams.map((t) => t.name).sort();
  assert.deepEqual(names(quiz.state), ["Made in Flash Cards", "Made in Quiz"]);
  assert.deepEqual(names(cards.state), ["Made in Flash Cards", "Made in Quiz"]);
});

test("an edit made while apart survives someone else deleting the same team", () => {
  const a = createDoc(Y);
  const b = createDoc(Y);
  writeDoc(a, putTeam(emptyState(), { id: "t1", name: "Wolves" }, 1000));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  writeDoc(a, emptyState()); // a deletes it
  writeDoc(b, putTeam(readDoc(b), { id: "t1", name: "Wolves (renamed)" }, 2000)); // b edits it
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  assert.equal(readDoc(a).teams[0]?.name, "Wolves (renamed)");
  assert.equal(readDoc(b).teams[0]?.name, "Wolves (renamed)");
});

test("a damaged saved copy is set aside before anything is saved over it", async () => {
  const partition = hubPartition({ [DOC_KEY]: "not-a-yjs-document" });
  const quiz = site("https://quiz.pbefocus.com", partition);
  await quiz.ready;
  quiz.update((s) => putTeam(s, { id: "t1", name: "New" }));
  await tick();
  const asideKeys = [...partition.data.map.keys()].filter((k) => k.startsWith(DOC_KEY + ":damaged:"));
  assert.equal(asideKeys.length, 1);
  assert.equal(partition.data.getItem(asideKeys[0]), "not-a-yjs-document");
});

test("a damaged copy that can't be set aside is never saved over", async () => {
  const partition = hubPartition({ [DOC_KEY]: "not-a-yjs-document" });
  partition.data.failWrites = true;
  const quiz = site("https://quiz.pbefocus.com", partition);
  await quiz.ready;
  partition.data.failWrites = false;
  quiz.update((s) => putTeam(s, { id: "t1", name: "New" }));
  await tick();
  assert.equal(partition.data.getItem(DOC_KEY), "not-a-yjs-document");
});

test("when saving fails, the change still reaches the other sites, and is saved on the next try", async () => {
  const partition = hubPartition();
  const quiz = site("https://quiz.pbefocus.com", partition);
  const cards = site("https://flashcards.pbefocus.com", partition);
  await Promise.all([quiz.ready, cards.ready]);
  partition.data.failWrites = true;
  quiz.update((s) => putTeam(s, { id: "t1", name: "Wolves" }));
  await tick();
  assert.equal(cards.state.teams[0]?.name, "Wolves");
  partition.data.failWrites = false;
  quiz.update((s) => putTeam(s, { id: "t2", name: "Eagles" }));
  await tick();
  const saved = createDoc(Y);
  Y.applyUpdate(saved, fromBase64(partition.data.getItem(DOC_KEY)));
  assert.deepEqual(readDoc(saved).teams.map((t) => t.name).sort(), ["Eagles", "Wolves"]);
});

test("the site's own copy keeps working offline, and nothing in it is lost on the next visit", () => {
  const storage = memoryStorage();
  const first = connectTeams({ document: null, storage, Y });
  first.update((s) => putTeam(s, { id: "t1", name: "Wolves", slots: [{ number: 2, name: "Ben" }] }));
  first.close();
  const second = connectTeams({ document: null, storage, Y });
  assert.equal(second.state.teams[0].slots[0].name, "Ben");
  second.close();
});

test("member names stay in the shared list and come out only for kid links", () => {
  const s = putTeam(emptyState(), { id: "t1", name: "Wolves", slots: [{ number: 1, name: "Ana" }] }, 5);
  assert.equal(decodeShare("#" + encodeShare(s)).teams[0].slots[0].name, "Ana");
  assert.equal(withoutNames(s).teams[0].slots[0].name, null);
  assert.equal(s.teams[0].slots[0].name, "Ana", "withoutNames leaves the original alone");
});

test("two tabs saving at the same moment don't drop each other's change", () => {
  // Two hub copies that haven't heard from each other yet (no channel, storage events not delivered)
  const shared = memoryStorage();
  const win = () => ({ parent: {}, addEventListener() {} });
  const hubA = startHub({ win: win(), storage: shared, Y });
  const hubB = startHub({ win: win(), storage: shared, Y });
  writeDoc(hubA.doc, putTeam(emptyState(), { id: "a", name: "From tab A" }, 10));
  writeDoc(hubB.doc, putTeam(emptyState(), { id: "b", name: "From tab B" }, 11));
  const saved = createDoc(Y);
  Y.applyUpdate(saved, fromBase64(shared.getItem(DOC_KEY)));
  assert.deepEqual(readDoc(saved).teams.map((t) => t.name).sort(), ["From tab A", "From tab B"]);
});

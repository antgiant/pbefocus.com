import test from "node:test";
import assert from "node:assert/strict";
import {
  SCHEMA, emptyState, normalize, merge, putSeason, putBlock, putTeam, remove, select,
  blocksOf, selectedBlocks, slotBlocks, toQuizScope, describeRanges, encodeShare, decodeShare,
} from "../shared/teams/model.js";

function sample(now = 1000) {
  let s = putSeason(emptyState(), { id: "s27", name: "2026-2027", yearId: "2026-current" }, now);
  s = putBlock(s, { id: "b1", seasonId: "s27", name: "Block 1", order: 1, ranges: [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2, from: 1, to: 12 }] }, now);
  s = putBlock(s, { id: "b2", seasonId: "s27", name: "Block 2", order: 2, ranges: [{ book: "41-mark", chapter: 2, from: 13, to: 28 }, { book: "41-mark", chapter: 3 }] }, now);
  s = putTeam(s, { id: "t1", seasonId: "s27", name: "Wolves", slots: [{ number: 1, blockIds: ["b1", "b2"] }, { number: 2, blockIds: ["b2"] }, { number: 7, alternate: true }] }, now);
  return s;
}

test("normalize rejects other schemas and junk", () => {
  assert.deepEqual(normalize(null), emptyState());
  assert.deepEqual(normalize({ schema: "other" }), emptyState());
  const s = normalize({ schema: SCHEMA, seasons: [{ id: "bad id!" }, { id: "ok", name: "x".repeat(200) }], teams: "nope" });
  assert.equal(s.seasons.length, 1);
  assert.equal(s.seasons[0].name.length, 60);
  assert.deepEqual(s.teams, []);
});

test("blocks need a known season and valid ranges", () => {
  const s = normalize({ schema: SCHEMA, seasons: [{ id: "s", updatedAt: 1 }], blocks: [
    { id: "a", seasonId: "s", ranges: [{ book: "41-mark", chapter: 1 }, { book: "<script>", chapter: 1 }, { book: "41-mark", chapter: 2, from: 9, to: 3 }] },
    { id: "b", seasonId: "missing" },
  ] });
  assert.equal(s.blocks.length, 1);
  assert.deepEqual(s.blocks[0].ranges, [{ book: "41-mark", chapter: 1 }, { book: "41-mark", chapter: 2, from: 9, to: 9 }]);
});

test("teams keep at most 6 members and 2 alternates, and no names on slots", () => {
  const slots = Array.from({ length: 9 }, (_, i) => ({ number: i + 1, label: "Jane Doe" })).concat(
    Array.from({ length: 4 }, (_, i) => ({ number: 20 + i, alternate: true }))
  );
  const s = putTeam(emptyState(), { name: "T", slots }, 5);
  assert.equal(s.teams[0].slots.filter((x) => !x.alternate).length, 6);
  assert.equal(s.teams[0].slots.filter((x) => x.alternate).length, 2);
  assert.ok(!JSON.stringify(s).includes("Jane"));
});

test("merge keeps the newer copy of each item", () => {
  const base = sample(1000);
  const quiz = putTeam(base, { ...base.teams[0], name: "Quiz rename" }, 2000);
  const cards = putBlock(base, { ...base.blocks[0], name: "Cards rename" }, 3000);
  const merged = merge(quiz, cards);
  assert.equal(merged.teams[0].name, "Quiz rename");
  assert.equal(merged.blocks.find((b) => b.id === "b1").name, "Cards rename");
  assert.deepEqual(merge(cards, quiz), merged);
});

test("deleting wins over an older copy, but a newer edit brings it back", () => {
  const base = sample(1000);
  const removed = remove(base, "t1", 2000);
  assert.equal(merge(base, removed).teams.length, 0);
  const editedLater = putTeam(base, { ...base.teams[0], name: "Back" }, 3000);
  assert.equal(merge(removed, editedLater).teams[0].name, "Back");
});

test("removing a season removes its blocks and clears the pick", () => {
  let s = select(sample(1000), { seasonId: "s27", blockIds: ["b1"] }, 1500);
  s = remove(s, "s27", 2000);
  assert.equal(s.blocks.length, 0);
  assert.equal(s.selection.seasonId, null);
  assert.deepEqual(s.selection.blockIds, []);
});

test("selection: the newer pick wins", () => {
  const base = sample();
  const a = select(base, { teamId: "t1", blockIds: ["b1"] }, 2000);
  const b = select(base, { blockIds: ["b2"] }, 2500);
  assert.deepEqual(merge(a, b).selection.blockIds, ["b2"]);
  assert.deepEqual(merge(b, a).selection.blockIds, ["b2"]);
});

test("reading helpers", () => {
  const s = select(sample(), { seasonId: "s27", blockIds: ["b2"] }, 2000);
  assert.deepEqual(blocksOf(s, "s27").map((b) => b.id), ["b1", "b2"]);
  assert.deepEqual(selectedBlocks(s).map((b) => b.id), ["b2"]);
  assert.deepEqual(slotBlocks(s, "t1", 2).map((b) => b.id), ["b2"]);
  assert.equal(describeRanges(s.blocks[0].ranges), "Mark 1; Mark 2:1-12");
});

test("toQuizScope gives Quiz's selectedScope and selectedVerses", () => {
  const s = sample();
  assert.deepEqual(toQuizScope(blocksOf(s, "s27")), {
    selectedScope: { "41-mark": [1, 2, 3] },
    selectedVerses: { "41-mark:2": Array.from({ length: 28 }, (_, i) => i + 1) },
  });
  assert.deepEqual(toQuizScope([s.blocks.find((b) => b.id === "b1")]).selectedVerses, { "41-mark:2": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] });
});

test("share links round-trip and leave the pick out", () => {
  const s = select(sample(), { teamId: "t1" }, 2000);
  const hash = "#" + encodeShare(s);
  const back = decodeShare(hash);
  assert.equal(back.teams[0].name, "Wolves");
  assert.equal(back.selection.teamId, null);
  assert.equal(decodeShare("#teams=!!"), null);
  assert.equal(decodeShare("#import=abc"), null);
});

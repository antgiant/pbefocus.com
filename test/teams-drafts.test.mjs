import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, putTeam, blocksOf } from "../shared/teams/model.js";
import {
  seasonChapters, suggestSplit, splitRange, blocksDraft, resizeBlocks, moveRange, removeRange, splitIncluded, includedChapters, setChapterIncluded, applyBlocksDraft, teamDraft, applyTeamDraft, verseCount,
} from "../shared/teams/drafts.js";

// Mark's verse counts (NKJV), as Quiz's manifest gives them, plus the commentary as chapter 0
const markVerses = [45, 28, 35, 41, 43, 56, 37, 38, 50, 52, 33, 44, 37, 72, 47, 20];
const mark = { id: "41-mark", name: "Mark", chapters: [{ number: 0, verses: 4 }, ...markVerses.map((v, i) => ({ number: i + 1, verses: v }))] };
const option = { yearId: "2026-current", name: "2026-2027", books: [mark] };

test("the season's chapters leave out the commentary", () => {
  const list = seasonChapters(option);
  assert.equal(list.length, 16);
  assert.equal(list[0].chapter, 1);
});

test("Split for me gives six blocks of whole chapters, in order, as even as possible", () => {
  const groups = suggestSplit(seasonChapters(option), 6);
  assert.equal(groups.length, 6);
  const flat = groups.flat().map((r) => r.chapter);
  assert.deepEqual(flat, Array.from({ length: 16 }, (_, i) => i + 1));
  const totals = groups.map((g) => g.reduce((n, r) => n + markVerses[r.chapter - 1], 0));
  const even = markVerses.reduce((a, b) => a + b) / 6;
  assert.ok(Math.max(...totals) <= even * 1.35, `largest block ${Math.max(...totals)} vs even ${even}`);
});

test("more blocks than chapters leaves the extra blocks empty", () => {
  const groups = suggestSplit(seasonChapters({ ...option, scope: { "41-mark": [1, 2] } }), 6);
  assert.equal(groups.length, 6);
  assert.equal(groups.flat().length, 2);
});

test("splitting a chapter at a verse makes two ranges that can go to different blocks", () => {
  const [a, b] = splitRange({ book: "41-mark", chapter: 6 }, 30, [mark]);
  assert.deepEqual(a, { book: "41-mark", chapter: 6, from: 1, to: 29 });
  assert.deepEqual(b, { book: "41-mark", chapter: 6, from: 30, to: 56 });
  assert.equal(verseCount(b, [mark]), 27);
  assert.equal(splitRange(a, 1, [mark]).length, 1, "splitting at the first verse changes nothing");
});

test("a blocks draft saves into the shared list and reads back the same", () => {
  let draft = blocksDraft(emptyState(), option);
  assert.equal(draft.blocks.length, 6);
  draft = moveRange(draft, 0, 0, 1);
  draft.blocks[0].name = "Beginnings";
  const state = applyBlocksDraft(emptyState(), draft, 100);
  assert.equal(state.seasons[0].yearId, "2026-current");
  const again = blocksDraft(state, option);
  assert.deepEqual(again.blocks.map((b) => b.name), ["Beginnings", "Block 2", "Block 3", "Block 4", "Block 5", "Block 6"]);
  assert.deepEqual(again.blocks.map((b) => b.ranges), draft.blocks.map((b) => b.ranges));
});

test("fewer blocks hands the removed blocks' chapters to the last kept block, so none go missing", () => {
  const draft = resizeBlocks(blocksDraft(emptyState(), option), 4);
  assert.equal(draft.blocks.length, 4);
  assert.equal(draft.blocks.flatMap((b) => b.ranges).length, 16);
  const saved = applyBlocksDraft(emptyState(), draft, 100);
  assert.equal(blocksOf(saved, draft.seasonId).length, 4);
});

test("a team draft keeps names, members, alternates and blocks", () => {
  const state = applyBlocksDraft(emptyState(), blocksDraft(emptyState(), option), 100);
  const [b1, b2] = blocksOf(state, state.seasons[0].id);
  const draft = teamDraft(state, null, state.seasons[0].id);
  draft.name = "Wolves";
  draft.members = [{ name: "Ana", blockIds: [b1.id, b2.id] }, { name: "Ben", blockIds: [b2.id] }];
  draft.alternates = [{ name: "Cy", blockIds: [] }];
  const saved = applyTeamDraft(state, draft, 200);
  const team = saved.teams[0];
  assert.equal(team.name, "Wolves");
  assert.deepEqual(team.slots.map((s) => [s.number, s.name, s.alternate]), [[1, "Ana", false], [2, "Ben", false], [3, "Cy", true]]);
  const back = teamDraft(saved, team.id);
  assert.deepEqual(back.members[0].blockIds, [b1.id, b2.id]);
});

test("a team draft never adds more than 6 members or 2 alternates", () => {
  const draft = teamDraft(emptyState(), null, null);
  draft.members = Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, blockIds: [] }));
  draft.alternates = Array.from({ length: 5 }, () => ({ name: "", blockIds: [] }));
  const team = applyTeamDraft(emptyState(), draft, 1).teams[0];
  assert.equal(team.slots.filter((s) => !s.alternate).length, 6);
  assert.equal(team.slots.filter((s) => s.alternate).length, 2);
});

test("the shared seasons file has this year's books with Quiz's verse counts", async () => {
  const { SEASONS } = await import("../shared/teams/seasons.js");
  const season = SEASONS.find((s) => s.yearId === "2026-current");
  assert.equal(season.name, "2026-2027");
  const markBook = season.books.find((b) => b.id === "41-mark");
  assert.deepEqual(markBook.chapters.filter((c) => c.number > 0).map((c) => c.verses), markVerses);
  assert.equal(seasonChapters(season).length, 16 + 5 + 3 + 5 + 1 + 1);
});

test("a set of blocks can cover only part of the season", () => {
  let draft = blocksDraft(emptyState(), option);
  for (let c = 5; c <= 16; c += 1) draft = setChapterIncluded(draft, option, "41-mark", c, false);
  assert.deepEqual(includedChapters(draft, option).map((c) => c.chapter), [1, 2, 3, 4]);
  const saved = applyBlocksDraft(emptyState(), draft, 100);
  const placed = blocksOf(saved, draft.seasonId).flatMap((b) => b.ranges).map((r) => r.chapter).sort((a, b) => a - b);
  assert.deepEqual(placed, [1, 2, 3, 4], "chapters left out are in no saved block");
});

test("Split for me spreads only the included chapters, whole and in order", () => {
  let draft = resizeBlocks(blocksDraft(emptyState(), option), 3);
  for (let c = 1; c <= 16; c += 1) if (c < 4 || c > 9) draft = setChapterIncluded(draft, option, "41-mark", c, false);
  draft = splitIncluded(draft, option);
  assert.equal(draft.blocks.length, 3);
  assert.deepEqual(draft.blocks.flatMap((b) => b.ranges).map((r) => r.chapter), [4, 5, 6, 7, 8, 9]);
  assert.ok(draft.blocks.every((b) => b.ranges.length > 0), "each block gets some of the chapters");
});

test("taking a range out leaves its chapter in no block, and checking it again adds it to the lightest block", () => {
  let draft = resizeBlocks(blocksDraft(emptyState(), option), 2);
  const first = draft.blocks[0].ranges[0];
  draft = removeRange(draft, 0, 0);
  assert.ok(!includedChapters(draft, option).some((c) => c.chapter === first.chapter));
  draft = setChapterIncluded(draft, option, first.book, first.chapter, true);
  assert.ok(includedChapters(draft, option).some((c) => c.chapter === first.chapter));
  draft = setChapterIncluded(draft, option, first.book, first.chapter, true);
  assert.equal(draft.blocks.flatMap((b) => b.ranges).filter((r) => r.chapter === first.chapter).length, 1, "checking twice doesn't duplicate it");
});

test("unchecking a chapter takes out its partial ranges too", () => {
  let draft = blocksDraft(emptyState(), option);
  const [a, b] = splitRange({ book: "41-mark", chapter: 1 }, 20, [mark]);
  draft.blocks[0].ranges.splice(0, 1, a, b);
  draft = setChapterIncluded(draft, option, "41-mark", 1, false);
  assert.ok(!draft.blocks.flatMap((x) => x.ranges).some((r) => r.chapter === 1));
});

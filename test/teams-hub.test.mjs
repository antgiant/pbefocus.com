import test from "node:test";
import assert from "node:assert/strict";
import { site, hubPartition, memoryStorage, tick, closeAll, Y } from "./helpers/sites.mjs";
import { connectTeams } from "../shared/teams/client.js";
import { putTeam, putSeason, putBlock, select, remove } from "../shared/teams/model.js";

test.after(closeAll);

test("a team made on Quiz shows on Flash Cards, and a pick on Flash Cards shows on Quiz", async () => {
  const partition = hubPartition();
  const quiz = site("https://quiz.pbefocus.com", partition);
  const cards = site("https://flashcards.pbefocus.com", partition);
  assert.equal(await quiz.ready, "shared");
  assert.equal(await cards.ready, "shared");

  quiz.update((s) => putTeam(s, { id: "t1", name: "Wolves", slots: [{ number: 1, name: "Ana" }] }));
  await tick();
  assert.equal(cards.state.teams[0]?.name, "Wolves");
  assert.equal(cards.state.teams[0]?.slots[0].name, "Ana");

  const seen = [];
  quiz.subscribe((s) => seen.push(s.selection.teamId));
  cards.select((s) => select(s, { teamId: "t1" }));
  await tick();
  assert.equal(quiz.state.selection.teamId, "t1");
  assert.equal(seen.at(-1), "t1");
});

test("a change reaches a site in another tab, through the other tab's hub copy", async () => {
  const partition = hubPartition();
  const tab1 = site("https://quiz.pbefocus.com", partition);
  const tab2 = site("https://score.pbefocus.com", partition);
  await Promise.all([tab1.ready, tab2.ready]);
  tab1.update((s) => putSeason(s, { id: "s27", name: "2026-2027" }));
  await tick();
  assert.equal(tab2.state.seasons[0]?.name, "2026-2027");
});

test("pages outside pbefocus.com get nothing", async () => {
  const partition = hubPartition();
  const owner = site("https://quiz.pbefocus.com", partition);
  await owner.ready;
  owner.update((s) => putTeam(s, { id: "t1", name: "Secret" }));
  await tick();
  for (const origin of ["https://evil.example", "http://quiz.pbefocus.com", "https://pbefocus.com.evil.example", "https://notpbefocus.com"]) {
    const outsider = site(origin, partition);
    await tick();
    assert.equal(outsider.state.teams.length, 0, origin);
  }
});

test("read-only pages can change the pick but not the teams", async () => {
  const kid = connectTeams({ document: null, storage: memoryStorage(), readOnly: true, Y });
  assert.throws(() => kid.update((s) => putTeam(s, { name: "x" })));
  kid.select((s) => select(s, { slot: 3 }));
  assert.equal(kid.state.selection.slot, 3);
  assert.equal(kid.status, "this-site-only");
  kid.close();
});

test("removing a season removes its blocks everywhere", async () => {
  const partition = hubPartition();
  const a = site("https://coach.pbefocus.com", partition);
  const b = site("https://karaoke.pbefocus.com", partition);
  await Promise.all([a.ready, b.ready]);
  a.update((s) => putBlock(putSeason(s, { id: "s1", name: "S" }), { id: "b1", seasonId: "s1", name: "Block 1" }));
  await tick();
  assert.equal(b.state.blocks.length, 1);
  b.update((s) => remove(s, "s1"));
  await tick();
  assert.equal(a.state.seasons.length, 0);
  assert.equal(a.state.blocks.length, 0);
});

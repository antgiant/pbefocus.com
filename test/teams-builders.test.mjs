import test from "node:test";
import assert from "node:assert/strict";
import { Y } from "./helpers/yjs.mjs";
import { installFakeDom, button } from "./helpers/fake-dom.mjs";
import { connectTeams } from "../shared/teams/client.js";
import { blocksOf } from "../shared/teams/model.js";

const markVerses = [45, 28, 35, 41, 43, 56, 37, 38, 50, 52, 33, 44, 37, 72, 47, 20];
const option = { yearId: "2026-current", name: "2026-2027", books: [{ id: "41-mark", name: "Mark", chapters: markVerses.map((v, i) => ({ number: i + 1, verses: v })) }] };

function storage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
}

test("the Blocks builder opens with six blocks and saves them to the shared list", async () => {
  const doc = installFakeDom();
  const { openBlocksBuilder } = await import("../shared/teams/builders.js");
  const teams = connectTeams({ document: null, storage: storage(), Y });
  openBlocksBuilder({ teams, seasons: [option] });
  const dialog = doc.body.children[0];
  assert.ok(dialog.open);
  assert.equal(dialog.findAll((el) => el.className === "pbe-builder-block").length, 6);
  // Rename the first block, split Mark 1 at verse 20, then save
  const name = dialog.find((el) => el.attrs["aria-label"] === "Name of block 1");
  name.value = "Beginnings";
  name.dispatch("input");
  button(dialog, "Split at a verse").dispatch("click");
  doc.getElementById("pbe-split-verse").value = "20";
  button(dialog, "Split").dispatch("click");
  button(dialog, "Save blocks").dispatch("click");
  const blocks = blocksOf(teams.state, teams.state.seasons[0].id);
  assert.equal(blocks.length, 6);
  assert.equal(blocks[0].name, "Beginnings");
  assert.deepEqual(blocks[0].ranges.slice(0, 2), [{ book: "41-mark", chapter: 1, from: 1, to: 19 }, { book: "41-mark", chapter: 1, from: 20, to: 45 }]);
  assert.equal(dialog.open, false);
  teams.close();
});

test("the Team builder saves a team with names and blocks", async () => {
  const doc = installFakeDom();
  const { openBlocksBuilder, openTeamBuilder } = await import("../shared/teams/builders.js");
  const teams = connectTeams({ document: null, storage: storage(), Y });
  openBlocksBuilder({ teams, seasons: [option] });
  button(doc.body.children[0], "Save blocks").dispatch("click");
  const [b1, b2] = blocksOf(teams.state, teams.state.seasons[0].id);

  openTeamBuilder({ teams, seasons: [option], people: ["Ana"] });
  const dialog = doc.body.children.at(-1);
  const teamName = dialog.find((el) => el.tagName === "INPUT" && el.attrs.maxlength === "60" && !el.attrs["aria-label"]);
  teamName.value = "Wolves";
  teamName.dispatch("input");
  const m1 = dialog.find((el) => el.attrs["aria-label"] === "Member 1 name");
  m1.value = "Ana";
  m1.dispatch("input");
  const p1 = dialog.find((el) => el.attrs["aria-label"] === "Member 1 primary block");
  p1.dispatch("change", { target: { value: b1.id } });
  const s1 = dialog.find((el) => el.attrs["aria-label"] === "Member 1 secondary block");
  s1.dispatch("change", { target: { value: b2.id } });
  button(dialog, "Save team").dispatch("click");
  const team = teams.state.teams[0];
  assert.equal(team.name, "Wolves");
  assert.equal(team.slots[0].name, "Ana");
  assert.deepEqual(team.slots[0].blockIds, [b1.id, b2.id]);
  assert.equal(team.slots.filter((s) => s.alternate).length, 1);
  teams.close();
});

test("the Blocks builder can leave chapters out, and Split for me then spreads only the rest", async () => {
  const doc = installFakeDom();
  const { openBlocksBuilder } = await import("../shared/teams/builders.js");
  const teams = connectTeams({ document: null, storage: storage(), Y });
  openBlocksBuilder({ teams, seasons: [option] });
  const dialog = doc.body.children.at(-1);
  // Leave out Mark 5 to 16 with the "None of Mark" box, then check 1 to 4 again
  button(dialog, "None").dispatch("click");
  for (const c of [1, 2, 3, 4]) {
    const box = dialog.find((el) => el.attrs["aria-label"] === `Mark ${c}`);
    box.dispatch("change", { target: { checked: true } });
  }
  const count = dialog.find((el) => el.attrs.className === "pbe-builder-count" || el.className === "pbe-builder-count");
  count.dispatch("change", { target: { value: "2" } });
  button(dialog, "Split for me").dispatch("click");
  button(dialog, "Save blocks").dispatch("click");
  const blocks = blocksOf(teams.state, teams.state.seasons[0].id);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks.flatMap((b) => b.ranges).map((r) => r.chapter), [1, 2, 3, 4]);
  teams.close();
});

test("the builders show no stray text where a part is left out", async () => {
  const doc = installFakeDom();
  const { openBlocksBuilder, openTeamBuilder } = await import("../shared/teams/builders.js");
  const teams = connectTeams({ document: null, storage: storage(), Y });
  openBlocksBuilder({ teams, seasons: [option] });
  const blocks = doc.body.children[doc.body.children.length - 1];
  assert.doesNotMatch(blocks.textContent, /false|null|undefined/);
  openTeamBuilder({ teams, seasons: [option] });
  const team = doc.body.children[doc.body.children.length - 1];
  assert.doesNotMatch(team.textContent, /false|null|undefined/);
});

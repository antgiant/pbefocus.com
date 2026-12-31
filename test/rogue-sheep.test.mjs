import test from "node:test";
import assert from "node:assert/strict";
import { startPage } from "./helpers/sheep-env.mjs";

// A sheep walks in from an edge; after this long it is on the screen
const WALKED_IN = 10000;

function pageWithSheep(options = {}) {
  const page = startPage(options);
  page.advance(16000); // the first sheep comes in 5 to 15 seconds after load
  assert.equal(page.sheep().length, 1, "a sheep arrived");
  page.advance(WALKED_IN);
  return page;
}

test("the sheep are drawn on the page, in a layer the size of the page, not fixed to the screen", () => {
  const page = pageWithSheep({ pageHeight: 4000 });
  assert.doesNotMatch(page.styles(), /position:\s*fixed/);
  assert.match(page.styles(), /\.rogue-sheep\{position:absolute/);
  const layer = page.layer();
  assert.ok(layer.isConnected);
  assert.equal(layer.parent, page.env.root, "in the document, not inside a page element that could offset it");
  assert.equal(page.sheep()[0].parent, layer);
  assert.equal(layer.style.height, "4000px");
  page.env.root.scrollHeight = 5200;
  page.advance(1100);
  assert.equal(layer.style.height, "5200px", "the layer follows the page as it grows");
});

test("scrolling carries a sheep with the page: it stays on its spot of the page", () => {
  const page = pageWithSheep();
  const sheep = page.sheep()[0];
  page.advance(40);
  const before = page.where(sheep);
  assert.ok(before.screenY > -60 && before.screenY < 760, "it is on the screen");
  page.scrollTo(300);
  page.advance(40);
  const after = page.where(sheep);
  assert.ok(Math.abs(after.pageY - before.pageY) < 10, `it stayed on the page (moved ${after.pageY - before.pageY})`);
  assert.ok(Math.abs(after.screenY - (before.screenY - 300)) < 10, "so it is 300px higher on the screen");
  page.scrollTo(0);
  page.advance(40);
  assert.ok(Math.abs(page.where(sheep).screenY - before.screenY) < 15, "and back where it was when the page is scrolled back");
});

test("scrolling sideways carries a sheep too", () => {
  const page = pageWithSheep();
  const sheep = page.sheep()[0];
  page.advance(40);
  const before = page.where(sheep);
  page.window.pageXOffset = 120;
  page.advance(40);
  const after = page.where(sheep);
  assert.ok(Math.abs(after.pageX - before.pageX) < 10);
  assert.ok(Math.abs(after.screenX - (before.screenX - 120)) < 10);
});

test("it keeps walking on its own while the page scrolls", () => {
  const page = pageWithSheep();
  const sheep = page.sheep()[0];
  const start = page.where(sheep);
  for (let i = 0; i < 100; i += 1) {
    page.scrollTo(i * 2);
    page.advance(40);
  }
  const end = page.where(sheep);
  assert.ok(Math.hypot(end.pageX - start.pageX, end.pageY - start.pageY) > 5 || sheep.isConnected === false, "it walked");
  assert.ok(Math.abs(end.pageY - start.pageY) < 400, "by its own steps, not the scrolling");
});

test("a sheep scrolled out of sight is still on the page for a while, then gone", () => {
  const page = pageWithSheep();
  const sheep = page.sheep()[0];
  page.scrollTo(3000);
  page.advance(5000);
  assert.ok(sheep.isConnected, "still there a few seconds later");
  page.scrollTo(3000);
  page.advance(20000);
  assert.ok(!sheep.isConnected, "it is removed after a long time out of sight");
});

test("every sheep walks off by itself in the end", () => {
  const page = pageWithSheep();
  const sheep = page.sheep()[0];
  page.advance(3 * 60 * 1000);
  assert.ok(!sheep.isConnected, "the first sheep has left");
});

test("a sheep's little extras appear on the page where it is standing, not at the same spot of the screen", () => {
  // Look for a sheep that stops to do something, with the page already scrolled down
  let found = null;
  for (let seed = 1; seed <= 200 && !found; seed += 1) {
    const page = startPage({ seed, scrollY: 800, pageHeight: 6000 });
    for (let t = 0; t < 120 && !found; t += 1) {
      page.advance(1000);
      const particle = page.particles()[0];
      if (particle) found = { page, particle };
    }
  }
  assert.ok(found, "a sheep did something");
  const { page, particle } = found;
  const sheep = page.sheep()[0];
  const spot = page.where(sheep);
  assert.ok(Math.abs(parseFloat(particle.style.top) - spot.pageY) < 120, `it is by the sheep (${particle.style.top} vs ${spot.pageY})`);
  assert.equal(particle.parent, page.layer());
  assert.ok(parseFloat(particle.style.top) > 700, "in page coordinates, which are past the scrolled 800");
});

test("turning the sheep off removes them", () => {
  const page = pageWithSheep();
  page.footer.children.find((c) => c.className === "rogue-sheep-toggle").click();
  assert.equal(page.sheep().length, 0);
});

test("with the sheep off there are none, and the page gets no layer", () => {
  const page = startPage({ enabled: false });
  page.advance(120000);
  assert.equal(page.sheep().length, 0);
  assert.equal(page.layer(), null);
});

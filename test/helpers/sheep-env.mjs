// Runs rogue-sheep.js in Node with a small fake page and a clock that only moves when told to,
// so the sheep can be watched walking, scrolling and leaving without a browser.
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../rogue-sheep.js", import.meta.url), "utf8");

class Node_ {
  constructor(tag, env) {
    this.tagName = String(tag).toUpperCase();
    this.env = env;
    this.children = [];
    this.parent = null;
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.className = "";
    this.textContent = "";
    this.id = "";
    const el = this;
    this.classList = {
      add: (c) => { if (!el.has(c)) el.className = `${el.className} ${c}`.trim(); },
      remove: (c) => { el.className = el.className.split(/\s+/).filter((x) => x && x !== c).join(" "); },
      contains: (c) => el.has(c),
    };
  }
  has(c) { return this.className.split(/\s+/).includes(c); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  click() { (this.listeners.click || []).forEach((fn) => fn({ target: this })); }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  get isConnected() { let n = this; while (n.parent) n = n.parent; return n === this.env.root; }
  *walk() { yield this; for (const c of this.children) yield* c.walk(); }
  all(cls) { return [...this.walk()].filter((n) => n.has(cls)); }
}

// A small seeded random number generator, so a run is the same every time
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function startPage({ seed = 1, width = 900, height = 700, pageHeight = 4000, scrollY = 0, enabled = true } = {}) {
  const env = { clock: 0, timers: [], nextId: 1 };
  env.root = new Node_("html", env);
  const head = env.root.appendChild(new Node_("head", env));
  const body = env.root.appendChild(new Node_("body", env));
  const footer = body.appendChild(new Node_("footer", env));
  footer.className = "site-footer";

  const rand = seeded(seed);
  const fakeMath = Object.create(Math);
  fakeMath.random = rand;

  const window = { innerWidth: width, innerHeight: height, pageXOffset: 0, pageYOffset: scrollY, listeners: {} };
  window.addEventListener = (type, fn) => { (window.listeners[type] = window.listeners[type] || []).push(fn); };
  env.root.scrollHeight = pageHeight;
  const document = {
    readyState: "complete",
    cookie: enabled ? "pbe_rogue_sheep=1" : "",
    documentElement: env.root,
    head,
    body,
    createElement: (tag) => new Node_(tag, env),
    getElementById: (id) => [...env.root.walk()].find((n) => n.id === id) || null,
    querySelector: (sel) => (sel.includes("footer") ? footer : null),
    addEventListener() {},
  };
  const addTimer = (fn, ms, repeat) => {
    const t = { id: env.nextId++, fn, at: env.clock + (ms || 0), every: repeat ? Math.max(1, ms) : 0 };
    env.timers.push(t);
    return t.id;
  };
  const sandbox = {
    window, document, location: { hostname: "localhost" }, Math: fakeMath, Date: { now: () => env.clock },
    setTimeout: (fn, ms) => addTimer(fn, ms, false),
    setInterval: (fn, ms) => addTimer(fn, ms, true),
    clearTimeout: (id) => { env.timers = env.timers.filter((t) => t.id !== id); },
    clearInterval: (id) => { env.timers = env.timers.filter((t) => t.id !== id); },
    console,
  };
  window.window = window;
  vm.runInNewContext(source, sandbox);

  const page = {
    env, window, document, body, footer,
    // Moves the clock forward, running every timer that falls due, in order
    advance(ms) {
      const end = env.clock + ms;
      for (;;) {
        const due = env.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        env.clock = due.at;
        if (due.every) due.at += due.every;
        else env.timers = env.timers.filter((t) => t !== due);
        due.fn();
      }
      env.clock = end;
    },
    scrollTo(y) { window.pageYOffset = y; },
    sheep: () => env.root.all("rogue-sheep"),
    layer: () => env.root.all("rogue-sheep-layer")[0] || null,
    particles: () => env.root.all("sheep-particle"),
    styles: () => document.getElementById("rogue-sheep-styles")?.textContent || "",
    // Where a sheep is: on the page, and on the screen
    where(el) {
      const x = parseFloat(el.style.left);
      const y = parseFloat(el.style.top);
      return { pageX: x, pageY: y, screenX: x - window.pageXOffset, screenY: y - window.pageYOffset };
    },
  };
  return page;
}

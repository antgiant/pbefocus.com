// Just enough of a DOM to open the builders and press their buttons in Node
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this.value = ""; this.className = ""; this.open = false; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === "value") this.value = v; if (k === "id") this.id = v; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  dispatch(t, extra = {}) { (this.listeners[t] || []).forEach((fn) => fn({ target: this, ...extra })); }
  append(...kids) { for (const k of kids) this.children.push(k instanceof El ? k : { text: String(k) }); } // like a browser, anything that is not a node becomes text
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  remove() { doc.body.children = doc.body.children.filter((c) => c !== this); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  get textContent() { return this.children.map((c) => (c.text != null ? c.text : c.textContent)).join(""); }
  *walk() { yield this; for (const c of this.children) if (c instanceof El) yield* c.walk(); }
  find(pred) { for (const el of this.walk()) if (pred(el)) return el; return null; }
  findAll(pred) { return [...this.walk()].filter(pred); }
}
const doc = {
  body: new El("body"),
  createElement: (tag) => new El(tag),
  getElementById: (id) => doc.body.find((el) => el.id === id),
};
export function installFakeDom() {
  doc.body = new El("body");
  globalThis.document = doc;
  globalThis.window = globalThis.window || globalThis;
  globalThis.window.confirm = () => true;
  return doc;
}
export const button = (root, text) => root.find((el) => el.tagName === "BUTTON" && el.textContent === text);

// Loads the same Yjs build the sites use (shared/vendor/yjs-bundle.min.js) into Node
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../shared/vendor/yjs-bundle.min.js", import.meta.url), "utf8");
globalThis.window ??= globalThis;
globalThis.dispatchEvent ??= () => {};
globalThis.Event ??= class {};
vm.runInThisContext(source);
export const Y = globalThis.Y;

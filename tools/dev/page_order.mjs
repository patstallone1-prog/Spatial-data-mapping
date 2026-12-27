// What a step of the page would read before it is there: a const, let or class of the page's top level that is declared
// further down than the statement that runs the step throws ("Cannot access ... before initialization"), typeof and all.
//
//   node --expose-internals tools/dev/page_order.mjs <function> ...      (the functions the page calls at its top level)
//
// Follows every function of the page the step can reach by name, so it may name one that is never really called there;
// it misses nothing that is called by its own name. The page takes an hour to build and this a few seconds.
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url), acorn = require("internal/deps/acorn/acorn/dist/acorn");
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/smc/renderer/page/module");

export function pageOrder(source, names) {
  const tree = acorn.parse(source, { ecmaVersion: "latest", sourceType: "module", allowAwaitOutsideFunction: true });
  const late = new Map(), functions = new Map();
  const bound = (p, out) => { if (!p) return; if (p.type === "Identifier") out.push(p.name); else if (p.type === "ObjectPattern") p.properties.forEach((q) => bound(q.value || q.argument, out)); else if (p.type === "ArrayPattern") p.elements.forEach((q) => bound(q, out)); else if (p.type === "AssignmentPattern") bound(p.left, out); else if (p.type === "RestElement") bound(p.argument, out); };
  for (const s of tree.body) {
    if (s.type === "FunctionDeclaration") functions.set(s.id.name, s);
    if (s.type === "ClassDeclaration") late.set(s.id.name, s.end);
    if (s.type === "VariableDeclaration") for (const d of s.declarations) {
      const got = []; bound(d.id, got);
      if (s.kind !== "var") for (const n of got) late.set(n, d.end);
      if (d.init && /Function/.test(d.init.type)) functions.set(got[0], d.init);
    }
  }
  // The top-level names a node reads: a name declared anywhere inside a function is taken for its own there.
  const memo = new Map();
  const reads = (root) => {
    if (memo.has(root)) return memo.get(root);
    const out = new Set(); memo.set(root, out);
    const visit = (node, own) => {
      if (!node || typeof node.type !== "string") return;
      if (/Function/.test(node.type)) {
        const mine = []; node.params.forEach((p) => bound(p, mine)); if (node.id) mine.push(node.id.name);
        const inner = (n) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(inner); if (n.type === "VariableDeclarator") bound(n.id, mine); if (/^(Function|Class)Declaration$/.test(n.type) && n.id) mine.push(n.id.name); if (n.type === "CatchClause") bound(n.param, mine); if (/Function/.test(n.type || "") && n !== node) return; for (const k in n) if (k !== "type") inner(n[k]); };
        inner(node.body); own = new Set([...own, ...mine]);
      }
      if (node.type === "Identifier") { if (!own.has(node.name)) out.add(node.name); return; }
      for (const k in node) {
        if (k === "type" || (k === "property" && node.type === "MemberExpression" && !node.computed) || (k === "key" && !node.computed)) continue;
        const v = node[k]; if (Array.isArray(v)) v.forEach((q) => visit(q, own)); else if (v && typeof v === "object") visit(v, own);
      }
    };
    visit(root, new Set()); return out;
  };
  const found = [];
  for (const name of names) {
    // (Where it runs: the first top-level statement that calls it and is no function itself.)
    const runs = tree.body.find((s) => s.type !== "FunctionDeclaration" && !(s.type === "VariableDeclaration" && s.declarations.every((d) => d.init && /Function/.test(d.init.type))) && reads(s).has(name));
    if (!functions.has(name)) throw new Error(`the page has no function ${name}`);
    const at = runs ? runs.start : functions.get(name).start, from = new Map([[name, null]]), queue = [name];
    while (queue.length) {
      const f = queue.shift();
      for (const n of reads(functions.get(f))) {
        if (late.has(n) && late.get(n) > at && !functions.has(n)) { const way = [n]; for (let q = f; q; q = from.get(q)) way.unshift(q); found.push({ step: name, reads: n, way: way.join(" > ") }); }
        else if (late.has(n) && late.get(n) > at) found.push({ step: name, reads: n, way: `${f} > ${n}` });
        if (functions.has(n) && !from.has(n)) { from.set(n, f); queue.push(n); }
      }
    }
  }
  return found.filter((q, i) => found.findIndex((r) => r.step === q.step && r.reads === q.reads) === i);
}
export const pageSource = () => readdirSync(DIR).filter((f) => f.endsWith(".js")).sort().map((f) => readFileSync(resolve(DIR, f), "utf8")).join("\n");
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = pageOrder(pageSource(), process.argv.slice(2));
  for (const { step, reads, way } of found) console.log(`${step}: ${reads}   (${way})`);
  console.log(`${found.length} read before they are there`); process.exit(found.length ? 1 : 0);
}

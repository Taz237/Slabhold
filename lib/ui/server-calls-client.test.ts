import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { it } from "node:test";
import ts from "typescript";

/**
 * On the server, everything a "use client" file exports is only a stand-in to render. Calling a
 * helper from one, or reading a constant, builds fine and then breaks the page for everyone
 * (/face-off, Dec 23). Helpers the server needs live in a file without "use client".
 */
const root = process.cwd();

function find(from: string, path: string): string | null {
  const base = path.startsWith("@/") ? join(root, path.slice(2)) : path.startsWith(".") ? join(dirname(from), path) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((file) => /\.tsx?$/.test(file) && existsSync(file)) ?? null;
}

type Source = { client: boolean; action: boolean; tree: ts.SourceFile };
const sources = new Map<string, Source>();
function read(file: string): Source {
  let source = sources.get(file);
  if (!source) {
    const tree = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const directive = (name: string) => tree.statements.some((one) => ts.isExpressionStatement(one) && ts.isStringLiteral(one.expression) && one.expression.text === name);
    source = { client: directive("use client"), action: directive("use server"), tree };
    sources.set(file, source);
  }
  return source;
}

/** Every use of a client file's export in this file that isn't rendering it. */
function misuse(file: string, names: ReadonlySet<string>): string[] {
  const bad: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const { parent } = node;
      const called = (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node;
      const readFrom = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node;
      const helper = !/^[A-Z][a-z0-9]|^[A-Z]$/.test(node.text) && !(ts.isPropertyAccessExpression(parent) && parent.name === node) && !(ts.isPropertyAssignment(parent) && parent.name === node) && !ts.isJsxAttribute(parent);
      if (called || readFrom || helper) bad.push(`${relative(root, file)}: ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(read(file).tree);
  return bad;
}

it("no server page, layout or route calls a helper from a \"use client\" file", () => {
  const queue = globSync("app/**/*.{ts,tsx}", { cwd: root }).filter((file) => !/\.test\.tsx?$/.test(file)).map((file) => join(root, file));
  const seen = new Set<string>();
  const bad: string[] = [];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const { client, tree } = read(file);
    if (client) continue;
    const fromClient = new Set<string>();
    for (const one of tree.statements) {
      if (!(ts.isImportDeclaration(one) || ts.isExportDeclaration(one)) || !one.moduleSpecifier || !ts.isStringLiteral(one.moduleSpecifier)) continue;
      const target = find(file, one.moduleSpecifier.text);
      if (!target) continue;
      if (ts.isExportDeclaration(one)) {
        if (!one.isTypeOnly) queue.push(target);
        continue;
      }
      const clause = one.importClause;
      if (clause?.isTypeOnly) continue;
      const names = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements.filter((name) => !name.isTypeOnly).map((name) => name.name.text) : [];
      if (clause?.namedBindings && names.length === 0 && !clause.name && ts.isNamedImports(clause.namedBindings)) continue;
      if (read(target).client) for (const name of names) fromClient.add(name);
      else queue.push(target);
    }
    if (fromClient.size > 0) bad.push(...misuse(file, fromClient));
  }
  assert.ok(seen.size > 100, `only ${seen.size} files read`);
  assert.deepEqual(bad, []);
});

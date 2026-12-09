# Contributing

## Node.js 22

Use Node.js 22. `.nvmrc` is `22`, and `package.json` sets `"engines": { "node": ">=22 <27" }`.

```bash
nvm use
npm ci
```

Vercel reads `engines.node` and deploys the newest major it supports that satisfies the range. `>=22 <27` allows Node 22 through 26, so Vercel can deploy on a newer major than 22. Local work stays on Node 22 through `.nvmrc`.

## Tests, lint, and build

```bash
npm test
npm run lint
npm run build
```

`npm test` runs `tsx --test "**/*.test.{ts,tsx}"`. The test runner discovers every `*.test.ts` and `*.test.tsx` file and skips `node_modules` and `.next`. Add a test by adding a file; do not edit `package.json` to register it.

`npm run lint` is ESLint. CI runs `npm run lint:ci`, which compares each `severity file:rule` entry in `eslint-baseline.json`. Line and column are ignored. The check fails when an entry's count rises or a new entry appears. The checked-in baseline is 20 errors and 12 warnings. ESLint runs with `--report-unused-disable-directives` because that flag does not change those counts.

A blanket disable names no rule. The check reads comments with `@typescript-eslint/parser` from every file in the ESLint JSON report, including files with zero messages. JavaScript files are parsed with JSX, and a parse failure is retried with JSX toggled before it is reported. `/* eslint-disable */`, `/* eslint-disable "" */`, `/* eslint-disable '' */`, and `// eslint-disable-line` / `// eslint-disable-next-line` with no rule after the justification are reported as `error <file>:(blanket-disable)` and fail. A file that still fails to parse is `error <file>:(parse-error)`. Check mode exits 1 when either finding is current, even if the baseline already lists it. A baseline file that contains either key is rejected, and neither key is written, including with `--allow-increase`. The current tree has none, so they are not in the baseline.

When findings disappear, `npm run lint:ci` stays green and prints `lower the baseline: run npm run lint:baseline`. That command rewrites `eslint-baseline.json` only when entries stay the same or drop, and it prints each dropped entry. Adding or raising entries requires `npm run lint:baseline -- --allow-increase`. Commit the updated file.

`npm run build` does not need environment variables. Public Supabase and site URL values are optional at build time; the app keeps local-only behavior when they are unset. Do not put real secrets in CI.

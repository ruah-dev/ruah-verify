# AGENTS.md

## Project: @ruah-dev/verify

**Did the agent actually finish?** Independent referee — not a thin `npm test`
wrapper. Identity: evidence per criterion, first-class `unverifiable`, stable
JSON verdict. `init` reads `package.json` scripts. CLI: `ruah verify` /
`ruah-verify`.

## Quality Gates

All changes must pass these checks before commit:

### Lint & format
1. `npm run format` (biome check --write)
2. `npm run lint` (biome check)

### Types & tests
1. `npm run build`
2. `npm run typecheck`
3. `npm test` (compiles TS tests via tsconfig.test.json, runs node:test)

## Coding Standards

- **Zero runtime dependencies.** Node built-ins only. Dev deps are fine.
- TypeScript `strict: true`; code must pass `tsc --noEmit`.
- Tests use the built-in `node:test` runner — no test frameworks.
- Tests must use temp dirs (`fs.mkdtemp`) — never write into the package folder or a real `.ruah/`.
- Conventional commits (feat:, fix:, docs:, etc.).
- No hardcoded secrets — grep for sk_live, AKIA, password= before commit.

## Verify-Specific Rules

- **Canonical types come from `@ruah-dev/schema`.** Never redefine `Workflow`, `Task`, `Claim`, `Artifact`, `Trace`, `Policy` locally. Verification-only types (Criterion, Check, Verdict, Evidence) live in `src/types.ts`.
- **Evidence is mandatory.** Every verdict carries `{ type, detail }` and, wherever output exists, an `excerpt`. A check that cannot produce evidence is a bug.
- **Never silently drop a criterion.** Anything not machine-checkable becomes status `unverifiable` and stays in the report.
- **Config root is `.ruah/` in the consumer's cwd** (`process.cwd()`), never inside the package folder.
- **Standalone first.** Never import other ruah tool packages (`@ruah-dev/schema` is the only allowed ruah import). The workflow.md parser must accept ruah-orch's format without requiring ruah-orch.
- The CLI must keep the contract: `--help`/`-h`/`--version` exit 0; every command supports `--json` (pure JSON on stdout, logs on stderr); exit codes 0/1/2.
- New check types need: a discriminated-union member in `src/types.ts`, validation in `src/criteria.ts`, an implementation in `src/checks.ts`, real temp-dir tests, and README + `--help` documentation — all in the same commit.

# ruah-verify — Deep Build Plan

> **Question it answers.** Did the agent actually finish?
>
> Not a thin `npm test` wrapper. The identity is exactly three things:
> per-criterion evidence, first-class `unverifiable`, and a stable JSON
> verdict. `init` from `package.json` (and other manifests) is the wedge.
> Any work item that does not serve that question is rejected.
>
> Read first: `../GROK_BUILD_PLAN.md` §T2 + §0.7, `../ENGINEERING_STANDARDS.md`.
> Package: `@ruah-dev/verify` · CLI: `ruah verify …` · Build slot: **T2**

## 1. Where the code is today (verified 2026-08-18)

63/63 tests pass, CLI runs. Modules: `checks.ts` (11K — check executors),
`criteria.ts`, `workflow.ts` (criteria from Workflow/Task), `runner.ts`, `glob.ts`
(own zero-dep glob), `init.ts`, `cli.ts`, `types.ts`, `errors.ts`, `index.ts`.
Confirmed behaviors from its own suite: `--json` report, strict mode
(unverifiable blocks pass), custom-command checks, helpful UserErrors.

**M0 audit deliverable:** `docs/gap-analysis.md` mapping each criterion type and
CLI command below to exists/partial/missing. The engine is largely built — the work
is the adoption wedge (`init`), report ergonomics, and hardening.

**Status 2026-08-19.** M0–M3 engine + `init` + `report --format md` are in
source (see CHANGELOG Unreleased). Remaining for §4 release: version bump,
git tag, npm publish, demo GIF (`files/demos/verify/` has a text session only).
This file's report sketch below does **not** match the shipped JSON — keep
the existing `verdicts` / `schemaVersion` from `@ruah-dev/schema` (see §8).

## 2. Product shape

The independent referee. Criteria are data; verify executes them and returns a
verdict with **evidence per criterion**; anything not machine-checkable is
`unverifiable`, never silently dropped, never `pass`.

### Criterion types (minimum set — confirm/complete in M0)

| type | check | evidence captured |
|---|---|---|
| `command` | exit code (+ optional stdout regex) | exit code, tail of stdout+stderr (bounded, e.g. last 2KB) |
| `file_exists` / `file_absent` | fs | resolved path |
| `file_matches` | regex against file | matching line + line number |
| `json_valid` | file parses; optional JSON-Schema-draft-07 validation via `@ruah-dev/schema` validators where applicable | parse error or schema errors |
| `no_diff` | command leaves worktree clean (formatter idempotence) | `git status --porcelain` output |
| `tests_pass` / `build_passes` | sugar over `command` with stack detection | as command |
| anything else | → `unverifiable` with the reason | the reason |

### Report contract (JSON, stable)

```json
{ "schemaVersion": "1", "verdict": "pass" | "fail" | "pass-with-unverifiable",
  "criteria": [ { "id": "tests", "status": "pass|fail|unverifiable|skipped|timeout",
                  "description": "...", "evidence": "...", "durationMs": 123 } ],
  "summary": { "total": 9, "pass": 7, "fail": 1, "unverifiable": 1 } }
```

Exit code: 0 only when verdict is `pass` (or `pass-with-unverifiable` unless
`--strict`). Fail/timeout → 1. The report is always printed, even on fail — a
verdict is a result, not a crash (standards §3).

## 3. Work plan

### M1 — Engine hardening
- Per-criterion `timeoutMs` (default 120s) → status `timeout`, never a hang.
- Parallel execution with **stable report order** (declaration order, not
  completion order) and a `--serial` escape hatch for criteria with side effects.
- Evidence bounds: cap captured output per criterion; note truncation explicitly.
- Working-directory discipline: criteria run at the repo root or a declared
  `cwd` relative to it; a criterion may never escape the repo (standards §5).
- Hostile-input suite: criteria file that is empty / not JSON / unknown type /
  duplicate ids (→ UserError naming the duplicate) / command that prints 10MB
  (→ bounded evidence, no OOM) / command that never exits (→ timeout status).

### M2 — `ruah verify init` (the adoption wedge)
- Detect stack from `package.json` scripts (`build`, `test`, `lint`, `typecheck`),
  `Cargo.toml`, `pyproject.toml`, `go.mod` — generate `.ruah/verify.json` with the
  matching command criteria plus a commented `unverifiable` example so users learn
  the concept in the file itself.
- Refuse to overwrite without `--force`. Generated file must immediately pass
  `ruah verify run` in a healthy repo — test this against ruah-schema itself
  (big-plan acceptance criterion).

### M3 — Reporting & release
- `ruah verify report --format md` from a saved report JSON: PR-comment-ready
  markdown (verdict badge, table, collapsed evidence in `<details>`). Golden-file
  tested (standards §4.1).
- README: quickstart, the strict-mode story, a GitHub Actions snippet, composition
  example (`ruah verify run --json | ruah watch render -` is future glue; today:
  pipe to `jq`). CHANGELOG, bump, tag.

## 4. Testing plan (beyond existing 63)

- Contract tests on the report shape incl. field ordering + schemaVersion.
- One fixture repo per stack for `init` detection (node/rust/python/go — tiny).
- Timeout test with a `sleep`-like command bounded at 10× margin (standards §4.3).
- Determinism: two runs → identical reports modulo `durationMs` (assert structure
  with durations zeroed by injected clock).
- Negative space: criterion with `cwd: "../../"` → UserError, nothing executed.
- CLI e2e: built binary, real repo fixture, assert exit codes for pass/fail/strict.

## 5. Acceptance criteria

- In a repo with a failing test: exit 1, verdict names the failing criterion, its
  evidence contains the stderr tail.
- Unverifiable criterion: appears in report as `unverifiable`; `--strict` flips
  overall to fail; without strict → `pass-with-unverifiable`, exit 0.
- `ruah verify init` in ruah-schema → generated criteria pass unmodified.
- Works via `ruah verify …` and standalone. Zero runtime deps. Verify green.

## 6. Demo asset (required — `files/demos/verify/`)

Split-screen GIF ≤ 30s: agent transcript claiming "done, all tests pass" (left);
`ruah verify run` returning FAIL with named criterion + evidence (right).
Caption: "the agent says it's done — prove it."

## 7. Don'ts

- No LLM judging, no flaky-test retry logic (that's the test suite's job), no
  CI-server ambitions. It orchestrates existing checks, nothing more.
- Never let `unverifiable` silently count as pass — that's the product's soul.

## 8. Plan-vs-code (keep; do not "fix" by renaming)

Recorded because this file's sketch in §2 is a wish-shape, not the contract.

| Plan said | Code does (shipped; consumers exist) |
|---|---|
| Report `schemaVersion: "1"` | Report `schemaVersion` is `@ruah-dev/schema` `SCHEMA_VERSION` (`0.1.0`). Criteria *file* from `init` uses `"1"`. |
| Report field `criteria` | Report field is `verdicts`. `summary.pass` kept. Additive `verdict` + `durationMs`. |
| Unknown type → `unverifiable` | Unknown type is `UserError`. A typo must not look like a human-review item. |
| `init` writes a *commented* unverifiable example | JSON has no comments. `init` writes a real `unverifiable` criterion so the file teaches the concept. |
| README "no criteria generation" | False after M2. `init` generates from `package.json` / Cargo / pyproject / go.mod. |

# @ruah-dev/verify

> Independent verification of agent work — acceptance criteria vs evidence.

**The agent says it's done — prove it.**

Coding agents are confident. They report "all tests pass, feature complete" whether or not that is true. `ruah-verify` is the independent referee: you declare acceptance criteria as machine-runnable checks, it executes them against the actual repo and returns a verdict with evidence for every single criterion. No criterion is ever silently dropped — anything that can't be machine-checked is explicitly flagged `unverifiable` for human review.

Part of the [ruah](https://ruah.sh) ecosystem ([github.com/ruah-dev](https://github.com/ruah-dev)). Works completely standalone — no orchestrator required.

## Install

```bash
npm i -g @ruah-dev/verify
# or, via the top-level ruah CLI (auto-discovers the verify namespace)
npm i -g @ruah-dev/cli @ruah-dev/verify
```

Requires Node.js >= 18.

## Quickstart (2 minutes)

```bash
cd your-repo
ruah-verify init        # writes a starter .ruah/verify.json
ruah-verify run         # verdict + evidence for every criterion
```

Output:

```
ruah-verify 0.1.0 — /your-repo/.ruah/verify.json

  [PASS] build — Project build passes
         `npm run build` exited 0
  [PASS] tests — Test suite passes
         `npm test` exited 0
  [PASS] readme-exists — README.md exists and is non-trivial
         `README.md` matches /\S/
  [PASS] no-debug-log — No stray debug.log left behind
         no file matches `debug.log`

  4 criteria: 4 passed, 0 failed, 0 unverifiable
  VERDICT: PASS
```

Exit code is `0` only when zero criteria failed — wire it straight into CI or an agent loop.

### GitHub Actions

```yaml
- name: ruah-verify
  run: npx @ruah-dev/verify run --json
```

`ruah-verify report last.json --format md` turns a saved JSON report into a
PR-comment table with collapsed evidence.

### JSON output (composable)

Every command supports `--json`: pure machine-readable JSON on stdout, logs on stderr.

```bash
ruah-verify run --json
```

```json
{
  "tool": "@ruah-dev/verify",
  "toolVersion": "0.1.0",
  "schemaVersion": "0.1.0",
  "source": ".ruah/verify.json",
  "verifiedAt": "2026-06-12T10:00:00.000Z",
  "strict": false,
  "verdicts": [
    {
      "id": "tests",
      "description": "Test suite passes",
      "status": "pass",
      "evidence": {
        "type": "tests_pass",
        "detail": "`npm test` exited 0",
        "excerpt": "pass 63\nfail 0"
      }
    }
  ],
  "summary": { "pass": true, "total": 1, "passed": 1, "failed": 0, "unverifiable": 0 }
}
```

## Criteria file

`.ruah/verify.json` (or any file via `--criteria`) is a JSON array of `{ id, description, check }`:

```json
[
  {
    "id": "api-tests",
    "description": "API test suite passes",
    "check": { "type": "command", "cmd": "npm test -- --grep api", "stdoutMatches": "passing" }
  },
  {
    "id": "endpoint-exists",
    "description": "Users endpoint implemented",
    "check": { "type": "file_exists", "path": "src/api/**/users.ts", "contentMatches": "export" }
  },
  {
    "id": "scratch-cleaned",
    "description": "No scratch files left",
    "check": { "type": "file_absent", "path": "**/*.tmp" }
  },
  {
    "id": "work-happened",
    "description": "The agent actually touched the API",
    "check": { "type": "git_diff_nonempty", "paths": ["src/api/**"] }
  },
  {
    "id": "version-bumped",
    "description": "package.json version is 1.2.x",
    "check": { "type": "json_path", "file": "package.json", "path": "version", "matches": "^1\\.2\\." }
  }
]
```

### Check types

| Type | Passes when | Key fields |
|------|-------------|-----------|
| `command` | command exits with expected code (+ optional stdout regex) | `cmd`, `expectExitCode?`, `stdoutMatches?`, `timeoutMs?` |
| `file_exists` | a path/glob matches at least one file (+ optional content regex) | `path`, `contentMatches?` |
| `file_absent` | no file matches the path/glob | `path` |
| `tests_pass` | `npm test` (or `cmd`) exits 0 | `cmd?`, `timeoutMs?` |
| `build_passes` | `npm run build` (or `cmd`) exits 0 | `cmd?`, `timeoutMs?` |
| `git_diff_nonempty` | working tree changed vs `base` (default HEAD); untracked counts | `paths?`, `base?` |
| `json_path` | dot-path resolves in a JSON file (+ optional `equals` / `matches`) | `file`, `path`, `equals?`, `matches?` |
| `unverifiable` | never — always flagged for human review | `reason?` |

Globs support `*`, `?`, and `**` (e.g. `src/api/**`, `**/*.test.ts`).

## Verifying a workflow task

If you run [ruah-orch](https://github.com/ruah-dev/ruah-orch) workflows, add an `acceptance` block to a task and verify it directly:

```md
### backend-api
- files: src/api/**
- acceptance: |
    - `npm test` passes
    - src/api/users.ts exists
    - API responses are friendly
- prompt: |
    Implement the backend API.
```

```bash
ruah-verify task .ruah/workflows/feature.md backend-api --json
```

Plain-text criteria are mapped heuristically: backticked commands become `command` checks, mentioned paths become `file_exists` / `file_absent` checks, "tests pass" / "build passes" phrasing becomes `tests_pass` / `build_passes`. Anything else is reported `unverifiable` — flagged, never dropped. Use `--strict` to make unverifiable criteria fail the verdict.

## CLI reference

```
ruah-verify run  [--criteria <file>] [--strict] [--json]
ruah-verify task <workflow.md> <taskId> [--strict] [--json]
ruah-verify init [--force] [--json]
ruah-verify --help | --version
```

Exit codes: `0` all criteria passed (unverifiable allowed unless `--strict`) · `1` failures or user error · `2` internal error.

## Library API

```ts
import { verify, loadCriteriaFile, parseWorkflowFile, criteriaFromTask } from "@ruah-dev/verify";

const criteria = loadCriteriaFile(".ruah/verify.json");
const report = await verify(criteria, { cwd: process.cwd(), strict: true });
if (!report.summary.pass) {
  for (const v of report.verdicts) console.log(v.id, v.status, v.evidence.detail);
}
```

Canonical types (`Workflow`, `Task`, …) come from [`@ruah-dev/schema`](https://github.com/ruah-dev/ruah-schema) — never redefined here.

## What v0.1 does NOT do

- **No sandboxing** — `command` / `tests_pass` / `build_passes` run real shell commands in your repo. Only verify criteria files you trust (same trust level as your own CI config).
- **No flakiness handling** — checks run once; there are no retries or quarantine for flaky tests.
- **No remote evidence** — no HTTP checks, no deployment probes, no screenshot diffs.
- **No LLM judging** — `unverifiable` criteria are surfaced for humans, not scored by a model.
- **No watch mode** — one-shot verification only.
- **No criteria generation** — it verifies criteria you wrote; it does not invent them from a diff.

## Zero runtime dependencies

`@ruah-dev/verify` has **zero** runtime dependencies — Node.js built-ins only. The single peer dependency is `@ruah-dev/schema` (the canonical type layer of the ecosystem, itself zero-dep).

## Links

- Ecosystem: [https://ruah.sh](https://ruah.sh)
- Organization: [https://github.com/ruah-dev](https://github.com/ruah-dev)
- Schema layer: [@ruah-dev/schema](https://github.com/ruah-dev/ruah-schema)
- Orchestrator: [@ruah-dev/orch](https://github.com/ruah-dev/ruah-orch)

## License

MIT

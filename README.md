# @ruah-dev/verify

> **Did the agent actually finish?**

Not a thin wrapper over `npm test`. `ruah-verify` is the independent referee.
Three things make the verdict trustworthy — protect them; do not add criterion
types nobody asked for:

1. **Evidence per criterion** — every check returns `{ type, detail, excerpt? }`.
   A fail names the criterion and keeps the stderr tail.
2. **`unverifiable` is first-class** — anything that cannot be machine-checked
   stays in the report. It never silently counts as pass. `--strict` makes it fail.
3. **Stable JSON** — `schemaVersion`, `verdict`, `verdicts[]`, `summary`. Other
   tools consume the file; field names do not churn.

`ruah verify init` reads `package.json` scripts (`build` / `test` / `lint` /
`typecheck`) — plus Cargo / pyproject / go.mod when present — and writes
`.ruah/verify.json`. That is the adoption wedge. You do not invent criteria
from a blank file.

```bash
npm i -g @ruah-dev/verify          # also installs `ruah`
cd your-repo
ruah verify init
ruah verify run --json
```

Requires Node.js >= 18. **Zero runtime dependencies** for the engine. Peer:
`@ruah-dev/schema`. `@ruah-dev/cli` is a *front-door* install dep so `ruah verify`
exists after `npm i -g @ruah-dev/verify`; the library does not import it.

## JSON output

```bash
$ ruah verify run --json
{
  "tool": "@ruah-dev/verify",
  "toolVersion": "0.1.0",
  "schemaVersion": "0.1.0",
  "source": ".ruah/verify.json",
  "verifiedAt": "2026-08-19T10:00:00.000Z",
  "strict": false,
  "verdict": "pass-with-unverifiable",
  "verdicts": [
    {
      "id": "tests",
      "description": "Test suite passes",
      "status": "pass",
      "evidence": {
        "type": "tests_pass",
        "detail": "`npm test` exited 0",
        "excerpt": "pass 63\nfail 0"
      },
      "durationMs": 412
    },
    {
      "id": "human-review",
      "description": "Example unverifiable criterion — replace or delete",
      "status": "unverifiable",
      "evidence": {
        "type": "unverifiable",
        "detail": "UX / design review is not machine-checkable"
      }
    }
  ],
  "summary": {
    "pass": true,
    "total": 2,
    "passed": 1,
    "failed": 0,
    "unverifiable": 1,
    "timeout": 0
  }
}
```

`schemaVersion` is the `@ruah-dev/schema` vocabulary version (`0.1.0` today),
not the criteria-file version. `init` writes `{ "schemaVersion": "1", "criteria": [...] }`.

Exit codes: `0` only when `verdict` is `pass` or `pass-with-unverifiable`
(unless `--strict`, which turns unverifiable into fail / exit 1). Fail / timeout
/ user error → `1`. Internal bug → `2`. `--json` keeps machines on stdout and
humans on stderr. A failed check is a verdict, not a crash.

### GitHub Actions / PR comment

```yaml
- name: ruah-verify
  run: npx @ruah-dev/verify run --json | tee last.json
- name: PR comment
  if: always()
  run: npx @ruah-dev/verify report last.json --format md >> "$GITHUB_STEP_SUMMARY"
```

```bash
ruah verify run --json | jq -e '.summary.pass'
ruah verify report last.json --format md
```

## Init from the files you already have

`.ruah/verify.json` is a JSON object `{ schemaVersion, criteria }` (a bare
array still loads). Each item is `{ id, description, check, cwd? }`.

```bash
ruah verify init          # refuse to overwrite
ruah verify init --force  # rewrite from current manifests
```

| Detected | Criterion |
|----------|-----------|
| `package.json` `scripts.build` | `build_passes` → `npm run build` |
| `package.json` `scripts.test` | `tests_pass` → `npm test` |
| `package.json` `scripts.lint` | `command` → `npm run lint` |
| `package.json` `scripts.typecheck` | `command` → `npm run typecheck` |
| `Cargo.toml` | `command` → `cargo test` |
| `pyproject.toml` / `setup.py` | `command` → `python -m pytest` |
| `go.mod` | `command` → `go test ./...` |
| always | `file_exists` README.md |
| always | one `unverifiable` example so the file teaches the concept |

Unknown check types are a `UserError` (typo must not become unverifiable).
`cwd` on a criterion must stay inside the verification root.

```json
{
  "schemaVersion": "1",
  "criteria": [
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
      "id": "copy-review",
      "description": "Error messages read as a human wrote them",
      "check": { "type": "unverifiable", "reason": "tone is not machine-checkable" }
    }
  ]
}
```

### Check types

| Type | Passes when | Key fields |
|------|-------------|-----------|
| `command` | command exits with expected code (+ optional stdout regex) | `cmd`, `expectExitCode?`, `stdoutMatches?`, `timeoutMs?` |
| `file_exists` | a path/glob matches at least one file (+ optional content regex) | `path`, `contentMatches?` |
| `file_absent` | no file matches the path/glob | `path` |
| `file_matches` | file content matches a regex | `path`, `pattern` |
| `tests_pass` | `npm test` (or `cmd`) exits 0 | `cmd?`, `timeoutMs?` |
| `build_passes` | `npm run build` (or `cmd`) exits 0 | `cmd?`, `timeoutMs?` |
| `git_diff_nonempty` | working tree changed vs `base` (default HEAD); untracked counts | `paths?`, `base?` |
| `no_diff` | `cmd` then `git status --porcelain` is empty | `cmd`, `timeoutMs?` |
| `json_path` | dot-path resolves in a JSON file (+ optional `equals` / `matches`) | `file`, `path`, `equals?`, `matches?` |
| `json_valid` | file parses as JSON (optional `@ruah-dev/schema` type) | `file`, `schema?` |
| `unverifiable` | never — always flagged for human review | `reason?` |

Globs support `*`, `?`, and `**`. Command evidence is bounded (truncated with
an explicit note). Per-criterion timeout defaults to 120s and reports status
`timeout`, not a hang. Criteria run in parallel; report order is declaration
order. `--serial` is the escape hatch for side-effecting checks.

## Second adapter: a workflow task

If you already have a [ruah-orch](https://github.com/ruah-dev/ruah-orch)
workflow, `ruah verify task` maps the task's `acceptance` block. First-priority
input is still `.ruah/verify.json` from `init` — this path is optional.

```bash
ruah verify task .ruah/workflows/feature.md backend-api --json
```

Heuristics: backticked commands → `command`, mentioned paths → `file_exists` /
`file_absent`, "tests pass" / "build passes" → `tests_pass` / `build_passes`.
Anything else is `unverifiable` — flagged, never dropped.

## CLI reference

```
ruah verify run  [--criteria <file>] [--strict] [--serial] [--json]
ruah verify task <workflow.md> <taskId> [--strict] [--serial] [--json]
ruah verify init [--force] [--json]
ruah verify report <file> [--format md] [--json]
ruah verify --help | --version
```

Standalone binary `ruah-verify` is identical. Exit codes: `0` verdict is pass
(or pass-with-unverifiable unless `--strict`) · `1` failures or user error ·
`2` internal error.

## Library API

```ts
import { verify, loadCriteriaFile } from "@ruah-dev/verify";

const criteria = loadCriteriaFile(".ruah/verify.json");
const report = await verify(criteria, { cwd: process.cwd(), strict: true });
if (report.verdict === "fail") {
  for (const v of report.verdicts) console.log(v.id, v.status, v.evidence.detail);
}
```

Canonical types (`Workflow`, `Task`, …) come from [`@ruah-dev/schema`](https://github.com/ruah-dev/ruah-schema) — never redefined here.

## Honest limits

- **No sandboxing** — `command` / `tests_pass` / `build_passes` / `no_diff` run
  real shell commands in your repo. Only verify criteria files you trust.
- **No flakiness handling** — checks run once; no retries.
- **No remote evidence** — no HTTP checks, no deployment probes, no screenshots.
- **No LLM judging** — `unverifiable` is for humans, not a model.
- **No watch mode** — one-shot verification only.
- **Unknown check types fail closed** — a typo is a `UserError`, not
  `unverifiable`. Only an explicit `unverifiable` check (or heuristic leftover
  from `task`) gets that status.

## Links

- Ecosystem: [https://ruah.sh](https://ruah.sh)
- Organization: [https://github.com/ruah-dev](https://github.com/ruah-dev)
- Schema layer: [@ruah-dev/schema](https://github.com/ruah-dev/ruah-schema)

## License

MIT

# Changelog

All notable changes to `@ruah-dev/verify` are documented here.

## 0.1.0 — 2026-06-12

Initial release.

- Criteria spec (`.ruah/verify.json` or any JSON file): `[{ id, description, check }]`
- Check types: `command` (exit code + optional stdout regex), `file_exists` (glob + optional content regex), `file_absent`, `tests_pass` (npm test or custom cmd), `build_passes` (npm run build or custom cmd), `git_diff_nonempty` (optionally scoped by globs and a base ref; counts untracked files), `json_path` (dot-path with `equals` / `matches`), `unverifiable` (explicit human-only)
- Verdict per criterion: `{ id, description, status: pass|fail|unverifiable, evidence: { type, detail, excerpt } }` plus overall summary `{ pass, total, passed, failed, unverifiable }`
- Workflow task verification: parses ruah-orch workflow markdown (with a `- acceptance: |` extension block) and maps plain-text criteria to checks heuristically — backticked commands → `command`, mentioned paths → `file_exists`/`file_absent`, "tests pass"/"build passes" phrasing → `tests_pass`/`build_passes`, everything else flagged `unverifiable`
- CLI `ruah-verify` with `run [--criteria <file>]`, `task <workflow.md> <taskId>`, and `init [--force]` — all supporting `--json` and `--strict`; exit codes 0/1/2 (exit 0 only when zero criteria failed; `--strict` makes unverifiable criteria fail)
- Zero-dependency glob engine (`*`, `?`, `**`) used by file and git checks
- Typed library API (`verify`, `runCheck`, `loadCriteriaFile`, `parseWorkflowFile`, `criteriaFromTask`, `initCriteriaFile`); canonical types imported from `@ruah-dev/schema`
- Zero runtime dependencies — Node.js built-ins only

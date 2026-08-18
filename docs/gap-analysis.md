# ruah-verify M0 gap analysis (2026-08-18, updated 2026-08-19)

Engine exists. M1–M3 code shipped. 2026-08-19 positioning: README / PLAN /
`--help` lead with "Did the agent actually finish?"

| Item | Status |
|---|---|
| command / file_exists / file_absent / tests_pass / build_passes | exists |
| file_matches | exists |
| json_valid | exists |
| no_diff | exists |
| unverifiable never silent | exists |
| timeoutMs (default 120s) | exists as status `timeout` |
| Parallel + stable order + `--serial` | exists |
| Evidence bound | exists (truncated with an explicit note) |
| cwd escape | exists (`resolveInsideRoot`) |
| `init` stack detection | exists (package.json / Cargo / pyproject / go.mod) |
| `report --format md` | exists |
| Report `verdict` / `durationMs` / schemaVersion 1 | **kept existing shape** — `verdicts` not `criteria`; `schemaVersion` is schema `0.1.0`; criteria file uses `"1"` |
| Unknown check type | rejected as UserError (kept — typo should not become unverifiable) |
| README / PLAN one-line question | exists (2026-08-19) |
| Demo GIF / version bump / npm publish | **not done** |

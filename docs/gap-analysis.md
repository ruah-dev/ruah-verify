# ruah-verify M0 gap analysis (2026-08-18)

Engine exists (63 tests). README is already a product page — not a lie.

| Item | Status |
|---|---|
| command / file_exists / file_absent / tests_pass / build_passes | exists |
| file_matches | **missing** (file_exists + contentMatches is the same job) |
| json_valid | **missing** (json_path exists) |
| no_diff | **missing** (git_diff_nonempty is the inverse) |
| unverifiable never silent | exists |
| timeoutMs (default 120s) | exists as fail, not status `timeout` |
| Parallel + stable order + `--serial` | **missing** (runner is sequential) |
| Evidence bound | exists (400 chars) — raise to 2KB + note truncation |
| cwd escape | **missing** |
| `init` stack detection | **missing** (hardcoded npm starter) |
| `report --format md` | **missing** |
| Report `verdict` / `durationMs` / schemaVersion 1 | **partial** — existing shape kept, fields added |
| Unknown check type | rejected as UserError (kept — typo should not become unverifiable) |

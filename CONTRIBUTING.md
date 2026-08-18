# Contributing to ruah-verify

Thanks for your interest in contributing! `@ruah-dev/verify` is the independent verification tool of the ruah ecosystem — here's how to get involved.

## Getting Started

```bash
# Clone the repo (plus the schema sibling for types)
git clone https://github.com/ruah-dev/ruah-verify.git
git clone https://github.com/ruah-dev/ruah-schema.git
cd ruah-schema && npm install && npm run build && cd ../ruah-verify

# Install dev dependencies
npm install

# Build
npm run build

# Run tests
npm test

# Typecheck
npm run typecheck

# Lint
npm run lint
```

## Project Structure

```
src/
  cli.ts          Entry point, arg parser, command router (run / task / init)
  index.ts        Public typed API surface
  types.ts        Verification vocabulary: Criterion, Check union, Verdict, Evidence
  checks.ts       Check implementations (command, files, git, json_path, ...)
  criteria.ts     Criteria file loading + validation, starter criteria
  workflow.ts     ruah-orch workflow.md parser + plain-text criteria heuristics
  runner.ts       verify() — runs checks, builds the report
  init.ts         ruah-verify init — starter .ruah/verify.json
  glob.ts         Zero-dep glob engine (*, ?, **)
  errors.ts       UserError (exit 1) vs internal errors (exit 2)
  version.ts      Package version lookup
test/
  *.test.ts       Tests (node:test built-in runner, temp-dir fixtures)
bin/
  ruah-verify.js  Thin ESM wrapper importing ../dist/cli.js
```

## Development Guidelines

### Zero Runtime Dependencies

This is a hard constraint. ruah-verify ships with zero `dependencies` in package.json (the only peer dependency is `@ruah-dev/schema`). If you need functionality that typically comes from a package, implement it with Node.js built-ins.

### TypeScript Strict Mode

The codebase uses `strict: true`. All code must pass `tsc --noEmit` with no errors. No `any` types except in test files where partial objects use `as unknown as Type`.

### Testing

Tests use Node.js built-in test runner (`node:test`), compiled from TypeScript via `tsconfig.test.json`. No test frameworks.

```bash
# Run all tests
npm test

# Run a single test file
npx tsc -p tsconfig.test.json && node --test dist-test/test/checks.test.js
```

Rules:
- Every check type needs real fixtures: real files, real commands, a real temp git repo for diff checks.
- Tests must use temp dirs (`fs.mkdtemp`) — never the package folder, never a real `.ruah/`.
- Every new feature or bug fix should include tests.

### Linting & Formatting

We use [Biome](https://biomejs.dev/) for linting and formatting.

```bash
# Check
npm run lint

# Auto-fix
npm run format
```

### Commit Convention

```
type(scope): description
```

Types: `feat`, `fix`, `docs`, `refactor`, `style`, `test`, `chore`

Examples:
- `feat: add http_probe check type`
- `fix(workflow): handle acceptance blocks without pipe`
- `docs: document json_path bracket indices`

### Branch Strategy

Trunk-based development on `main`. For contributions:

1. Fork the repo
2. Create a feature branch from `main`
3. Make your changes
4. Ensure all checks pass: `npm run typecheck && npm run lint && npm test`
5. Open a PR against `main`

## What to Contribute

### Roadmap Items

These are planned features that would be great contributions:

- **Retry/quarantine** — re-run flaky command checks N times before failing
- **`http_probe` check** — assert a local endpoint responds (status + body regex)
- **Coverage threshold check** — parse coverage summaries, assert minimums
- **Evidence artifacts** — optionally write the report to `.ruah/verify-report.json`
- **Better heuristics** — smarter mapping of plain-text acceptance criteria

### Bug Reports

Open an issue with:
- ruah-verify version (`ruah-verify --version`)
- Node.js version (`node --version`)
- OS
- Steps to reproduce (ideally the criteria JSON + expected vs actual verdict)

### Feature Requests

Open an issue describing:
- The use case
- How you'd expect it to work
- Why existing check types don't cover it

## Running the CLI Locally

```bash
npm run build
node bin/ruah-verify.js --help
node bin/ruah-verify.js init
node bin/ruah-verify.js run --json
```

Or link it globally:

```bash
npm link
ruah-verify --help
```

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).

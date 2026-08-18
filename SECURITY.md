# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

## Reporting a Vulnerability

If you discover a security vulnerability in ruah-verify, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, please email **peter.whzm@gmail.com** with:

- A description of the vulnerability
- Steps to reproduce it
- The potential impact
- Any suggested fix (optional)

You will receive an acknowledgment within 48 hours. We will work with you to understand the issue and coordinate a fix before any public disclosure.

## Security Considerations

ruah-verify is a local CLI tool that executes verification checks against a repository. Key security areas:

### Command Execution

The `command`, `tests_pass`, and `build_passes` check types execute shell commands from the criteria file (`shell: true`, in the consumer's working directory). **A criteria file has the same trust level as your CI configuration** — only run criteria files you wrote or reviewed. ruah-verify never invents or rewrites commands; it runs exactly what the criteria file declares. Git operations use `child_process` array-form arguments — never string concatenation.

### File System

ruah-verify reads the repository it is run in and writes only `.ruah/verify.json` (via `ruah-verify init`) under the consumer's working directory. It never writes outside the repository root and never modifies the files it verifies.

### No Network Access

ruah-verify makes no network requests. Verification is entirely local. (Commands declared in your criteria file may, of course, do whatever those commands do.)

### No Secrets

ruah-verify never reads, stores, or transmits credentials, API keys, or tokens. Command output captured as evidence excerpts is printed only to your terminal / stdout — review your criteria if your commands print secrets.

### Dependencies

ruah-verify has **zero runtime dependencies**. The only peer dependency is `@ruah-dev/schema`, the canonical (zero-dependency) type layer of the ruah ecosystem. The supply-chain surface from dev dependencies (TypeScript, Biome, @types/node) is not shipped in the published package.

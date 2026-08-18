/**
 * Package-specific types for @ruah-dev/verify.
 *
 * Canonical ecosystem types (Workflow, Task, Claim, Artifact, Trace, Policy)
 * are imported from `@ruah-dev/schema` — never redefined here. The types in
 * this file describe the verification vocabulary only: criteria, checks,
 * verdicts, and evidence.
 */

/** All supported check types. */
export const CHECK_TYPES = [
	"command",
	"file_exists",
	"file_absent",
	"file_matches",
	"tests_pass",
	"build_passes",
	"git_diff_nonempty",
	"no_diff",
	"json_path",
	"json_valid",
	"unverifiable",
] as const;

/** Union of supported check type names. */
export type CheckType = (typeof CHECK_TYPES)[number];

/** Run a shell command; pass when the exit code (and optional stdout regex) match. */
export interface CommandCheck {
	type: "command";
	/** Shell command to run (executed with `shell: true` in the target cwd). */
	cmd: string;
	/** Expected exit code. Defaults to 0. */
	expectExitCode?: number;
	/** Optional regex source that stdout must match. */
	stdoutMatches?: string;
	/** Per-check timeout in milliseconds. Defaults to 120000. */
	timeoutMs?: number;
}

/** Pass when at least one file matches the glob (and optional content regex). */
export interface FileExistsCheck {
	type: "file_exists";
	/** File path or glob, relative to the verification cwd (e.g. `src/api/**`). */
	path: string;
	/** Optional regex source the content of a matched file must contain. */
	contentMatches?: string;
}

/** Pass when no file matches the glob. */
export interface FileAbsentCheck {
	type: "file_absent";
	/** File path or glob, relative to the verification cwd. */
	path: string;
}

/** Pass when a file's content matches a regex. */
export interface FileMatchesCheck {
	type: "file_matches";
	path: string;
	/** Regex source the file content must match. */
	pattern: string;
}

/** Pass when a JSON file parses, optionally as a canonical schema type. */
export interface JsonValidCheck {
	type: "json_valid";
	file: string;
	/** Canonical schema type from @ruah-dev/schema, when set. */
	schema?: "workflow" | "task" | "claim" | "artifact" | "trace" | "policy";
}

/**
 * Pass when a command leaves the git worktree clean (formatter idempotence).
 * Runs `cmd` then asserts `git status --porcelain` is empty.
 */
export interface NoDiffCheck {
	type: "no_diff";
	cmd: string;
	timeoutMs?: number;
}

/** Run the test suite; pass on exit code 0. */
export interface TestsPassCheck {
	type: "tests_pass";
	/** Custom test command. Defaults to `npm test`. */
	cmd?: string;
	/** Per-check timeout in milliseconds. Defaults to 120000. */
	timeoutMs?: number;
}

/** Run the build; pass on exit code 0. */
export interface BuildPassesCheck {
	type: "build_passes";
	/** Custom build command. Defaults to `npm run build`. */
	cmd?: string;
	/** Per-check timeout in milliseconds. Defaults to 120000. */
	timeoutMs?: number;
}

/** Pass when the git working tree has changes (optionally filtered by globs). */
export interface GitDiffNonemptyCheck {
	type: "git_diff_nonempty";
	/** Optional globs — only changes matching at least one count. */
	paths?: string[];
	/** Git ref to diff against. Defaults to HEAD. Untracked files always count. */
	base?: string;
}

/** Pass when a dot-path inside a JSON file resolves (and optionally matches). */
export interface JsonPathCheck {
	type: "json_path";
	/** JSON file path, relative to the verification cwd. */
	file: string;
	/** Dot-path into the document, e.g. `scripts.test` or `items[0].name`. */
	path: string;
	/** Expected value (deep-equal comparison). */
	equals?: unknown;
	/** Regex source the resolved value must match (stringified for non-strings). */
	matches?: string;
}

/** A criterion that cannot be machine-checked — always reported, never silently dropped. */
export interface UnverifiableCheck {
	type: "unverifiable";
	/** Why this criterion cannot be verified automatically. */
	reason?: string;
}

/** Discriminated union of all checks. */
export type Check =
	| CommandCheck
	| FileExistsCheck
	| FileAbsentCheck
	| FileMatchesCheck
	| TestsPassCheck
	| BuildPassesCheck
	| GitDiffNonemptyCheck
	| NoDiffCheck
	| JsonPathCheck
	| JsonValidCheck
	| UnverifiableCheck;

/** One acceptance criterion: an id, a human description, and a machine check. */
export interface Criterion {
	/** Stable identifier, unique within a criteria set. */
	id: string;
	/** Human-readable description of what must hold. */
	description: string;
	/** The machine check that produces evidence. */
	check: Check;
	/** Optional cwd relative to the verification root. May not escape it. */
	cwd?: string;
}

/** Verdict status for one criterion. */
export type VerdictStatus =
	| "pass"
	| "fail"
	| "unverifiable"
	| "timeout"
	| "skipped";

/** Evidence collected while evaluating a check. */
export interface Evidence {
	/** The check type that produced this evidence. */
	type: string;
	/** One-line explanation of the outcome. */
	detail: string;
	/** Raw excerpt: command output, matched files, resolved values. */
	excerpt?: string;
}

/** Verdict for one criterion. */
export interface Verdict {
	id: string;
	description: string;
	status: VerdictStatus;
	evidence: Evidence;
	/** Wall time for this criterion, when measured. */
	durationMs?: number;
}

/** Aggregated result across all criteria. */
export interface VerifySummary {
	/** True when zero criteria failed (and, in strict mode, zero unverifiable). */
	pass: boolean;
	total: number;
	passed: number;
	failed: number;
	unverifiable: number;
	timeout?: number;
}

/** The full verification report. */
export interface VerifyReport {
	/** Producing tool. */
	tool: "@ruah-dev/verify";
	/** @ruah-dev/verify package version. */
	toolVersion: string;
	/** Canonical schema vocabulary version (from @ruah-dev/schema). */
	schemaVersion: string;
	/** Where the criteria came from: a file path or `workflow.md#task`. */
	source: string;
	/** ISO-8601 timestamp the verification ran. */
	verifiedAt: string;
	/** Whether strict mode (unverifiable counts as not-pass) was active. */
	strict: boolean;
	/** Overall verdict. Additive; `summary.pass` stays for existing consumers. */
	verdict?: "pass" | "fail" | "pass-with-unverifiable";
	verdicts: Verdict[];
	summary: VerifySummary;
}

/** Options for verify(). */
export interface VerifyOptions {
	/** Directory to verify in. Defaults to process.cwd(). */
	cwd?: string;
	/** Default timeout for command-style checks, in milliseconds. */
	timeoutMs?: number;
	/** Strict mode: unverifiable criteria block the overall pass. */
	strict?: boolean;
	/** Label recorded as the report source. */
	source?: string;
	/** Run criteria concurrently. Default true; `--serial` sets false. */
	parallel?: boolean;
	/** Injected clock for deterministic reports. */
	now?: () => number;
}

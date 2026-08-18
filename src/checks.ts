import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validate } from "@ruah-dev/schema";
import { findMatches, globToRegExp } from "./glob.js";
import type {
	BuildPassesCheck,
	Check,
	CommandCheck,
	Evidence,
	FileAbsentCheck,
	FileExistsCheck,
	FileMatchesCheck,
	GitDiffNonemptyCheck,
	JsonPathCheck,
	JsonValidCheck,
	NoDiffCheck,
	TestsPassCheck,
	UnverifiableCheck,
	VerdictStatus,
} from "./types.js";

/** Default timeout for command-style checks. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** Result of evaluating one check. */
export interface CheckResult {
	status: VerdictStatus;
	evidence: Evidence;
}

/** Resolved execution options handed to runCheck. */
export interface CheckContext {
	/** Directory the check runs in. */
	cwd: string;
	/** Default timeout for command-style checks. */
	timeoutMs?: number;
}

/** Last ~2KB of captured output — truncation is noted in the excerpt. */
const EXCERPT_MAX = 2048;

function excerptOf(text: string, max = EXCERPT_MAX): string {
	const trimmed = text.trim();
	if (trimmed.length <= max) {
		return trimmed;
	}
	const half = Math.floor((max - 7) / 2);
	return `${trimmed.slice(0, half)}\n[...]\n${trimmed.slice(-half)}`;
}

function compileRegex(source: string): RegExp | null {
	try {
		return new RegExp(source);
	} catch {
		return null;
	}
}

function pass(type: string, detail: string, excerpt?: string): CheckResult {
	return { status: "pass", evidence: { type, detail, excerpt } };
}

function fail(type: string, detail: string, excerpt?: string): CheckResult {
	return { status: "fail", evidence: { type, detail, excerpt } };
}

function timeoutResult(
	type: string,
	detail: string,
	excerpt?: string,
): CheckResult {
	return { status: "timeout", evidence: { type, detail, excerpt } };
}

function runShellCommand(
	type: string,
	cmd: string,
	ctx: CheckContext,
	options: {
		expectExitCode?: number;
		stdoutMatches?: string;
		timeoutMs?: number;
	},
): CheckResult {
	const timeout = options.timeoutMs ?? ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const result = spawnSync(cmd, {
		shell: true,
		cwd: ctx.cwd,
		encoding: "utf-8",
		timeout,
		maxBuffer: 16 * 1024 * 1024,
		env: { ...process.env, NO_COLOR: "1" },
	});

	const stdout = result.stdout ?? "";
	const stderr = result.stderr ?? "";
	const combined = stderr ? `${stdout}\n${stderr}` : stdout;

	if (result.error) {
		const timedOut =
			"code" in result.error && result.error.code === "ETIMEDOUT";
		if (timedOut) {
			return timeoutResult(
				type,
				`\`${cmd}\` timed out after ${timeout}ms`,
				excerptOf(combined),
			);
		}
		return fail(
			type,
			`\`${cmd}\` did not complete: ${result.error.message}`,
			excerptOf(combined),
		);
	}

	const expected = options.expectExitCode ?? 0;
	const code = result.status ?? -1;
	if (code !== expected) {
		return fail(
			type,
			`\`${cmd}\` exited ${code} (expected ${expected})`,
			excerptOf(combined) || "(no output)",
		);
	}

	if (options.stdoutMatches !== undefined) {
		const regex = compileRegex(options.stdoutMatches);
		if (!regex) {
			return fail(
				type,
				`invalid stdoutMatches regex: /${options.stdoutMatches}/`,
			);
		}
		if (!regex.test(stdout)) {
			return fail(
				type,
				`\`${cmd}\` exited ${code} but stdout did not match /${options.stdoutMatches}/`,
				excerptOf(stdout) || "(no output)",
			);
		}
		return pass(
			type,
			`\`${cmd}\` exited ${code}, stdout matched /${options.stdoutMatches}/`,
			excerptOf(stdout) || "(no output)",
		);
	}

	return pass(
		type,
		`\`${cmd}\` exited ${code}`,
		excerptOf(combined) || "(no output)",
	);
}

function checkCommand(check: CommandCheck, ctx: CheckContext): CheckResult {
	return runShellCommand("command", check.cmd, ctx, {
		expectExitCode: check.expectExitCode,
		stdoutMatches: check.stdoutMatches,
		timeoutMs: check.timeoutMs,
	});
}

function checkTestsPass(check: TestsPassCheck, ctx: CheckContext): CheckResult {
	const cmd = check.cmd ?? "npm test";
	return runShellCommand("tests_pass", cmd, ctx, {
		timeoutMs: check.timeoutMs,
	});
}

function checkBuildPasses(
	check: BuildPassesCheck,
	ctx: CheckContext,
): CheckResult {
	const cmd = check.cmd ?? "npm run build";
	return runShellCommand("build_passes", cmd, ctx, {
		timeoutMs: check.timeoutMs,
	});
}

function checkFileExists(
	check: FileExistsCheck,
	ctx: CheckContext,
): CheckResult {
	const matches = findMatches(ctx.cwd, check.path);
	if (matches.length === 0) {
		return fail("file_exists", `no file matches \`${check.path}\``);
	}

	if (check.contentMatches === undefined) {
		return pass(
			"file_exists",
			`${matches.length} file(s) match \`${check.path}\``,
			excerptOf(matches.slice(0, 20).join("\n")),
		);
	}

	const regex = compileRegex(check.contentMatches);
	if (!regex) {
		return fail(
			"file_exists",
			`invalid contentMatches regex: /${check.contentMatches}/`,
		);
	}

	for (const file of matches) {
		let content: string;
		try {
			content = readFileSync(join(ctx.cwd, file), "utf-8");
		} catch {
			continue;
		}
		const match = regex.exec(content);
		if (match) {
			const lineStart = content.lastIndexOf("\n", match.index) + 1;
			const lineEnd = content.indexOf("\n", match.index);
			const line = content.slice(
				lineStart,
				lineEnd === -1 ? undefined : lineEnd,
			);
			return pass(
				"file_exists",
				`\`${file}\` matches /${check.contentMatches}/`,
				excerptOf(line),
			);
		}
	}

	return fail(
		"file_exists",
		`${matches.length} file(s) match \`${check.path}\` but none match /${check.contentMatches}/`,
		excerptOf(matches.slice(0, 20).join("\n")),
	);
}

function checkFileAbsent(
	check: FileAbsentCheck,
	ctx: CheckContext,
): CheckResult {
	const matches = findMatches(ctx.cwd, check.path);
	if (matches.length === 0) {
		return pass("file_absent", `no file matches \`${check.path}\``);
	}
	return fail(
		"file_absent",
		`${matches.length} file(s) still match \`${check.path}\``,
		excerptOf(matches.slice(0, 20).join("\n")),
	);
}

function git(
	args: string[],
	cwd: string,
): { status: number | null; stdout: string } {
	const result = spawnSync("git", args, { cwd, encoding: "utf-8" });
	return { status: result.status, stdout: result.stdout ?? "" };
}

function checkGitDiffNonempty(
	check: GitDiffNonemptyCheck,
	ctx: CheckContext,
): CheckResult {
	const inside = git(["rev-parse", "--is-inside-work-tree"], ctx.cwd);
	if (inside.status !== 0 || inside.stdout.trim() !== "true") {
		return fail("git_diff_nonempty", `not a git repository: ${ctx.cwd}`);
	}

	const base = check.base ?? "HEAD";
	const changed = new Set<string>();

	const hasBase =
		git(["rev-parse", "--verify", "--quiet", base], ctx.cwd).status === 0;
	if (hasBase) {
		const diff = git(["diff", "--name-only", base], ctx.cwd);
		if (diff.status === 0) {
			for (const line of diff.stdout.split("\n")) {
				if (line.trim()) {
					changed.add(line.trim());
				}
			}
		}
	}

	const untracked = git(
		["ls-files", "--others", "--exclude-standard"],
		ctx.cwd,
	);
	if (untracked.status === 0) {
		for (const line of untracked.stdout.split("\n")) {
			if (line.trim()) {
				changed.add(line.trim());
			}
		}
	}

	let files = [...changed].sort();
	if (check.paths && check.paths.length > 0) {
		const regexes = check.paths.map((p) => globToRegExp(p));
		files = files.filter((f) => regexes.some((r) => r.test(f)));
	}

	const scope =
		check.paths && check.paths.length > 0
			? ` matching ${check.paths.join(", ")}`
			: "";
	if (files.length === 0) {
		return fail("git_diff_nonempty", `no changes${scope} against ${base}`);
	}
	return pass(
		"git_diff_nonempty",
		`${files.length} changed file(s)${scope} against ${base}`,
		excerptOf(files.slice(0, 20).join("\n")),
	);
}

interface JsonPathResolution {
	found: boolean;
	value: unknown;
}

/** Resolve a dot-path (with optional [n] indices) inside a parsed JSON value. */
export function resolveJsonPath(
	value: unknown,
	path: string,
): JsonPathResolution {
	const segments = path.split(".").filter(Boolean);
	let current: unknown = value;

	for (const segment of segments) {
		const match = /^([^[\]]+)((?:\[\d+\])*)$/.exec(segment);
		if (!match) {
			return { found: false, value: undefined };
		}
		const key = match[1];
		const indices = match[2];

		if (current === null || typeof current !== "object") {
			return { found: false, value: undefined };
		}
		if (Array.isArray(current) && /^\d+$/.test(key)) {
			current = current[Number(key)];
		} else {
			current = (current as Record<string, unknown>)[key];
		}
		if (current === undefined) {
			return { found: false, value: undefined };
		}

		for (const idx of indices.matchAll(/\[(\d+)\]/g)) {
			if (!Array.isArray(current)) {
				return { found: false, value: undefined };
			}
			current = current[Number(idx[1])];
			if (current === undefined) {
				return { found: false, value: undefined };
			}
		}
	}

	return { found: true, value: current };
}

function deepEqual(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function checkJsonPath(check: JsonPathCheck, ctx: CheckContext): CheckResult {
	let raw: string;
	try {
		raw = readFileSync(join(ctx.cwd, check.file), "utf-8");
	} catch {
		return fail("json_path", `cannot read \`${check.file}\``);
	}

	let doc: unknown;
	try {
		doc = JSON.parse(raw);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return fail("json_path", `\`${check.file}\` is not valid JSON: ${message}`);
	}

	const resolved = resolveJsonPath(doc, check.path);
	if (!resolved.found) {
		return fail(
			"json_path",
			`path \`${check.path}\` not found in \`${check.file}\``,
		);
	}

	const actual = JSON.stringify(resolved.value);

	if (check.equals !== undefined) {
		if (deepEqual(resolved.value, check.equals)) {
			return pass(
				"json_path",
				`\`${check.file}\` ${check.path} equals expected value`,
				excerptOf(actual),
			);
		}
		return fail(
			"json_path",
			`\`${check.file}\` ${check.path} is ${excerptOf(actual, 120)}, expected ${excerptOf(
				JSON.stringify(check.equals),
				120,
			)}`,
			excerptOf(actual),
		);
	}

	if (check.matches !== undefined) {
		const regex = compileRegex(check.matches);
		if (!regex) {
			return fail("json_path", `invalid matches regex: /${check.matches}/`);
		}
		const subject =
			typeof resolved.value === "string" ? resolved.value : actual;
		if (regex.test(subject)) {
			return pass(
				"json_path",
				`\`${check.file}\` ${check.path} matches /${check.matches}/`,
				excerptOf(subject),
			);
		}
		return fail(
			"json_path",
			`\`${check.file}\` ${check.path} does not match /${check.matches}/`,
			excerptOf(subject),
		);
	}

	return pass(
		"json_path",
		`\`${check.file}\` has path \`${check.path}\``,
		excerptOf(actual),
	);
}

function checkFileMatches(
	check: FileMatchesCheck,
	ctx: CheckContext,
): CheckResult {
	const result = checkFileExists(
		{
			type: "file_exists",
			path: check.path,
			contentMatches: check.pattern,
		},
		ctx,
	);
	return {
		...result,
		evidence: { ...result.evidence, type: "file_matches" },
	};
}

function checkJsonValid(check: JsonValidCheck, ctx: CheckContext): CheckResult {
	const file = join(ctx.cwd, check.file);
	if (!existsSync(file)) {
		return fail("json_valid", `file not found: ${check.file}`);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf-8"));
	} catch (err) {
		const detail = err instanceof Error ? err.message : String(err);
		return fail("json_valid", `${check.file} is not valid JSON: ${detail}`);
	}
	if (check.schema) {
		const result = validate(check.schema, parsed);
		if (!result.ok) {
			return fail(
				"json_valid",
				`${check.file} failed ${check.schema} schema`,
				excerptOf(
					result.errors.map((e) => `${e.path}: ${e.message}`).join("\n"),
				),
			);
		}
		return pass(
			"json_valid",
			`${check.file} is valid JSON and a valid ${check.schema}`,
		);
	}
	return pass("json_valid", `${check.file} is valid JSON`);
}

function checkNoDiff(check: NoDiffCheck, ctx: CheckContext): CheckResult {
	const ran = runShellCommand("no_diff", check.cmd, ctx, {
		timeoutMs: check.timeoutMs,
	});
	if (ran.status !== "pass") return ran;
	const status = git(["status", "--porcelain"], ctx.cwd);
	const dirty = status.stdout.trim();
	if (dirty === "") {
		return pass("no_diff", `\`${check.cmd}\` left the worktree clean`);
	}
	return fail(
		"no_diff",
		`\`${check.cmd}\` left a dirty worktree`,
		excerptOf(dirty),
	);
}

function checkUnverifiable(check: UnverifiableCheck): CheckResult {
	return {
		status: "unverifiable",
		evidence: {
			type: "unverifiable",
			detail: check.reason ?? "no automatic check available for this criterion",
		},
	};
}

/** Evaluate one check and return its verdict status plus evidence. */
export function runCheck(check: Check, ctx: CheckContext): CheckResult {
	switch (check.type) {
		case "command":
			return checkCommand(check, ctx);
		case "tests_pass":
			return checkTestsPass(check, ctx);
		case "build_passes":
			return checkBuildPasses(check, ctx);
		case "file_exists":
			return checkFileExists(check, ctx);
		case "file_absent":
			return checkFileAbsent(check, ctx);
		case "file_matches":
			return checkFileMatches(check, ctx);
		case "git_diff_nonempty":
			return checkGitDiffNonempty(check, ctx);
		case "no_diff":
			return checkNoDiff(check, ctx);
		case "json_path":
			return checkJsonPath(check, ctx);
		case "json_valid":
			return checkJsonValid(check, ctx);
		case "unverifiable":
			return checkUnverifiable(check);
	}
}

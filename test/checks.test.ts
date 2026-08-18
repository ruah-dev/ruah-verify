import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resolveJsonPath, runCheck } from "../src/index.js";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "ruah-verify-checks-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("command check", () => {
	it("passes on exit 0 and captures output as evidence", () => {
		const result = runCheck(
			{ type: "command", cmd: `node -e "console.log('hello-evidence')"` },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
		assert.equal(result.evidence.type, "command");
		assert.ok(result.evidence.excerpt?.includes("hello-evidence"));
	});

	it("fails on unexpected exit code with the code in the detail", () => {
		const result = runCheck(
			{ type: "command", cmd: `node -e "process.exit(3)"` },
			{ cwd: dir },
		);
		assert.equal(result.status, "fail");
		assert.ok(result.evidence.detail.includes("exited 3"));
		assert.ok(result.evidence.detail.includes("expected 0"));
	});

	it("respects expectExitCode", () => {
		const result = runCheck(
			{ type: "command", cmd: `node -e "process.exit(3)"`, expectExitCode: 3 },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
	});

	it("enforces stdoutMatches regex", () => {
		const ok = runCheck(
			{
				type: "command",
				cmd: `node -e "console.log('version 1.2.3')"`,
				stdoutMatches: "\\d+\\.\\d+\\.\\d+",
			},
			{ cwd: dir },
		);
		assert.equal(ok.status, "pass");

		const bad = runCheck(
			{
				type: "command",
				cmd: `node -e "console.log('nope')"`,
				stdoutMatches: "\\d+\\.\\d+\\.\\d+",
			},
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
		assert.ok(bad.evidence.detail.includes("did not match"));
	});

	it("runs in the provided cwd", () => {
		writeFileSync(join(dir, "marker.txt"), "found-me\n");
		const result = runCheck(
			{ type: "command", cmd: "cat marker.txt", stdoutMatches: "found-me" },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
	});

	it("fails cleanly on invalid regex", () => {
		const result = runCheck(
			{
				type: "command",
				cmd: "node -e \"console.log('x')\"",
				stdoutMatches: "[",
			},
			{ cwd: dir },
		);
		assert.equal(result.status, "fail");
		assert.ok(result.evidence.detail.includes("invalid"));
	});
});

describe("tests_pass / build_passes checks", () => {
	it("tests_pass uses the custom command and parses its exit code", () => {
		const pass = runCheck(
			{ type: "tests_pass", cmd: `node -e "process.exit(0)"` },
			{ cwd: dir },
		);
		assert.equal(pass.status, "pass");
		assert.equal(pass.evidence.type, "tests_pass");

		const fail = runCheck(
			{
				type: "tests_pass",
				cmd: `node -e "console.error('1 failing'); process.exit(1)"`,
			},
			{ cwd: dir },
		);
		assert.equal(fail.status, "fail");
		assert.ok(fail.evidence.excerpt?.includes("1 failing"));
	});

	it("build_passes uses the custom command", () => {
		const result = runCheck(
			{ type: "build_passes", cmd: `node -e "console.log('built')"` },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
		assert.equal(result.evidence.type, "build_passes");
	});
});

describe("file_exists / file_absent checks", () => {
	beforeEach(() => {
		mkdirSync(join(dir, "src"), { recursive: true });
		writeFileSync(join(dir, "src", "index.ts"), "export const verify = 1;\n");
	});

	it("file_exists passes on glob match and lists files as evidence", () => {
		const result = runCheck(
			{ type: "file_exists", path: "src/**/*.ts" },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
		assert.ok(result.evidence.excerpt?.includes("src/index.ts"));
	});

	it("file_exists fails when nothing matches", () => {
		const result = runCheck(
			{ type: "file_exists", path: "lib/**/*.js" },
			{ cwd: dir },
		);
		assert.equal(result.status, "fail");
		assert.ok(result.evidence.detail.includes("no file matches"));
	});

	it("file_exists checks content regex and excerpts the matching line", () => {
		const ok = runCheck(
			{
				type: "file_exists",
				path: "src/index.ts",
				contentMatches: "export const verify",
			},
			{ cwd: dir },
		);
		assert.equal(ok.status, "pass");
		assert.ok(ok.evidence.excerpt?.includes("export const verify = 1;"));

		const bad = runCheck(
			{
				type: "file_exists",
				path: "src/index.ts",
				contentMatches: "not-in-file",
			},
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
		assert.ok(bad.evidence.detail.includes("none match"));
	});

	it("file_absent passes when no file matches and fails when one does", () => {
		const ok = runCheck(
			{ type: "file_absent", path: "debug.log" },
			{ cwd: dir },
		);
		assert.equal(ok.status, "pass");

		writeFileSync(join(dir, "debug.log"), "oops\n");
		const bad = runCheck(
			{ type: "file_absent", path: "debug.log" },
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
		assert.ok(bad.evidence.excerpt?.includes("debug.log"));
	});
});

describe("git_diff_nonempty check", () => {
	function gitSetup(repo: string): void {
		const env = {
			...process.env,
			GIT_AUTHOR_NAME: "test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		};
		execFileSync("git", ["init", "-q"], { cwd: repo, env });
		writeFileSync(join(repo, "a.txt"), "one\n");
		execFileSync("git", ["add", "."], { cwd: repo, env });
		execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo, env });
	}

	it("fails outside a git repository", () => {
		const result = runCheck({ type: "git_diff_nonempty" }, { cwd: dir });
		assert.equal(result.status, "fail");
		assert.ok(result.evidence.detail.includes("not a git repository"));
	});

	it("fails on a clean tree, passes after modification", () => {
		gitSetup(dir);
		const clean = runCheck({ type: "git_diff_nonempty" }, { cwd: dir });
		assert.equal(clean.status, "fail");
		assert.ok(clean.evidence.detail.includes("no changes"));

		writeFileSync(join(dir, "a.txt"), "two\n");
		const dirty = runCheck({ type: "git_diff_nonempty" }, { cwd: dir });
		assert.equal(dirty.status, "pass");
		assert.ok(dirty.evidence.excerpt?.includes("a.txt"));
	});

	it("counts untracked files", () => {
		gitSetup(dir);
		writeFileSync(join(dir, "new-file.txt"), "fresh\n");
		const result = runCheck({ type: "git_diff_nonempty" }, { cwd: dir });
		assert.equal(result.status, "pass");
		assert.ok(result.evidence.excerpt?.includes("new-file.txt"));
	});

	it("filters changes by path globs", () => {
		gitSetup(dir);
		mkdirSync(join(dir, "docs"));
		writeFileSync(join(dir, "docs", "guide.md"), "# guide\n");

		const scoped = runCheck(
			{ type: "git_diff_nonempty", paths: ["docs/**"] },
			{ cwd: dir },
		);
		assert.equal(scoped.status, "pass");

		const outOfScope = runCheck(
			{ type: "git_diff_nonempty", paths: ["src/**"] },
			{ cwd: dir },
		);
		assert.equal(outOfScope.status, "fail");
		assert.ok(outOfScope.evidence.detail.includes("src/**"));
	});
});

describe("json_path check", () => {
	beforeEach(() => {
		writeFileSync(
			join(dir, "data.json"),
			JSON.stringify({
				name: "demo",
				version: "0.1.0",
				scripts: { test: "node --test" },
				items: [{ id: "first" }, { id: "second" }],
			}),
		);
	});

	it("passes when the path exists", () => {
		const result = runCheck(
			{ type: "json_path", file: "data.json", path: "scripts.test" },
			{ cwd: dir },
		);
		assert.equal(result.status, "pass");
		assert.ok(result.evidence.excerpt?.includes("node --test"));
	});

	it("compares with equals", () => {
		const ok = runCheck(
			{ type: "json_path", file: "data.json", path: "name", equals: "demo" },
			{ cwd: dir },
		);
		assert.equal(ok.status, "pass");

		const bad = runCheck(
			{ type: "json_path", file: "data.json", path: "name", equals: "other" },
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
		assert.ok(bad.evidence.detail.includes("expected"));
	});

	it("matches with a regex and supports array indices", () => {
		const semver = runCheck(
			{
				type: "json_path",
				file: "data.json",
				path: "version",
				matches: "^\\d+\\.\\d+\\.\\d+$",
			},
			{ cwd: dir },
		);
		assert.equal(semver.status, "pass");

		const indexed = runCheck(
			{
				type: "json_path",
				file: "data.json",
				path: "items[1].id",
				equals: "second",
			},
			{ cwd: dir },
		);
		assert.equal(indexed.status, "pass");
	});

	it("fails on missing path, missing file, and invalid JSON", () => {
		const missing = runCheck(
			{ type: "json_path", file: "data.json", path: "nope.deep" },
			{ cwd: dir },
		);
		assert.equal(missing.status, "fail");
		assert.ok(missing.evidence.detail.includes("not found"));

		const noFile = runCheck(
			{ type: "json_path", file: "absent.json", path: "a" },
			{ cwd: dir },
		);
		assert.equal(noFile.status, "fail");

		writeFileSync(join(dir, "broken.json"), "{ nope");
		const invalid = runCheck(
			{ type: "json_path", file: "broken.json", path: "a" },
			{ cwd: dir },
		);
		assert.equal(invalid.status, "fail");
		assert.ok(invalid.evidence.detail.includes("not valid JSON"));
	});
});

describe("unverifiable check", () => {
	it("reports unverifiable with the reason", () => {
		const result = runCheck(
			{ type: "unverifiable", reason: "needs a human eyeball" },
			{ cwd: dir },
		);
		assert.equal(result.status, "unverifiable");
		assert.equal(result.evidence.detail, "needs a human eyeball");
	});
});

describe("resolveJsonPath", () => {
	it("walks dot paths, numeric keys, and bracket indices", () => {
		const doc = { a: { b: [{ c: 42 }] } };
		assert.deepEqual(resolveJsonPath(doc, "a.b[0].c"), {
			found: true,
			value: 42,
		});
		assert.deepEqual(resolveJsonPath(doc, "a.b.0.c"), {
			found: true,
			value: 42,
		});
		assert.equal(resolveJsonPath(doc, "a.x").found, false);
		assert.equal(resolveJsonPath(doc, "a.b[9]").found, false);
	});
});

describe("new check types", () => {
	it("file_matches requires a regex hit", () => {
		writeFileSync(join(dir, "note.txt"), "hello world");
		const ok = runCheck(
			{ type: "file_matches", path: "note.txt", pattern: "hello" },
			{ cwd: dir },
		);
		assert.equal(ok.status, "pass");
		const bad = runCheck(
			{ type: "file_matches", path: "note.txt", pattern: "goodbye" },
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
	});

	it("json_valid parses and optionally checks a schema type", () => {
		writeFileSync(join(dir, "ok.json"), JSON.stringify({ name: "t1" }));
		const parsed = runCheck(
			{ type: "json_valid", file: "ok.json" },
			{ cwd: dir },
		);
		assert.equal(parsed.status, "pass");
		const asTask = runCheck(
			{ type: "json_valid", file: "ok.json", schema: "task" },
			{ cwd: dir },
		);
		assert.equal(asTask.status, "pass");
		writeFileSync(join(dir, "not-task.json"), JSON.stringify({ nope: true }));
		const bad = runCheck(
			{ type: "json_valid", file: "not-task.json", schema: "task" },
			{ cwd: dir },
		);
		assert.equal(bad.status, "fail");
	});

	it("command timeout becomes status timeout", () => {
		const result = runCheck(
			{ type: "command", cmd: "sleep 5", timeoutMs: 80 },
			{ cwd: dir },
		);
		assert.equal(result.status, "timeout");
		assert.match(result.evidence.detail, /timed out/);
	});
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { findMatches, listFiles, matchGlob } from "../src/index.js";

describe("matchGlob", () => {
	it("matches literal paths", () => {
		assert.equal(matchGlob("src/index.ts", "src/index.ts"), true);
		assert.equal(matchGlob("src/index.ts", "src/other.ts"), false);
	});

	it("* stays within one segment", () => {
		assert.equal(matchGlob("src/*.ts", "src/index.ts"), true);
		assert.equal(matchGlob("src/*.ts", "src/api/users.ts"), false);
	});

	it("** spans segments", () => {
		assert.equal(matchGlob("src/**", "src/api/users.ts"), true);
		assert.equal(matchGlob("src/**/*.ts", "src/api/users.ts"), true);
		assert.equal(matchGlob("src/**/*.ts", "src/index.ts"), true);
		assert.equal(matchGlob("src/**/*.ts", "test/index.ts"), false);
	});

	it("? matches exactly one character", () => {
		assert.equal(matchGlob("file?.txt", "file1.txt"), true);
		assert.equal(matchGlob("file?.txt", "file12.txt"), false);
	});

	it("escapes regex special characters in literals", () => {
		assert.equal(matchGlob("a+b.txt", "a+b.txt"), true);
		assert.equal(matchGlob("a+b.txt", "aab.txt"), false);
	});
});

describe("findMatches", () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "ruah-verify-glob-"));
		mkdirSync(join(dir, "src", "api"), { recursive: true });
		mkdirSync(join(dir, "node_modules", "pkg"), { recursive: true });
		writeFileSync(join(dir, "src", "index.ts"), "export {};\n");
		writeFileSync(join(dir, "src", "api", "users.ts"), "export {};\n");
		writeFileSync(join(dir, "node_modules", "pkg", "x.ts"), "skip\n");
		writeFileSync(join(dir, "README.md"), "# hi\n");
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("finds files by glob and skips node_modules", () => {
		const matches = findMatches(dir, "**/*.ts");
		assert.deepEqual(matches, ["src/api/users.ts", "src/index.ts"]);
	});

	it("resolves literal paths without walking", () => {
		assert.deepEqual(findMatches(dir, "README.md"), ["README.md"]);
		assert.deepEqual(findMatches(dir, "missing.md"), []);
	});

	it("listFiles returns sorted relative paths", () => {
		const files = listFiles(dir);
		assert.ok(files.includes("README.md"));
		assert.ok(files.includes("src/api/users.ts"));
		assert.ok(!files.some((f) => f.startsWith("node_modules")));
	});
});

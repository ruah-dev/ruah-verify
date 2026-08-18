import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { VerifyReport } from "../src/index.js";
import { detectStackCriteria, renderMarkdown } from "../src/index.js";

describe("renderMarkdown", () => {
	it("renders a table and collapsed evidence", () => {
		const report: VerifyReport = {
			tool: "@ruah-dev/verify",
			toolVersion: "0.1.0",
			schemaVersion: "0.1.0",
			source: "fixture",
			verifiedAt: "2026-08-18T00:00:00.000Z",
			strict: false,
			verdict: "fail",
			verdicts: [
				{
					id: "tests",
					description: "tests pass",
					status: "fail",
					evidence: { type: "tests_pass", detail: "exited 1", excerpt: "boom" },
				},
				{
					id: "review",
					description: "human",
					status: "unverifiable",
					evidence: { type: "unverifiable", detail: "needs a person" },
				},
			],
			summary: {
				pass: false,
				total: 2,
				passed: 0,
				failed: 1,
				unverifiable: 1,
				timeout: 0,
			},
		};
		const md = renderMarkdown(report);
		assert.match(md, /# ruah-verify: FAIL/);
		assert.match(md, /\| `tests` \| fail \|/);
		assert.match(md, /<details>/);
		assert.match(md, /boom/);
	});
});

describe("detectStackCriteria", () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "ruah-verify-init-"));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("maps package.json scripts to command criteria", () => {
		writeFileSync(
			join(dir, "package.json"),
			JSON.stringify({
				scripts: { build: "tsc", test: "node --test", lint: "biome check ." },
			}),
		);
		writeFileSync(join(dir, "README.md"), "hello");
		const { criteria, detected } = detectStackCriteria(dir);
		assert.ok(detected.includes("node"));
		assert.ok(criteria.some((c) => c.id === "build"));
		assert.ok(criteria.some((c) => c.id === "tests"));
		assert.ok(criteria.some((c) => c.id === "lint"));
		assert.ok(criteria.some((c) => c.check.type === "unverifiable"));
	});

	it("detects rust / python / go manifests", () => {
		writeFileSync(join(dir, "Cargo.toml"), "[package]\nname='x'\n");
		writeFileSync(join(dir, "go.mod"), "module x\n");
		writeFileSync(join(dir, "pyproject.toml"), "[project]\nname='x'\n");
		const { detected, criteria } = detectStackCriteria(dir);
		assert.ok(detected.includes("rust"));
		assert.ok(detected.includes("go"));
		assert.ok(detected.includes("python"));
		assert.ok(criteria.some((c) => c.id === "cargo-test"));
		assert.ok(criteria.some((c) => c.id === "go-test"));
		assert.ok(criteria.some((c) => c.id === "pytest"));
	});
});

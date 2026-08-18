import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SCHEMA_VERSION } from "@ruah-dev/schema";
import {
	type Criterion,
	loadCriteriaFile,
	parseCriteria,
	UserError,
	VERSION,
	verify,
} from "../src/index.js";

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "ruah-verify-runner-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("verify", () => {
	const criteria: Criterion[] = [
		{
			id: "ok-command",
			description: "node prints proof",
			check: {
				type: "command",
				cmd: `node -e "console.log('proof')"`,
				stdoutMatches: "proof",
			},
		},
		{
			id: "bad-file",
			description: "a file that does not exist",
			check: { type: "file_exists", path: "missing/file.txt" },
		},
		{
			id: "human-only",
			description: "the UX feels delightful",
			check: { type: "unverifiable", reason: "subjective" },
		},
	];

	it("produces a full report with verdicts, evidence, and summary", async () => {
		const report = await verify(criteria, { cwd: dir, source: "test-set" });

		assert.equal(report.tool, "@ruah-dev/verify");
		assert.equal(report.toolVersion, VERSION);
		assert.equal(report.schemaVersion, SCHEMA_VERSION);
		assert.equal(report.source, "test-set");
		assert.ok(!Number.isNaN(Date.parse(report.verifiedAt)));

		assert.equal(report.verdicts.length, 3);
		const [ok, bad, human] = report.verdicts;
		assert.equal(ok.status, "pass");
		assert.ok(ok.evidence.excerpt?.includes("proof"));
		assert.equal(bad.status, "fail");
		assert.equal(human.status, "unverifiable");
		assert.equal(human.evidence.detail, "subjective");

		assert.deepEqual(report.summary, {
			pass: false,
			total: 3,
			passed: 1,
			failed: 1,
			unverifiable: 1,
			timeout: 0,
		});
		assert.equal(report.verdict, "fail");
	});

	it("passes overall when nothing fails (unverifiable allowed by default)", async () => {
		const report = await verify([criteria[0], criteria[2]], { cwd: dir });
		assert.equal(report.summary.pass, true);
		assert.equal(report.summary.unverifiable, 1);
		assert.equal(report.strict, false);
	});

	it("strict mode makes unverifiable criteria block the pass", async () => {
		const report = await verify([criteria[0], criteria[2]], {
			cwd: dir,
			strict: true,
		});
		assert.equal(report.summary.pass, false);
		assert.equal(report.summary.failed, 0);
		assert.equal(report.strict, true);
		assert.equal(report.verdict, "fail");
	});

	it("sets pass-with-unverifiable when nothing failed", async () => {
		const report = await verify([criteria[0], criteria[2]], { cwd: dir });
		assert.equal(report.verdict, "pass-with-unverifiable");
	});

	it("keeps declaration order under parallel execution", async () => {
		const report = await verify(
			[
				{
					id: "z",
					description: "",
					check: { type: "command", cmd: "echo z" },
				},
				{
					id: "a",
					description: "",
					check: { type: "command", cmd: "echo a" },
				},
			],
			{ cwd: dir, parallel: true, now: () => 0 },
		);
		assert.deepEqual(
			report.verdicts.map((v) => v.id),
			["z", "a"],
		);
		assert.equal(report.verifiedAt, "1970-01-01T00:00:00.000Z");
	});

	it("refuses a criterion cwd that escapes the root", async () => {
		await assert.rejects(
			() =>
				verify(
					[
						{
							id: "escape",
							description: "",
							check: { type: "command", cmd: "echo hi" },
							cwd: "../",
						},
					],
					{ cwd: dir },
				),
			UserError,
		);
	});
});

describe("criteria loading", () => {
	it("loads a valid criteria file (bare array)", () => {
		const file = join(dir, "verify.json");
		writeFileSync(
			file,
			JSON.stringify([
				{ id: "a", description: "d", check: { type: "tests_pass" } },
			]),
		);
		const criteria = loadCriteriaFile(file);
		assert.equal(criteria.length, 1);
		assert.equal(criteria[0].id, "a");
	});

	it("accepts the { criteria: [...] } wrapper", () => {
		const parsed = parseCriteria(
			{ criteria: [{ id: "a", check: { type: "build_passes" } }] },
			"inline",
		);
		assert.equal(parsed.length, 1);
		assert.equal(parsed[0].description, "");
	});

	it("rejects a missing file with a helpful UserError", () => {
		assert.throws(
			() => loadCriteriaFile(join(dir, "absent.json")),
			(err: unknown) =>
				err instanceof UserError && err.message.includes("ruah-verify init"),
		);
	});

	it("rejects invalid JSON", () => {
		const file = join(dir, "broken.json");
		writeFileSync(file, "{ nope");
		assert.throws(
			() => loadCriteriaFile(file),
			(err: unknown) =>
				err instanceof UserError && err.message.includes("not valid JSON"),
		);
	});

	it("rejects unknown check types, missing ids, and duplicates", () => {
		assert.throws(
			() =>
				parseCriteria(
					[
						{ id: "x", check: { type: "telepathy" } },
						{ check: { type: "tests_pass" } },
						{ id: "y", check: { type: "tests_pass" } },
						{ id: "y", check: { type: "tests_pass" } },
					],
					"inline",
				),
			(err: unknown) =>
				err instanceof UserError &&
				err.message.includes("telepathy") &&
				err.message.includes('missing non-empty string "id"') &&
				err.message.includes("duplicate"),
		);
	});

	it("rejects checks missing required fields", () => {
		assert.throws(
			() => parseCriteria([{ id: "a", check: { type: "command" } }], "inline"),
			(err: unknown) =>
				err instanceof UserError && err.message.includes('"cmd"'),
		);
		assert.throws(
			() =>
				parseCriteria(
					[{ id: "a", check: { type: "json_path", file: "x.json" } }],
					"inline",
				),
			(err: unknown) =>
				err instanceof UserError && err.message.includes('"path"'),
		);
	});

	it("rejects an empty criteria list", () => {
		assert.throws(
			() => parseCriteria([], "inline"),
			(err: unknown) =>
				err instanceof UserError && err.message.includes("empty"),
		);
	});
});

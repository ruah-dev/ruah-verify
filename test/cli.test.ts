import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { VerifyReport } from "../src/index.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
// Compiled tests live in dist-test/test/, the compiled CLI in dist-test/src/.
const CLI = join(__dirname, "..", "src", "cli.js");

interface CliResult {
	status: number | null;
	stdout: string;
	stderr: string;
}

function run(args: string[], cwd: string): CliResult {
	const res = spawnSync(process.execPath, [CLI, ...args], {
		cwd,
		encoding: "utf-8",
		env: { ...process.env, NO_COLOR: "1" },
	});
	return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("ruah-verify CLI", () => {
	let dir: string;

	beforeEach(() => {
		// Temp dir — never the package folder, never a real .ruah
		dir = mkdtempSync(join(tmpdir(), "ruah-verify-cli-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("--help prints usage and exits 0", () => {
		const res = run(["--help"], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("ruah-verify"));
		assert.ok(res.stdout.includes("Usage:"));
		assert.ok(res.stdout.includes("git_diff_nonempty"));
		assert.ok(res.stdout.includes("Did the agent actually finish?"));
		assert.ok(res.stdout.includes("unverifiable"));
		assert.ok(res.stdout.includes("package.json"));
	});

	it("README leads with the one-line question and the three identity claims", () => {
		const readme = readFileSync(
			join(__dirname, "..", "..", "README.md"),
			"utf-8",
		);
		assert.match(readme, /\*\*Did the agent actually finish\?\*\*/);
		assert.match(readme, /Evidence per criterion/);
		assert.match(readme, /`unverifiable` is first-class/);
		assert.match(readme, /Stable JSON/);
		assert.match(readme, /ruah verify init/);
		assert.match(readme, /package\.json/);
	});

	it("-h is an alias for --help", () => {
		const res = run(["-h"], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("Usage:"));
	});

	it("--version prints the version and exits 0", () => {
		const res = run(["--version"], dir);
		assert.equal(res.status, 0);
		assert.match(res.stdout.trim(), /^ruah-verify \d+\.\d+\.\d+$/);
	});

	it("unknown commands exit 1", () => {
		const res = run(["frobnicate"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("Unknown command"));
	});

	it("init creates .ruah/verify.json and --json reports it", () => {
		const res = run(["init", "--json"], dir);
		assert.equal(res.status, 0);

		const parsed = JSON.parse(res.stdout) as {
			created: string;
			criteria: number;
		};
		assert.equal(parsed.created, join(".ruah", "verify.json"));
		assert.ok(parsed.criteria >= 3);

		const file = join(dir, ".ruah", "verify.json");
		assert.ok(existsSync(file));
		const written = JSON.parse(readFileSync(file, "utf-8")) as {
			criteria?: unknown[];
		};
		const list = Array.isArray(written) ? written : written.criteria;
		assert.ok(Array.isArray(list));
		assert.equal(list.length, parsed.criteria);
	});

	it("init refuses to overwrite without --force", () => {
		assert.equal(run(["init"], dir).status, 0);
		const second = run(["init"], dir);
		assert.equal(second.status, 1);
		assert.ok(second.stderr.includes("--force"));
		assert.equal(run(["init", "--force"], dir).status, 0);
	});

	it("run with no criteria file is a user error (exit 1)", () => {
		const res = run(["run"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("criteria file not found"));
	});

	it("run --json emits a valid report on stdout and exits 0 when all pass", () => {
		writeFileSync(join(dir, "hello.txt"), "evidence\n");
		const criteriaFile = join(dir, "criteria.json");
		writeFileSync(
			criteriaFile,
			JSON.stringify([
				{
					id: "file",
					description: "hello.txt exists",
					check: {
						type: "file_exists",
						path: "hello.txt",
						contentMatches: "evidence",
					},
				},
				{
					id: "cmd",
					description: "node runs",
					check: {
						type: "command",
						cmd: `node -e "console.log('ok')"`,
						stdoutMatches: "ok",
					},
				},
			]),
		);

		const res = run(["run", "--criteria", criteriaFile, "--json"], dir);
		assert.equal(res.status, 0);

		const report = JSON.parse(res.stdout) as VerifyReport;
		assert.equal(report.tool, "@ruah-dev/verify");
		assert.equal(report.summary.pass, true);
		assert.deepEqual(
			report.verdicts.map((v) => v.status),
			["pass", "pass"],
		);
		assert.ok(report.verdicts[1].evidence.excerpt?.includes("ok"));
		// Human logs go to stderr, stdout stays pure JSON
		assert.ok(res.stderr.includes("verifying 2 criteria"));
	});

	it("run exits 1 when a criterion fails and the verdict says why", () => {
		const criteriaFile = join(dir, "criteria.json");
		writeFileSync(
			criteriaFile,
			JSON.stringify([
				{
					id: "boom",
					description: "command that fails",
					check: { type: "command", cmd: `node -e "process.exit(7)"` },
				},
			]),
		);

		const res = run(["run", "--criteria", criteriaFile, "--json"], dir);
		assert.equal(res.status, 1);
		const report = JSON.parse(res.stdout) as VerifyReport;
		assert.equal(report.summary.failed, 1);
		assert.ok(report.verdicts[0].evidence.detail.includes("exited 7"));
	});

	it("unverifiable criteria exit 0 by default but 1 with --strict", () => {
		const criteriaFile = join(dir, "criteria.json");
		writeFileSync(
			criteriaFile,
			JSON.stringify([
				{
					id: "vibes",
					description: "the vibes are good",
					check: { type: "unverifiable", reason: "vibes are human territory" },
				},
			]),
		);

		const relaxed = run(["run", "--criteria", criteriaFile, "--json"], dir);
		assert.equal(relaxed.status, 0);
		const relaxedReport = JSON.parse(relaxed.stdout) as VerifyReport;
		assert.equal(relaxedReport.summary.unverifiable, 1);
		assert.equal(relaxedReport.summary.pass, true);

		const strict = run(
			["run", "--criteria", criteriaFile, "--strict", "--json"],
			dir,
		);
		assert.equal(strict.status, 1);
		const strictReport = JSON.parse(strict.stdout) as VerifyReport;
		assert.equal(strictReport.summary.pass, false);
	});

	it("human output prints verdict lines and a summary", () => {
		const criteriaFile = join(dir, "criteria.json");
		writeFileSync(
			criteriaFile,
			JSON.stringify([
				{
					id: "ok",
					description: "works",
					check: { type: "command", cmd: "node -e ''" },
				},
			]),
		);
		const res = run(["run", "--criteria", criteriaFile], dir);
		assert.equal(res.status, 0);
		assert.ok(res.stdout.includes("[PASS] ok"));
		assert.ok(res.stdout.includes("VERDICT: PASS"));
	});

	it("task verifies a workflow task's acceptance criteria end to end", () => {
		mkdirSync(join(dir, "src", "api"), { recursive: true });
		writeFileSync(
			join(dir, "src", "api", "users.ts"),
			"export const users = [];\n",
		);
		const workflowFile = join(dir, "feature.md");
		writeFileSync(
			workflowFile,
			[
				"# Workflow: feature",
				"",
				"## Tasks",
				"",
				"### backend-api",
				"- files: src/api/**",
				"- acceptance: |",
				'    - `node -e "process.exit(0)"` passes',
				"    - src/api/users.ts exists",
				"    - the API feels intuitive",
				"",
			].join("\n"),
		);

		const res = run(["task", workflowFile, "backend-api", "--json"], dir);
		assert.equal(res.status, 0);

		const report = JSON.parse(res.stdout) as VerifyReport;
		assert.equal(report.source, `${workflowFile}#backend-api`);
		assert.deepEqual(
			report.verdicts.map((v) => v.status),
			["pass", "pass", "unverifiable"],
		);
		assert.equal(report.summary.pass, true);
	});

	it("task with a missing task id exits 1 and lists available tasks", () => {
		const workflowFile = join(dir, "feature.md");
		writeFileSync(
			workflowFile,
			"# Workflow: f\n\n## Tasks\n\n### only-task\n- files: a/**\n",
		);
		const res = run(["task", workflowFile, "ghost"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("only-task"));
	});

	it("task without arguments exits 1 with usage", () => {
		const res = run(["task"], dir);
		assert.equal(res.status, 1);
		assert.ok(res.stderr.includes("usage: ruah-verify task"));
	});

	it("report --format md renders a saved JSON report", () => {
		const reportFile = join(dir, "last.json");
		writeFileSync(
			reportFile,
			JSON.stringify({
				tool: "@ruah-dev/verify",
				toolVersion: "0.1.0",
				schemaVersion: "0.1.0",
				source: "x",
				verifiedAt: "2026-08-18T00:00:00.000Z",
				strict: false,
				verdict: "pass",
				verdicts: [
					{
						id: "readme",
						description: "exists",
						status: "pass",
						evidence: { type: "file_exists", detail: "ok" },
					},
				],
				summary: {
					pass: true,
					total: 1,
					passed: 1,
					failed: 0,
					unverifiable: 0,
				},
			}),
		);
		const res = run(["report", reportFile, "--format", "md"], dir);
		assert.equal(res.status, 0);
		assert.match(res.stdout, /# ruah-verify: PASS/);
		assert.match(res.stdout, /readme/);
	});
});

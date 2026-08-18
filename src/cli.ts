#!/usr/bin/env node

import { join } from "node:path";
import { loadCriteriaFile } from "./criteria.js";
import { UserError } from "./errors.js";
import { initCriteriaFile } from "./init.js";
import { verify } from "./runner.js";
import type { Criterion, Verdict, VerifyReport } from "./types.js";
import { VERSION } from "./version.js";
import { criteriaFromTask, findTask, parseWorkflowFile } from "./workflow.js";

interface ParsedArgs {
	_: string[];
	flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
	const args: ParsedArgs = { _: [], flags: {} };
	let i = 0;
	while (i < argv.length) {
		const arg = argv[i];
		if (arg.startsWith("--")) {
			const key = arg.slice(2);
			const next = argv[i + 1];
			if (!next || next.startsWith("-")) {
				args.flags[key] = true;
			} else {
				args.flags[key] = next;
				i++;
			}
		} else if (arg.startsWith("-") && arg.length === 2) {
			args.flags[arg.slice(1)] = true;
		} else {
			args._.push(arg);
		}
		i++;
	}
	return args;
}

const HELP = `
ruah-verify — independent verification of agent work

"The agent says it's done — prove it." Runs acceptance criteria as real
checks (commands, files, tests, builds, git diffs, JSON paths) and reports
a verdict with evidence for every criterion.

Usage:
  ruah-verify run [--criteria <file>] [--strict] [--json]
      Verify criteria from a JSON file (default: .ruah/verify.json)

  ruah-verify task <workflow.md> <taskId> [--strict] [--json]
      Verify a ruah-orch workflow task's acceptance criteria.
      Plain-text criteria are mapped to checks heuristically; anything
      that cannot be machine-checked is flagged "unverifiable".

  ruah-verify init [--force] [--json]
      Write a starter .ruah/verify.json into the current repo.

Check types (in .ruah/verify.json):
  command            run a shell command, expect exit code (+ stdout regex)
  file_exists        a path/glob matches (+ optional content regex)
  file_absent        no file matches the path/glob
  tests_pass         npm test (or custom cmd) exits 0
  build_passes       npm run build (or custom cmd) exits 0
  git_diff_nonempty  working tree changed (optionally scoped by globs)
  json_path          dot-path in a JSON file exists / equals / matches
  unverifiable       explicitly human-only — always flagged in the report

Options:
  --criteria <file>  Criteria file for "run" (default: .ruah/verify.json)
  --strict           Unverifiable criteria fail the overall verdict
  --json             Machine-readable JSON on stdout (logs go to stderr)
  --help, -h         Show this help
  --version, -v      Show version

Exit codes:
  0  all criteria passed (unverifiable allowed unless --strict)
  1  one or more criteria failed, or user error
  2  internal error
`;

function statusMark(status: Verdict["status"]): string {
	if (status === "pass") {
		return "PASS";
	}
	if (status === "fail") {
		return "FAIL";
	}
	return "????";
}

function printHumanReport(report: VerifyReport): void {
	console.log(`ruah-verify ${report.toolVersion} — ${report.source}`);
	console.log("");
	for (const verdict of report.verdicts) {
		console.log(
			`  [${statusMark(verdict.status)}] ${verdict.id} — ${verdict.description || "(no description)"}`,
		);
		console.log(`         ${verdict.evidence.detail}`);
		if (verdict.status === "fail" && verdict.evidence.excerpt) {
			const lines = verdict.evidence.excerpt.split("\n").slice(0, 8);
			for (const line of lines) {
				console.log(`         | ${line}`);
			}
		}
	}
	const s = report.summary;
	console.log("");
	console.log(
		`  ${s.total} criteria: ${s.passed} passed, ${s.failed} failed, ${s.unverifiable} unverifiable`,
	);
	if (s.unverifiable > 0 && !report.strict) {
		console.log(
			"  (unverifiable criteria need human review — use --strict to make them fail)",
		);
	}
	console.log(`  VERDICT: ${s.pass ? "PASS" : "FAIL"}`);
}

async function runAndReport(
	criteria: Criterion[],
	source: string,
	flags: ParsedArgs["flags"],
): Promise<number> {
	const json = flags.json === true;
	const strict = flags.strict === true;

	if (json) {
		console.error(`verifying ${criteria.length} criteria in ${process.cwd()}`);
	}

	const report = await verify(criteria, {
		cwd: process.cwd(),
		strict,
		source,
	});

	if (json) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		printHumanReport(report);
	}
	return report.summary.pass ? 0 : 1;
}

async function cmdRun(args: ParsedArgs): Promise<number> {
	const criteriaPath =
		typeof args.flags.criteria === "string"
			? args.flags.criteria
			: join(process.cwd(), ".ruah", "verify.json");
	const criteria = loadCriteriaFile(criteriaPath);
	return runAndReport(criteria, criteriaPath, args.flags);
}

async function cmdTask(args: ParsedArgs): Promise<number> {
	const workflowPath = args._[1];
	const taskId = args._[2];
	if (!workflowPath || !taskId) {
		throw new UserError(
			"usage: ruah-verify task <workflow.md> <taskId> [--strict] [--json]",
		);
	}
	const workflow = parseWorkflowFile(workflowPath);
	const task = findTask(workflow, taskId);
	const criteria = criteriaFromTask(task);
	return runAndReport(criteria, `${workflowPath}#${taskId}`, args.flags);
}

function cmdInit(args: ParsedArgs): number {
	const result = initCriteriaFile(process.cwd(), args.flags.force === true);
	if (args.flags.json === true) {
		console.log(JSON.stringify(result, null, 2));
	} else {
		console.log(
			`Created ${result.created} with ${result.criteria} starter criteria.`,
		);
		console.log("");
		console.log("Next steps:");
		console.log(
			"  1. Edit .ruah/verify.json to match your acceptance criteria",
		);
		console.log("  2. Run: ruah-verify run");
	}
	return 0;
}

async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2));

	if (args.flags.help === true || args.flags.h === true) {
		console.log(HELP.trim());
		process.exit(0);
	}
	if (args.flags.version === true || args.flags.v === true) {
		console.log(`ruah-verify ${VERSION}`);
		process.exit(0);
	}

	const command = args._[0];
	if (!command) {
		console.log(HELP.trim());
		process.exit(0);
	}

	try {
		let exitCode: number;
		switch (command) {
			case "run":
				exitCode = await cmdRun(args);
				break;
			case "task":
				exitCode = await cmdTask(args);
				break;
			case "init":
				exitCode = cmdInit(args);
				break;
			default:
				console.error(`Unknown command: ${command}`);
				console.error("Run ruah-verify --help for usage");
				process.exit(1);
				return;
		}
		process.exit(exitCode);
	} catch (err: unknown) {
		if (err instanceof UserError) {
			console.error(`error: ${err.message}`);
			process.exit(1);
		}
		const message = err instanceof Error ? err.message : String(err);
		console.error(`internal error: ${message}`);
		if (process.env.RUAH_DEBUG) {
			console.error(err instanceof Error ? err.stack : err);
		}
		process.exit(2);
	}
}

main();

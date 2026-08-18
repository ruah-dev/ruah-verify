import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	criteriaFromTask,
	findTask,
	parseWorkflowFile,
	UserError,
} from "../src/index.js";

const WORKFLOW = `# Workflow: example-feature

## Config
- base: main
- parallel: true

## Tasks

### backend-api
- files: src/api/**, src/models/**
- executor: claude-code
- depends: []
- acceptance: |
    - \`npm test\` passes
    - src/api/users.ts exists
    - API responses are friendly and well-documented
    - debug.log is removed
- prompt: |
    Implement the backend API endpoints.
    Follow existing patterns in the codebase.

### integration-tests
- files: tests/**
- executor: claude-code
- depends: [backend-api]
- prompt: |
    Write integration tests.
`;

let dir: string;
let workflowPath: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "ruah-verify-wf-"));
	workflowPath = join(dir, "example-feature.md");
	writeFileSync(workflowPath, WORKFLOW);
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("parseWorkflowFile", () => {
	it("parses name, config, and tasks in the orch format", () => {
		const workflow = parseWorkflowFile(workflowPath);
		assert.equal(workflow.name, "example-feature");
		assert.equal(workflow.config?.base, "main");
		assert.equal(workflow.config?.parallel, true);
		assert.equal(workflow.tasks.length, 2);

		const backend = workflow.tasks[0];
		assert.equal(backend.name, "backend-api");
		assert.deepEqual(backend.files, ["src/api/**", "src/models/**"]);
		assert.equal(backend.executor, "claude-code");
		assert.deepEqual(backend.depends, []);
		assert.ok(backend.prompt?.includes("Implement the backend API endpoints."));

		const tests = workflow.tasks[1];
		assert.deepEqual(tests.depends, ["backend-api"]);
	});

	it("extracts acceptance criteria from the acceptance block", () => {
		const workflow = parseWorkflowFile(workflowPath);
		const backend = workflow.tasks[0];
		assert.deepEqual(backend.acceptanceCriteria, [
			"`npm test` passes",
			"src/api/users.ts exists",
			"API responses are friendly and well-documented",
			"debug.log is removed",
		]);
	});

	it("throws UserError for a missing file", () => {
		assert.throws(
			() => parseWorkflowFile(join(dir, "nope.md")),
			(err: unknown) => err instanceof UserError,
		);
	});
});

describe("findTask", () => {
	it("finds a task by name", () => {
		const workflow = parseWorkflowFile(workflowPath);
		assert.equal(findTask(workflow, "backend-api").name, "backend-api");
	});

	it("throws UserError listing available tasks", () => {
		const workflow = parseWorkflowFile(workflowPath);
		assert.throws(
			() => findTask(workflow, "ghost"),
			(err: unknown) =>
				err instanceof UserError && err.message.includes("backend-api"),
		);
	});
});

describe("criteriaFromTask heuristics", () => {
	it("maps backticked commands, paths, and plain text", () => {
		const workflow = parseWorkflowFile(workflowPath);
		const criteria = criteriaFromTask(workflow.tasks[0]);

		assert.equal(criteria.length, 4);
		assert.deepEqual(
			criteria.map((c) => c.id),
			["backend-api-c1", "backend-api-c2", "backend-api-c3", "backend-api-c4"],
		);

		// `npm test` passes → command check
		assert.deepEqual(criteria[0].check, { type: "command", cmd: "npm test" });

		// src/api/users.ts exists → file_exists
		assert.deepEqual(criteria[1].check, {
			type: "file_exists",
			path: "src/api/users.ts",
		});

		// plain text → unverifiable, flagged not dropped
		assert.equal(criteria[2].check.type, "unverifiable");

		// "removed" phrasing → file_absent
		assert.deepEqual(criteria[3].check, {
			type: "file_absent",
			path: "debug.log",
		});
	});

	it("maps tests/build phrasing to tests_pass and build_passes", () => {
		const task = {
			name: "t",
			acceptanceCriteria: ["All tests pass", "The build succeeds"],
		};
		const criteria = criteriaFromTask(task);
		assert.equal(criteria[0].check.type, "tests_pass");
		assert.equal(criteria[1].check.type, "build_passes");
	});

	it("treats a backticked bare path as file_exists, not a command", () => {
		const task = {
			name: "t",
			acceptanceCriteria: ["`src/index.ts` exports verify"],
		};
		const criteria = criteriaFromTask(task);
		assert.deepEqual(criteria[0].check, {
			type: "file_exists",
			path: "src/index.ts",
		});
	});

	it("throws UserError when the task has no acceptance criteria", () => {
		const workflow = parseWorkflowFile(workflowPath);
		assert.throws(
			() => criteriaFromTask(workflow.tasks[1]),
			(err: unknown) =>
				err instanceof UserError &&
				err.message.includes("no acceptance criteria"),
		);
	});
});

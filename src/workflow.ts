import { existsSync, readFileSync } from "node:fs";
import type { Task, Workflow } from "@ruah-dev/schema";
import { UserError } from "./errors.js";
import type { Check, Criterion } from "./types.js";

/**
 * Parser for ruah-orch workflow markdown files, returning the canonical
 * `Workflow` / `Task` shapes from @ruah-dev/schema.
 *
 * Recognized format (same as ruah-orch):
 *
 * ```md
 * # Workflow: my-feature
 *
 * ## Config
 * - base: main
 * - parallel: true
 *
 * ## Tasks
 *
 * ### backend-api
 * - files: src/api/**
 * - depends: []
 * - acceptance: |
 *     - `npm test` passes
 *     - src/api/users.ts exists
 * - prompt: |
 *     Implement the API.
 * ```
 *
 * The `acceptance` property (aliases: `acceptance_criteria`,
 * `acceptanceCriteria`) is a ruah-verify extension: each line of the block
 * (leading `- ` stripped) becomes one acceptance criterion on the task.
 */

const KNOWN_PROPS = new Set([
	"files",
	"executor",
	"depends",
	"prompt",
	"acceptance",
	"acceptance_criteria",
	"acceptancecriteria",
	"on_conflict",
	"onconflict",
	"lock_mode",
	"lockmode",
]);

interface MutableTask {
	name: string;
	files: string[];
	executor: string | null;
	depends: string[];
	prompt: string;
	acceptanceCriteria: string[];
}

function toSchemaTask(task: MutableTask): Task {
	return {
		name: task.name,
		files: task.files,
		executor: task.executor,
		depends: task.depends,
		prompt: task.prompt.trim() || null,
		acceptanceCriteria: task.acceptanceCriteria,
	};
}

/** Parse a ruah-orch workflow markdown file into a schema-typed Workflow. */
export function parseWorkflowFile(filePath: string): Workflow {
	if (!existsSync(filePath)) {
		throw new UserError(`workflow file not found: ${filePath}`);
	}
	const content = readFileSync(filePath, "utf-8");
	const lines = content.split("\n");

	let name = "unnamed";
	let base = "main";
	let parallel = false;
	const tasks: Task[] = [];

	let section: "config" | "tasks" | null = null;
	let currentTask: MutableTask | null = null;
	let block: "prompt" | "acceptance" | null = null;
	let blockIndent = 0;

	const finishTask = (): void => {
		if (currentTask) {
			tasks.push(toSchemaTask(currentTask));
			currentTask = null;
		}
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const trimmed = line.trim();

		const h1 = trimmed.match(/^#\s+Workflow:\s*(.+)$/);
		if (h1) {
			name = h1[1].trim();
			continue;
		}

		if (/^##\s+Config/i.test(trimmed)) {
			finishTask();
			section = "config";
			block = null;
			continue;
		}
		if (/^##\s+Tasks/i.test(trimmed)) {
			finishTask();
			section = "tasks";
			block = null;
			continue;
		}

		if (section === "config") {
			const configMatch = trimmed.match(/^-\s+(\w+):\s*(.+)$/);
			if (configMatch) {
				const key = configMatch[1].toLowerCase();
				const val = configMatch[2].trim();
				if (key === "base") {
					base = val;
				}
				if (key === "parallel") {
					parallel = val === "true";
				}
			}
			continue;
		}

		if (section !== "tasks") {
			continue;
		}

		const h3 = trimmed.match(/^###\s+(.+)$/);
		if (h3) {
			finishTask();
			currentTask = {
				name: h3[1].trim(),
				files: [],
				executor: null,
				depends: [],
				prompt: "",
				acceptanceCriteria: [],
			};
			block = null;
			continue;
		}

		if (!currentTask) {
			continue;
		}

		if (block) {
			const propMatch = trimmed.match(/^-\s+(\w+):/);
			const isKnownProp =
				propMatch !== null && KNOWN_PROPS.has(propMatch[1].toLowerCase());
			if (isKnownProp || /^#{2,3}\s+/.test(trimmed)) {
				block = null;
				i--;
				continue;
			}
			if (block === "prompt") {
				const lineContent =
					line.length > blockIndent ? line.slice(blockIndent) : trimmed;
				currentTask.prompt += (currentTask.prompt ? "\n" : "") + lineContent;
			} else if (trimmed) {
				currentTask.acceptanceCriteria.push(trimmed.replace(/^-\s+/, ""));
			}
			continue;
		}

		const propMatch = trimmed.match(/^-\s+(\w+):\s*(.*)$/);
		if (!propMatch) {
			continue;
		}
		const key = propMatch[1].toLowerCase();
		const val = propMatch[2].trim();

		if (key === "files") {
			currentTask.files = val
				.split(",")
				.map((f) => f.trim())
				.filter(Boolean);
		} else if (key === "executor") {
			currentTask.executor = val || null;
		} else if (key === "depends") {
			const depStr = val.replace(/^\[|\]$/g, "");
			currentTask.depends = depStr
				? depStr
						.split(",")
						.map((d) => d.trim())
						.filter(Boolean)
				: [];
		} else if (key === "prompt") {
			if (val === "|" || val === "") {
				block = "prompt";
				blockIndent = 0;
				for (let j = i + 1; j < lines.length; j++) {
					if (lines[j].trim()) {
						blockIndent = lines[j].search(/\S/);
						break;
					}
				}
			} else {
				currentTask.prompt = val;
			}
		} else if (
			key === "acceptance" ||
			key === "acceptance_criteria" ||
			key === "acceptancecriteria"
		) {
			if (val === "|" || val === "") {
				block = "acceptance";
			} else {
				currentTask.acceptanceCriteria.push(val);
			}
		}
	}

	finishTask();

	return {
		name,
		config: { base, parallel },
		tasks,
	};
}

/** Find a task by name (or id) in a workflow. Throws UserError when missing. */
export function findTask(workflow: Workflow, taskId: string): Task {
	const task = workflow.tasks.find((t) => t.name === taskId || t.id === taskId);
	if (!task) {
		const available = workflow.tasks.map((t) => t.name).join(", ") || "(none)";
		throw new UserError(
			`task "${taskId}" not found in workflow "${workflow.name}". Available tasks: ${available}`,
		);
	}
	return task;
}

const PATH_TOKEN =
	/(?:^|[\s"'(])((?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@*?.{}-]+)+|[\w-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|ya?ml|toml|txt|css|html|py|rs|go|java|sh|sql|lock|log|env|xml|csv|svg|ini|cfg|conf))(?=[\s"'),.:;]|$)/;

const ABSENT_WORDS =
	/\b(absent|not exist|no longer exist\w*|deleted|removed|is gone|must not exist)\b/i;

function looksLikePath(text: string): boolean {
	return PATH_TOKEN.test(` ${text}`);
}

function extractPath(text: string): string | null {
	const match = PATH_TOKEN.exec(` ${text}`);
	if (!match) {
		return null;
	}
	// Strip sentence punctuation that the greedy segment may have swallowed.
	return match[1].replace(/[.,:;]+$/, "");
}

function checkFromCriterionText(text: string): Check {
	// 1. Backticked content: a command, unless it is clearly a single path.
	const backtick = /`([^`]+)`/.exec(text);
	if (backtick) {
		const inner = backtick[1].trim();
		if (!inner.includes(" ") && looksLikePath(inner)) {
			return ABSENT_WORDS.test(text)
				? { type: "file_absent", path: inner }
				: { type: "file_exists", path: inner };
		}
		return { type: "command", cmd: inner };
	}

	// 2. Well-known phrasings.
	if (/\btests?( suite)?\s+(pass|passes|are green|is green)\b/i.test(text)) {
		return { type: "tests_pass" };
	}
	if (/\bbuild\s+(passes|pass|succeeds|is green)\b/i.test(text)) {
		return { type: "build_passes" };
	}

	// 3. A path mentioned in plain text.
	const path = extractPath(text);
	if (path) {
		return ABSENT_WORDS.test(text)
			? { type: "file_absent", path }
			: { type: "file_exists", path };
	}

	// 4. Nothing machine-checkable.
	return {
		type: "unverifiable",
		reason: "plain-text criterion — no command or file path detected",
	};
}

/**
 * Map a workflow task's acceptanceCriteria (plain text) to verifiable
 * criteria using heuristics:
 *
 * - `` `cmd ...` `` (backticked, contains a space) → command check
 * - `` `path/to/file` `` (backticked single path)  → file_exists / file_absent
 * - "tests pass" / "build passes" phrasing         → tests_pass / build_passes
 * - a path-looking token in the text               → file_exists / file_absent
 * - anything else                                  → unverifiable (flagged, never dropped)
 */
export function criteriaFromTask(task: Task): Criterion[] {
	const texts = task.acceptanceCriteria ?? [];
	if (texts.length === 0) {
		throw new UserError(
			`task "${task.name}" has no acceptance criteria.\nAdd an "- acceptance: |" block to the task in your workflow file.`,
		);
	}
	return texts.map((text, index) => ({
		id: `${task.name}-c${index + 1}`,
		description: text,
		check: checkFromCriterionText(text),
	}));
}

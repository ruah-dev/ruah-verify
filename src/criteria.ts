import { existsSync, readFileSync } from "node:fs";
import { UserError } from "./errors.js";
import {
	CHECK_TYPES,
	type Check,
	type CheckType,
	type Criterion,
} from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function validateCheck(
	value: unknown,
	label: string,
	errors: string[],
): Check | null {
	if (!isRecord(value)) {
		errors.push(`${label}: "check" must be an object`);
		return null;
	}
	const type = value.type;
	if (
		typeof type !== "string" ||
		!(CHECK_TYPES as readonly string[]).includes(type)
	) {
		errors.push(
			`${label}: unknown check type ${JSON.stringify(type)} (expected one of: ${CHECK_TYPES.join(", ")})`,
		);
		return null;
	}

	const checkType = type as CheckType;
	switch (checkType) {
		case "command":
			if (typeof value.cmd !== "string" || value.cmd.trim() === "") {
				errors.push(
					`${label}: command check requires a non-empty "cmd" string`,
				);
				return null;
			}
			break;
		case "file_exists":
		case "file_absent":
			if (typeof value.path !== "string" || value.path.trim() === "") {
				errors.push(
					`${label}: ${checkType} check requires a non-empty "path" string`,
				);
				return null;
			}
			break;
		case "file_matches":
			if (typeof value.path !== "string" || value.path.trim() === "") {
				errors.push(`${label}: file_matches requires a non-empty "path"`);
				return null;
			}
			if (typeof value.pattern !== "string" || value.pattern === "") {
				errors.push(`${label}: file_matches requires a non-empty "pattern"`);
				return null;
			}
			break;
		case "json_valid":
			if (typeof value.file !== "string" || value.file.trim() === "") {
				errors.push(`${label}: json_valid requires a non-empty "file"`);
				return null;
			}
			break;
		case "no_diff":
			if (typeof value.cmd !== "string" || value.cmd.trim() === "") {
				errors.push(`${label}: no_diff requires a non-empty "cmd"`);
				return null;
			}
			break;
		case "json_path":
			if (typeof value.file !== "string" || value.file.trim() === "") {
				errors.push(
					`${label}: json_path check requires a non-empty "file" string`,
				);
				return null;
			}
			if (typeof value.path !== "string" || value.path.trim() === "") {
				errors.push(
					`${label}: json_path check requires a non-empty "path" string`,
				);
				return null;
			}
			break;
		case "git_diff_nonempty":
			if (value.paths !== undefined && !isStringArray(value.paths)) {
				errors.push(
					`${label}: git_diff_nonempty "paths" must be an array of strings`,
				);
				return null;
			}
			break;
		case "tests_pass":
		case "build_passes":
		case "unverifiable":
			break;
	}

	return value as unknown as Check;
}

/**
 * Validate a parsed criteria document.
 *
 * Accepts either a bare array of criteria or `{ "criteria": [...] }`.
 * Throws UserError listing every problem found.
 */
export function parseCriteria(raw: unknown, sourceLabel: string): Criterion[] {
	let items: unknown[];
	if (Array.isArray(raw)) {
		items = raw;
	} else if (isRecord(raw) && Array.isArray(raw.criteria)) {
		items = raw.criteria;
	} else {
		throw new UserError(
			`${sourceLabel}: expected a JSON array of criteria (or { "criteria": [...] })`,
		);
	}

	if (items.length === 0) {
		throw new UserError(
			`${sourceLabel}: criteria list is empty — nothing to verify`,
		);
	}

	const errors: string[] = [];
	const seen = new Set<string>();
	const criteria: Criterion[] = [];

	for (const [index, item] of items.entries()) {
		const label = `${sourceLabel}[${index}]`;
		if (!isRecord(item)) {
			errors.push(`${label}: each criterion must be an object`);
			continue;
		}
		const id = item.id;
		if (typeof id !== "string" || id.trim() === "") {
			errors.push(`${label}: missing non-empty string "id"`);
			continue;
		}
		if (seen.has(id)) {
			errors.push(`${label}: duplicate criterion id "${id}"`);
			continue;
		}
		seen.add(id);

		const description =
			typeof item.description === "string" ? item.description : "";
		const check = validateCheck(item.check, `${label} (${id})`, errors);
		if (!check) {
			continue;
		}
		const cwd = typeof item.cwd === "string" ? item.cwd : undefined;
		criteria.push({ id, description, check, ...(cwd ? { cwd } : {}) });
	}

	if (errors.length > 0) {
		throw new UserError(`invalid criteria:\n  - ${errors.join("\n  - ")}`);
	}
	return criteria;
}

/** Load and validate a criteria file (JSON). Throws UserError on any problem. */
export function loadCriteriaFile(filePath: string): Criterion[] {
	if (!existsSync(filePath)) {
		throw new UserError(
			`criteria file not found: ${filePath}\nRun \`ruah-verify init\` to create a starter .ruah/verify.json`,
		);
	}
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(filePath, "utf-8"));
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new UserError(
			`criteria file is not valid JSON: ${filePath}\n${message}`,
		);
	}
	return parseCriteria(raw, filePath);
}

/** Starter criteria written by `ruah-verify init`. */
export function starterCriteria(): Criterion[] {
	return [
		{
			id: "build",
			description: "Project build passes",
			check: { type: "build_passes" },
		},
		{
			id: "tests",
			description: "Test suite passes",
			check: { type: "tests_pass" },
		},
		{
			id: "readme-exists",
			description: "README.md exists and is non-trivial",
			check: { type: "file_exists", path: "README.md", contentMatches: "\\S" },
		},
		{
			id: "no-debug-log",
			description: "No stray debug.log left behind",
			check: { type: "file_absent", path: "debug.log" },
		},
	];
}

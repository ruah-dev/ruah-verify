import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { starterCriteria } from "./criteria.js";
import { UserError } from "./errors.js";
import type { Criterion } from "./types.js";

/** Result of writing the starter criteria file. */
export interface InitResult {
	/** Path of the created file, relative to cwd. */
	created: string;
	/** Number of starter criteria written. */
	criteria: number;
	/** Stacks detected (node / rust / python / go). */
	detected: string[];
}

function readJson(path: string): Record<string, unknown> | null {
	try {
		const value = JSON.parse(readFileSync(path, "utf-8")) as unknown;
		if (typeof value === "object" && value !== null && !Array.isArray(value)) {
			return value as Record<string, unknown>;
		}
	} catch {
		return null;
	}
	return null;
}

/** Detect stack scripts and emit matching command criteria. */
export function detectStackCriteria(cwd: string): {
	criteria: Criterion[];
	detected: string[];
} {
	const criteria: Criterion[] = [];
	const detected: string[] = [];
	const seen = new Set<string>();

	const add = (item: Criterion): void => {
		if (seen.has(item.id)) return;
		seen.add(item.id);
		criteria.push(item);
	};

	const pkgPath = join(cwd, "package.json");
	if (existsSync(pkgPath)) {
		detected.push("node");
		const pkg = readJson(pkgPath);
		const scripts =
			pkg && typeof pkg.scripts === "object" && pkg.scripts !== null
				? (pkg.scripts as Record<string, unknown>)
				: {};
		if (typeof scripts.build === "string") {
			add({
				id: "build",
				description: "Project build passes",
				check: { type: "build_passes", cmd: "npm run build" },
			});
		}
		if (typeof scripts.test === "string") {
			add({
				id: "tests",
				description: "Test suite passes",
				check: { type: "tests_pass", cmd: "npm test" },
			});
		}
		if (typeof scripts.lint === "string") {
			add({
				id: "lint",
				description: "Linter passes",
				check: { type: "command", cmd: "npm run lint" },
			});
		}
		if (typeof scripts.typecheck === "string") {
			add({
				id: "typecheck",
				description: "Typecheck passes",
				check: { type: "command", cmd: "npm run typecheck" },
			});
		}
	}

	if (existsSync(join(cwd, "Cargo.toml"))) {
		detected.push("rust");
		add({
			id: "cargo-test",
			description: "cargo test passes",
			check: { type: "command", cmd: "cargo test" },
		});
	}

	if (
		existsSync(join(cwd, "pyproject.toml")) ||
		existsSync(join(cwd, "setup.py"))
	) {
		detected.push("python");
		add({
			id: "pytest",
			description: "Python tests pass",
			check: { type: "command", cmd: "python -m pytest" },
		});
	}

	if (existsSync(join(cwd, "go.mod"))) {
		detected.push("go");
		add({
			id: "go-test",
			description: "go test passes",
			check: { type: "command", cmd: "go test ./..." },
		});
	}

	add({
		id: "readme-exists",
		description: "README.md exists and is non-trivial",
		check: { type: "file_exists", path: "README.md", contentMatches: "\\S" },
	});

	add({
		id: "human-review",
		description: "Example unverifiable criterion — replace or delete",
		check: {
			type: "unverifiable",
			reason: "UX / design review is not machine-checkable",
		},
	});

	if (
		criteria.filter(
			(c) => c.check.type !== "unverifiable" && c.id !== "readme-exists",
		).length === 0
	) {
		return { criteria: starterCriteria(), detected };
	}

	return { criteria, detected };
}

/**
 * Write a starter `.ruah/verify.json` into `cwd`.
 * Refuses to overwrite an existing file unless `force` is set.
 */
export function initCriteriaFile(cwd: string, force = false): InitResult {
	const dir = join(cwd, ".ruah");
	const file = join(dir, "verify.json");

	if (existsSync(file) && !force) {
		throw new UserError(
			`.ruah/verify.json already exists in ${cwd}\nUse --force to overwrite it.`,
		);
	}

	const { criteria, detected } = detectStackCriteria(cwd);
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		file,
		`${JSON.stringify({ schemaVersion: "1", criteria }, null, "\t")}\n`,
	);

	return {
		created: join(".ruah", "verify.json"),
		criteria: criteria.length,
		detected,
	};
}

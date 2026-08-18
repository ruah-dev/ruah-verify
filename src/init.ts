import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { starterCriteria } from "./criteria.js";
import { UserError } from "./errors.js";

/** Result of writing the starter criteria file. */
export interface InitResult {
	/** Path of the created file, relative to cwd. */
	created: string;
	/** Number of starter criteria written. */
	criteria: number;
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

	const criteria = starterCriteria();
	mkdirSync(dir, { recursive: true });
	writeFileSync(file, `${JSON.stringify(criteria, null, "\t")}\n`);

	return { created: join(".ruah", "verify.json"), criteria: criteria.length };
}

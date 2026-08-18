/**
 * Path discipline: a criterion cwd must stay inside the verification root.
 */

import { isAbsolute, relative, resolve } from "node:path";
import { UserError } from "./errors.js";

export function resolveInsideRoot(root: string, candidate: string): string {
	const base = resolve(root);
	const target = resolve(base, candidate);
	const rel = relative(base, target);
	if (rel.startsWith("..") || isAbsolute(rel)) {
		throw new UserError(
			`criterion cwd escapes the verification root: ${candidate}`,
		);
	}
	return target;
}

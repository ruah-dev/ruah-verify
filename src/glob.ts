import { type Dirent, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git"]);

function escapeRegexChar(c: string): string {
	return /[.+^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
}

/**
 * Convert a file glob to a RegExp.
 *
 * Supported syntax:
 * - `*`  — any run of characters within one path segment
 * - `?`  — exactly one character within a segment
 * - `**` — any number of path segments (including zero when followed by `/`)
 */
export function globToRegExp(pattern: string): RegExp {
	let pat = pattern.replace(/\\/g, "/");
	if (pat.startsWith("./")) {
		pat = pat.slice(2);
	}

	let source = "";
	let i = 0;
	while (i < pat.length) {
		const c = pat[i];
		if (c === "*") {
			if (pat[i + 1] === "*") {
				if (pat[i + 2] === "/") {
					source += "(?:[^/]+/)*";
					i += 3;
				} else {
					source += ".*";
					i += 2;
				}
			} else {
				source += "[^/]*";
				i += 1;
			}
		} else if (c === "?") {
			source += "[^/]";
			i += 1;
		} else {
			source += escapeRegexChar(c);
			i += 1;
		}
	}
	return new RegExp(`^${source}$`);
}

/** Does `path` (slash-separated, relative) match the glob `pattern`? */
export function matchGlob(pattern: string, path: string): boolean {
	const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
	return globToRegExp(pattern).test(normalized);
}

/** Recursively list relative file paths under root, skipping node_modules/.git. */
export function listFiles(root: string): string[] {
	const out: string[] = [];

	function walk(dir: string, rel: string): void {
		let entries: Dirent[];
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (SKIP_DIRS.has(entry.name)) {
				continue;
			}
			const relPath = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) {
				walk(join(dir, entry.name), relPath);
			} else if (entry.isFile()) {
				out.push(relPath);
			}
		}
	}

	walk(root, "");
	return out.sort();
}

/**
 * Find files under `root` matching `pattern`.
 *
 * Literal paths (no glob characters) are checked directly — this also covers
 * paths inside skipped directories like node_modules.
 */
export function findMatches(root: string, pattern: string): string[] {
	if (!/[*?]/.test(pattern)) {
		const literal = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
		const full = join(root, literal);
		try {
			if (existsSync(full) && statSync(full).isFile()) {
				return [literal];
			}
		} catch {
			return [];
		}
		return [];
	}
	const regex = globToRegExp(pattern);
	return listFiles(root).filter((file) => regex.test(file));
}

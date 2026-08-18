import { SCHEMA_VERSION } from "@ruah-dev/schema";
import { runCheck } from "./checks.js";
import type {
	Criterion,
	Verdict,
	VerifyOptions,
	VerifyReport,
} from "./types.js";
import { VERSION } from "./version.js";

/**
 * Verify a set of acceptance criteria against the current state of a
 * directory and return a structured report with per-criterion evidence.
 *
 * - `pass`          — the check ran and the expectation held
 * - `fail`          — the check ran and the expectation did not hold
 * - `unverifiable`  — no machine check exists; flagged, never silently dropped
 *
 * Overall `summary.pass` is true when zero criteria failed; in strict mode
 * unverifiable criteria also block the pass.
 */
export async function verify(
	criteria: Criterion[],
	options: VerifyOptions = {},
): Promise<VerifyReport> {
	const cwd = options.cwd ?? process.cwd();
	const strict = options.strict ?? false;

	const verdicts: Verdict[] = criteria.map((criterion) => {
		const result = runCheck(criterion.check, {
			cwd,
			timeoutMs: options.timeoutMs,
		});
		return {
			id: criterion.id,
			description: criterion.description,
			status: result.status,
			evidence: result.evidence,
		};
	});

	const passed = verdicts.filter((v) => v.status === "pass").length;
	const failed = verdicts.filter((v) => v.status === "fail").length;
	const unverifiable = verdicts.filter(
		(v) => v.status === "unverifiable",
	).length;
	const pass = failed === 0 && (!strict || unverifiable === 0);

	return {
		tool: "@ruah-dev/verify",
		toolVersion: VERSION,
		schemaVersion: SCHEMA_VERSION,
		source: options.source ?? "criteria",
		verifiedAt: new Date().toISOString(),
		strict,
		verdicts,
		summary: {
			pass,
			total: verdicts.length,
			passed,
			failed,
			unverifiable,
		},
	};
}

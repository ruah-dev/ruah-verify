import { SCHEMA_VERSION } from "@ruah-dev/schema";
import { runCheck } from "./checks.js";
import { resolveInsideRoot } from "./paths.js";
import type {
	Criterion,
	Verdict,
	VerifyOptions,
	VerifyReport,
} from "./types.js";
import { VERSION } from "./version.js";

function overallVerdict(
	failed: number,
	timeouts: number,
	unverifiable: number,
	strict: boolean,
): "pass" | "fail" | "pass-with-unverifiable" {
	if (failed > 0 || timeouts > 0 || (strict && unverifiable > 0)) return "fail";
	if (unverifiable > 0) return "pass-with-unverifiable";
	return "pass";
}

function evaluateOne(
	criterion: Criterion,
	root: string,
	timeoutMs: number | undefined,
): Verdict {
	const started = Date.now();
	const cwd = criterion.cwd ? resolveInsideRoot(root, criterion.cwd) : root;
	const result = runCheck(criterion.check, { cwd, timeoutMs });
	return {
		id: criterion.id,
		description: criterion.description,
		status: result.status,
		evidence: result.evidence,
		durationMs: Date.now() - started,
	};
}

/**
 * Verify a set of acceptance criteria against the current state of a
 * directory and return a structured report with per-criterion evidence.
 *
 * Overall `summary.pass` is true when zero criteria failed or timed out;
 * in strict mode unverifiable criteria also block the pass.
 * Report order is always declaration order, even when run in parallel.
 */
export async function verify(
	criteria: Criterion[],
	options: VerifyOptions = {},
): Promise<VerifyReport> {
	const cwd = options.cwd ?? process.cwd();
	const strict = options.strict ?? false;
	const parallel = options.parallel ?? true;
	const now = options.now ?? Date.now;

	let verdicts: Verdict[];
	if (parallel) {
		const slots = await Promise.all(
			criteria.map(async (criterion, index) => ({
				index,
				verdict: evaluateOne(criterion, cwd, options.timeoutMs),
			})),
		);
		slots.sort((a, b) => a.index - b.index);
		verdicts = slots.map((slot) => slot.verdict);
	} else {
		verdicts = criteria.map((criterion) =>
			evaluateOne(criterion, cwd, options.timeoutMs),
		);
	}

	const passed = verdicts.filter((v) => v.status === "pass").length;
	const failed = verdicts.filter((v) => v.status === "fail").length;
	const unverifiable = verdicts.filter(
		(v) => v.status === "unverifiable",
	).length;
	const timeouts = verdicts.filter((v) => v.status === "timeout").length;
	const verdict = overallVerdict(failed, timeouts, unverifiable, strict);
	const pass = verdict !== "fail";

	return {
		tool: "@ruah-dev/verify",
		toolVersion: VERSION,
		schemaVersion: SCHEMA_VERSION,
		source: options.source ?? "criteria",
		verifiedAt: new Date(now()).toISOString(),
		strict,
		verdict,
		verdicts,
		summary: {
			pass,
			total: verdicts.length,
			passed,
			failed,
			unverifiable,
			timeout: timeouts,
		},
	};
}

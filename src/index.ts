/**
 * @ruah-dev/verify — Did the agent actually finish?
 *
 * Evidence per criterion, first-class unverifiable, stable JSON verdict.
 * "The agent says it's done — prove it."
 *
 * Public API:
 * - verify(criteria, options)       — run checks, return a structured report
 * - runCheck(check, ctx)            — evaluate one check
 * - loadCriteriaFile / parseCriteria — load and validate .ruah/verify.json
 * - parseWorkflowFile / findTask / criteriaFromTask — verify a workflow task
 * - initCriteriaFile                — write a starter .ruah/verify.json
 * - matchGlob / findMatches         — the zero-dep glob engine used by checks
 *
 * Canonical types (Workflow, Task, ...) come from @ruah-dev/schema and are
 * re-used, never redefined.
 */

export {
	type CheckContext,
	type CheckResult,
	DEFAULT_TIMEOUT_MS,
	resolveJsonPath,
	runCheck,
} from "./checks.js";
export {
	loadCriteriaFile,
	parseCriteria,
	starterCriteria,
} from "./criteria.js";
export { UserError } from "./errors.js";
export { findMatches, globToRegExp, listFiles, matchGlob } from "./glob.js";
export {
	detectStackCriteria,
	type InitResult,
	initCriteriaFile,
} from "./init.js";
export { resolveInsideRoot } from "./paths.js";
export { renderMarkdown } from "./report.js";
export { verify } from "./runner.js";
export type {
	BuildPassesCheck,
	Check,
	CheckType,
	CommandCheck,
	Criterion,
	Evidence,
	FileAbsentCheck,
	FileExistsCheck,
	FileMatchesCheck,
	GitDiffNonemptyCheck,
	JsonPathCheck,
	JsonValidCheck,
	NoDiffCheck,
	TestsPassCheck,
	UnverifiableCheck,
	Verdict,
	VerdictStatus,
	VerifyOptions,
	VerifyReport,
	VerifySummary,
} from "./types.js";
export { CHECK_TYPES } from "./types.js";
export { VERSION } from "./version.js";
export { criteriaFromTask, findTask, parseWorkflowFile } from "./workflow.js";

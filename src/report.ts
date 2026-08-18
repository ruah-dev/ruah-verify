/**
 * Human-readable renderers for a saved VerifyReport.
 */

import type { VerifyReport } from "./types.js";

function badge(verdict: string): string {
	if (verdict === "pass") return "PASS";
	if (verdict === "pass-with-unverifiable") return "PASS (unverifiable)";
	return "FAIL";
}

/** PR-comment-ready markdown. Golden-file tested. */
export function renderMarkdown(report: VerifyReport): string {
	const overall = report.verdict ?? (report.summary.pass ? "pass" : "fail");
	const lines: string[] = [
		`# ruah-verify: ${badge(overall)}`,
		"",
		`Source: \`${report.source}\` · ${report.verifiedAt}`,
		"",
		"| id | status | description | evidence |",
		"|---|---|---|---|",
	];
	for (const item of report.verdicts) {
		const evidence = item.evidence.detail.replace(/\|/g, "\\|");
		const desc = (item.description || "").replace(/\|/g, "\\|");
		lines.push(`| \`${item.id}\` | ${item.status} | ${desc} | ${evidence} |`);
	}
	const s = report.summary;
	lines.push("");
	lines.push(
		`${s.total} criteria · ${s.passed} passed · ${s.failed} failed · ${s.unverifiable} unverifiable` +
			(s.timeout ? ` · ${s.timeout} timeout` : ""),
	);
	const failed = report.verdicts.filter(
		(v) => v.status === "fail" || v.status === "timeout",
	);
	if (failed.length > 0) {
		lines.push("");
		lines.push("<details><summary>Evidence</summary>");
		lines.push("");
		for (const item of failed) {
			lines.push(`### ${item.id}`);
			lines.push("");
			lines.push("```");
			lines.push(item.evidence.excerpt ?? item.evidence.detail);
			lines.push("```");
			lines.push("");
		}
		lines.push("</details>");
	}
	lines.push("");
	return lines.join("\n");
}

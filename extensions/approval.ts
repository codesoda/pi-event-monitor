// Command pre-approval configuration parsing and matching.
//
// This module is intentionally dependency-free (no pi runtime imports) so it
// can be unit-tested directly and reused without loading the full extension.

export const APPROVAL_CONFIG_FILENAME = "pi-event-monitor.json";
export const MAX_APPROVAL_PATTERNS = 200;
export const MAX_APPROVAL_PATTERN_CHARS = 2_000;

export type ApprovalPattern = { source: string; regex: RegExp; origin: string };
export type ApprovalConfig = {
	patterns: ApprovalPattern[];
	allowHeadless: boolean;
	sources: string[];
	warnings: string[];
};
export type ParsedApprovalFile = { patterns: ApprovalPattern[]; allowHeadless?: boolean; warnings: string[] };

// Parse a single approval config file body. Never throws: malformed input is
// downgraded to warnings so a bad config can never crash a monitor start.
export function parseApprovalFile(raw: string, origin: string): ParsedApprovalFile {
	const warnings: string[] = [];
	const patterns: ApprovalPattern[] = [];
	let allowHeadless: boolean | undefined;

	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch (error) {
		warnings.push(`${origin}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
		return { patterns, allowHeadless, warnings };
	}
	if (typeof data !== "object" || data === null || Array.isArray(data)) {
		warnings.push(`${origin}: expected a JSON object`);
		return { patterns, allowHeadless, warnings };
	}

	const record = data as Record<string, unknown>;
	if ("allowHeadless" in record) {
		if (typeof record.allowHeadless === "boolean") allowHeadless = record.allowHeadless;
		else warnings.push(`${origin}: "allowHeadless" must be a boolean`);
	}

	const list = record.autoApprove;
	if (list !== undefined) {
		if (!Array.isArray(list)) {
			warnings.push(`${origin}: "autoApprove" must be an array of regex strings`);
		} else {
			for (const entry of list) {
				if (patterns.length >= MAX_APPROVAL_PATTERNS) {
					warnings.push(`${origin}: too many patterns; ignoring entries beyond ${MAX_APPROVAL_PATTERNS}`);
					break;
				}
				if (typeof entry !== "string") {
					warnings.push(`${origin}: ignoring non-string pattern ${JSON.stringify(entry)}`);
					continue;
				}
				// An empty regex matches every string, which would silently
				// auto-approve every command. Reject rather than compile it.
				if (entry.trim() === "") {
					warnings.push(`${origin}: ignoring empty or whitespace-only pattern`);
					continue;
				}
				if (entry.length > MAX_APPROVAL_PATTERN_CHARS) {
					warnings.push(`${origin}: ignoring pattern longer than ${MAX_APPROVAL_PATTERN_CHARS} chars`);
					continue;
				}
				try {
					patterns.push({ source: entry, regex: new RegExp(entry), origin });
				} catch (error) {
					warnings.push(
						`${origin}: invalid regex ${JSON.stringify(entry)} (${error instanceof Error ? error.message : String(error)})`,
					);
				}
			}
		}
	}

	return { patterns, allowHeadless, warnings };
}

// Test a command against compiled approval patterns. Returns the first match.
export function matchApprovalPattern(patterns: ApprovalPattern[], command: string): ApprovalPattern | undefined {
	return patterns.find((pattern) => {
		pattern.regex.lastIndex = 0;
		return pattern.regex.test(command);
	});
}

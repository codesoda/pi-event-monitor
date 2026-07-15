#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const extensionPath = resolve(root, "extensions/index.ts");
const packagePath = resolve(root, "package.json");

function run(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    console.error(`✗ ${name}`);
    console.error(error?.stdout?.toString?.() || "");
    console.error(error?.stderr?.toString?.() || error?.message || error);
    process.exitCode = 1;
  }
}

run("extension parses", () => {
  execFileSync(process.execPath, ["--check", extensionPath], { cwd: root, stdio: "pipe" });
});

run("package manifest is a pi package", () => {
  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  if (pkg.name !== "pi-event-monitor") throw new Error(`unexpected package name: ${pkg.name}`);
  if (!pkg.keywords?.includes("pi-package")) throw new Error("missing pi-package keyword");
  if (!Array.isArray(pkg.pi?.extensions) || pkg.pi.extensions.length === 0) throw new Error("missing pi.extensions");
});

run("extension avoids optional runtime UI/AI imports", () => {
  const source = readFileSync(extensionPath, "utf8");
  for (const forbidden of ["@earendil-works/pi-ai", "@earendil-works/pi-tui", "@mariozechner/pi-ai", "@mariozechner/pi-tui"]) {
    if (source.includes(forbidden)) throw new Error(`forbidden runtime import: ${forbidden}`);
  }
});

run("security and monitor panel affordances are present", () => {
  const source = readFileSync(extensionPath, "utf8");
  for (const required of ["Start background shell monitor?", "monitor-panel", "showMonitorPanel", "suppressWakeups"]) {
    if (!source.includes(required)) throw new Error(`missing expected affordance: ${required}`);
  }
});

run("command pre-approval affordances are present", () => {
  const source = readFileSync(extensionPath, "utf8");
  for (const required of ["parseApprovalFile", "matchApprovalPattern", "loadApprovalConfig", "isProjectTrusted", "monitor-approvals"]) {
    if (!source.includes(required)) throw new Error(`missing expected affordance: ${required}`);
  }
});

run("npm package dry-run succeeds", () => {
  execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: root, stdio: "pipe" });
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const { parseApprovalFile, matchApprovalPattern } = await import(resolve(root, "extensions/approval.ts"));

run("approval: parses valid config", () => {
  const result = parseApprovalFile(JSON.stringify({ autoApprove: ["^npm test", "^tail -f "], allowHeadless: true }), "test");
  assert(result.warnings.length === 0, `unexpected warnings: ${result.warnings.join(", ")}`);
  assert(result.patterns.length === 2, `expected 2 patterns, got ${result.patterns.length}`);
  assert(result.allowHeadless === true, "allowHeadless should be true");
  assert(result.patterns[0].origin === "test", "origin should be propagated");
});

run("approval: invalid JSON warns without throwing", () => {
  const result = parseApprovalFile("{ not json", "global config");
  assert(result.patterns.length === 0, "no patterns from invalid JSON");
  assert(result.warnings.some((w) => w.includes("invalid JSON")), "should warn about invalid JSON");
});

run("approval: invalid regex is skipped, valid ones survive", () => {
  const result = parseApprovalFile(JSON.stringify({ autoApprove: ["^ok", "(unclosed"] }), "project config");
  assert(result.patterns.length === 1, `expected 1 valid pattern, got ${result.patterns.length}`);
  assert(result.warnings.some((w) => w.includes("invalid regex")), "should warn about invalid regex");
});

run("approval: empty and whitespace-only patterns are rejected", () => {
  const result = parseApprovalFile(JSON.stringify({ autoApprove: ["", "   ", "^ok"] }), "test");
  assert(result.patterns.length === 1, `expected 1 pattern, got ${result.patterns.length}`);
  assert(result.patterns[0].source === "^ok", "only the non-empty pattern survives");
  const emptyWarnings = result.warnings.filter((w) => w.includes("empty or whitespace-only"));
  assert(emptyWarnings.length === 2, `expected 2 empty-pattern warnings, got ${emptyWarnings.length}`);
});

run("approval: non-array autoApprove and bad allowHeadless warn", () => {
  const result = parseApprovalFile(JSON.stringify({ autoApprove: "nope", allowHeadless: "yes" }), "test");
  assert(result.patterns.length === 0, "no patterns");
  assert(result.warnings.some((w) => w.includes("autoApprove")), "should warn about autoApprove type");
  assert(result.warnings.some((w) => w.includes("allowHeadless")), "should warn about allowHeadless type");
});

run("approval: matchApprovalPattern matches and rejects correctly", () => {
  const { patterns } = parseApprovalFile(JSON.stringify({ autoApprove: ["^npm (run )?test\\b", "^tail -f "] }), "test");
  assert(matchApprovalPattern(patterns, "npm test") !== undefined, "npm test should match");
  assert(matchApprovalPattern(patterns, "npm run test -- --watch") !== undefined, "npm run test should match");
  assert(matchApprovalPattern(patterns, "tail -f app.log") !== undefined, "tail -f should match");
  assert(matchApprovalPattern(patterns, "rm -rf /") === undefined, "rm -rf should NOT match");
  assert(matchApprovalPattern([], "anything") === undefined, "empty patterns match nothing");
});

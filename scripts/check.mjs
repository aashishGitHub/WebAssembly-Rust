#!/usr/bin/env node
/**
 * Dependency-free repository checks (Node 22.6+):
 *   1. Every JSON file parses.
 *   2. Every local Markdown link resolves, and code fences are balanced.
 *   3. Constants shared by Rust and TypeScript have identical values (the packed-array
 *      layouts only work if both sides agree).
 *   4. Every demo's Node test suite passes.
 *
 * Usage: node scripts/check.mjs [--skip-tests]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ignored = new Set(["node_modules", "target", "pkg", "dist", ".git"]);
const failures = [];

function walk(directory, files = []) {
  for (const name of readdirSync(directory)) {
    if (ignored.has(name)) continue;
    const path = join(directory, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

const files = walk(root);
const rel = (path) => relative(root, path).replaceAll("\\", "/");

// 1. JSON
const jsonFiles = files.filter((file) => file.endsWith(".json"));
for (const file of jsonFiles) {
  try {
    JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    failures.push(`JSON ${rel(file)}: ${error.message}`);
  }
}

// 2. Markdown links and fences
const markdownFiles = files.filter((file) => file.endsWith(".md"));
let linkCount = 0;
for (const file of markdownFiles) {
  const text = readFileSync(file, "utf8");
  const fences = text.match(/^\s*```/gm)?.length ?? 0;
  if (fences % 2 !== 0) failures.push(`Markdown ${rel(file)}: unbalanced code fences (${fences})`);
  // Ignore links inside fenced code blocks.
  const prose = text.replace(/^\s*```[\s\S]*?^\s*```/gm, "");
  for (const match of prose.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1].split("#")[0];
    if (!target || /^[a-z]+:/i.test(target)) continue;
    linkCount += 1;
    const decoded = decodeURIComponent(target.replace(/^<|>$/g, ""));
    if (!existsSync(resolve(dirname(file), decoded))) failures.push(`Link ${rel(file)} -> ${target}`);
  }
}

// 3. Rust ↔ TypeScript constants
const CONSTANT_PAIRS = [
  ["demos/clinical-ops/rust/src/lib.rs", "demos/clinical-ops/web/src/model.ts", ["ROW_WIDTH", "SITE_COUNT", "WEEK_COUNT", "HEADER_WIDTH", "SITE_WIDTH", ["MAX_PAGE_SIZE", "PAGE_SIZE"]]],
  ["demos/clinical-ops/rust/src/lib.rs", "demos/clinical-ops/web/src/javascriptAnalytics.ts", ["COUNTRY_SLOTS", "STATUS_SLOTS"]],
  ["demos/learning-image/rust/src/lib.rs", "demos/learning-image/web/src/imageAlgorithms.ts", ["MAX_BLUR_RADIUS"]],
  ["demos/frontend-analytics/rust/src/ticks.rs", "demos/frontend-analytics/web/src/kernels/ticks.ts", ["TICK_WIDTH", "BAR_WIDTH", "ORDER_WIDTH", "DEPTH_WIDTH", "SIDE_BID", "SIDE_ASK"]],
  ["demos/frontend-analytics/rust/src/telemetry.rs", "demos/frontend-analytics/web/src/kernels/telemetry.ts", ["PERCENTILE_WIDTH"]],
  ["demos/frontend-analytics/rust/src/csv_pivot.rs", "demos/frontend-analytics/web/src/kernels/csvPivot.ts", ["MAX_REPORTED_ERRORS"]],
  ["demos/frontend-analytics/rust/src/logs.rs", "demos/frontend-analytics/web/src/kernels/logs.ts", ["MIN_TOKEN_LENGTH"]],
  ["demos/frontend-analytics/rust/src/geo.rs", "demos/frontend-analytics/web/src/kernels/geo.ts", ["POINT_WIDTH", "CLUSTER_WIDTH", "MAX_GRID_CELLS"]],
];

function constants(source, pattern) {
  const values = new Map();
  const text = readFileSync(join(root, source), "utf8");
  for (const [, name, expression] of text.matchAll(pattern)) values.set(name, expression.trim());
  // Resolve simple expressions such as `COUNTRY_COUNT as usize + 1` against earlier constants.
  const evaluate = (name, depth = 0) => {
    const raw = values.get(name);
    if (raw === undefined || depth > 8) return undefined;
    const expression = raw
      .replace(/_(?=\d)/g, "")
      .replace(/\bas\s+(usize|u32|i32|u64|i64|f64)\b/g, "")
      .replace(/(\d+)\.0\b/g, "$1")
      .replace(/\b([A-Z][A-Z0-9_]*)\b/g, (token) => String(evaluate(token, depth + 1)));
    return /^[\d\s+\-*/()]+$/.test(expression) ? Function(`"use strict"; return (${expression});`)() : undefined;
  };
  return evaluate;
}

let constantCount = 0;
for (const [rustFile, tsFile, names] of CONSTANT_PAIRS) {
  const rust = constants(rustFile, /const\s+([A-Z][A-Z0-9_]*)\s*:\s*[^=]+=\s*([^;]+);/g);
  const ts = constants(tsFile, /export\s+const\s+([A-Z][A-Z0-9_]*)\s*=\s*([^;]+);/g);
  for (const entry of names) {
    const [rustName, tsName] = Array.isArray(entry) ? entry : [entry, entry];
    const left = rust(rustName);
    const right = ts(tsName);
    constantCount += 1;
    if (left === undefined || right === undefined || left !== right) {
      failures.push(`Constant ${rustName} (${rustFile}) = ${left} vs ${tsName} (${tsFile}) = ${right}`);
    }
  }
}

console.log(`JSON files: ${jsonFiles.length} · Markdown files: ${markdownFiles.length} · local links: ${linkCount} · shared constants: ${constantCount}`);

// 4. Node test suites
if (!process.argv.includes("--skip-tests")) {
  for (const demo of ["learning-image", "clinical-ops", "frontend-analytics"]) {
    const cwd = join(root, "demos", demo, "web");
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--test"], { cwd, encoding: "utf8" });
    const pass = run.stdout.match(/^# pass (\d+)/m)?.[1] ?? "0";
    const fail = run.stdout.match(/^# fail (\d+)/m)?.[1] ?? "?";
    console.log(`Tests ${demo}: ${pass} passed, ${fail} failed`);
    if (run.status !== 0) failures.push(`Tests failed in demos/${demo}/web`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} problem(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("All checks passed.");

// The restore drill: prove a package can be brought back to life by someone
// who has only the package.
//
// The drill copies (or extracts) the package into a fresh, empty folder,
// checks every file against the manifest there, and then runs the steps in
// drill.json one by one, the way the receiving team would on day one. A step
// is a program and its arguments, run without a shell, so what is in the file
// is exactly what runs.
//
// Those programs run with the rights and the environment of whoever runs the
// drill. Drill only a package you would run yourself, and give `expect`, the
// checksum recorded outside the package, so that nothing runs unless the
// package is the one that was recorded.

import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractArchive } from "./archive.mjs";
import { hashFile, isSafePath, parseSha256, verify } from "./manifest.mjs";

export const DRILL_FILE = "drill.json";
const DEFAULT_TIMEOUT_SECONDS = 120;

/** Problems with a parsed drill.json; an empty list means it is usable. */
export function validateDrill(drill) {
  const problems = [];
  if (!drill || typeof drill !== "object" || Array.isArray(drill)) return ["must be a JSON object"];
  if (!Array.isArray(drill.steps) || drill.steps.length === 0) return ['needs a non-empty "steps" list'];
  drill.steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    if (!step || typeof step !== "object") return problems.push(`${at} must be an object`);
    if (typeof step.name !== "string" || step.name.trim() === "") problems.push(`${at} needs a "name"`);
    if (!Array.isArray(step.run) || step.run.length === 0 || !step.run.every((a) => typeof a === "string" && a !== "")) {
      problems.push(`${at} needs "run": a program and its arguments, as a list of strings`);
    }
    if (step.cwd !== undefined && (typeof step.cwd !== "string" || !isSafePath(step.cwd))) {
      problems.push(`${at}: "cwd" must be a folder inside the package`);
    }
    if (step.expect !== undefined) {
      const ok = step.expect && typeof step.expect === "object" && typeof step.expect.stdout === "string" && step.expect.stdout !== "";
      if (!ok) problems.push(`${at}: "expect" must be { "stdout": "<text the step must print>" }`);
    }
    const t = step.timeoutSeconds;
    if (t !== undefined && !(Number.isInteger(t) && t > 0 && t <= 3600)) {
      problems.push(`${at}: "timeoutSeconds" must be a whole number from 1 to 3600`);
    }
  });
  return problems;
}

/** Read and validate drill.json in `dir`. Throws with every problem listed. */
export async function readDrill(dir) {
  let drill;
  try {
    drill = JSON.parse(await readFile(join(dir, DRILL_FILE), "utf8"));
  } catch (error) {
    throw new Error(error.code === "ENOENT" ? `${DRILL_FILE} is missing` : `${DRILL_FILE} is not valid JSON`);
  }
  const problems = validateDrill(drill);
  if (problems.length > 0) throw new Error(`${DRILL_FILE}: ${problems.join("; ")}`);
  return drill;
}

const tail = (text, lines = 12) => text.trimEnd().split("\n").slice(-lines).join("\n");

/** Run one step inside the restored package. */
export function runStep(root, step) {
  const [program, ...args] = step.run;
  const started = process.hrtime.bigint();
  const child = spawnSync(program === "node" ? process.execPath : program, args, {
    cwd: join(root, step.cwd ?? "."),
    encoding: "utf8",
    shell: false,
    timeout: (step.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    maxBuffer: 16 * 1024 * 1024,
  });
  const ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
  const stdout = child.stdout ?? "";
  const stderr = child.stderr ?? "";
  let reason = null;
  if (child.error?.code === "ETIMEDOUT") reason = `timed out after ${step.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS}s`;
  else if (child.error) reason = `could not start ${program}: ${child.error.code ?? child.error.message}`;
  else if (child.status !== 0) reason = `exited with code ${child.status ?? child.signal}`;
  else if (step.expect && !stdout.includes(step.expect.stdout)) reason = `did not print ${JSON.stringify(step.expect.stdout)}`;
  return { name: step.name, run: step.run.join(" "), ok: reason === null, reason, ms, stdout: tail(stdout), stderr: tail(stderr) };
}

/**
 * Restore `source` (a packed folder or a .tgz) into a fresh folder, verify
 * it there, and run its drill. With `expect`, the archive's or the manifest's
 * SHA-256 as recorded outside the package, no step runs unless it matches.
 * @param {string} source
 * @param {{ keep?: boolean, expect?: string, onStep?: (result: object) => void }} [options]
 */
export async function drill(source, { keep = false, expect, onStep } = {}) {
  const expected = expect === undefined ? undefined : parseSha256(expect);
  const root = await mkdtemp(join(tmpdir(), "handover-drill-"));
  const target = join(root, "package");
  const result = { ok: false, restoredTo: target, kept: keep, verify: null, steps: [], problem: null };
  try {
    let archiveSha256 = null;
    if ((await stat(source)).isDirectory()) {
      await cp(source, target, { recursive: true, filter: (path) => !/[\\/](?:\.git|node_modules)$/.test(path) });
    } else {
      if (expected !== undefined) archiveSha256 = await hashFile(source);
      await extractArchive(source, target);
    }
    result.verify = await verify(target, { expect: expected, archiveSha256 });
    if (result.verify.anchor && !result.verify.anchor.ok) {
      result.problem = "the package is not the one that was recorded (its checksum is not the expected one), so no step was run";
      return result;
    }
    if (!result.verify.ok) {
      result.problem = "the restored copy does not match its manifest, so no step was run";
      return result;
    }
    const plan = await readDrill(target);
    for (const step of plan.steps) {
      const outcome = runStep(target, step);
      result.steps.push(outcome);
      onStep?.(outcome);
      if (!outcome.ok) {
        result.problem = `step "${step.name}" failed: ${outcome.reason}`;
        return result;
      }
    }
    result.ok = true;
    return result;
  } catch (error) {
    result.problem = error.message;
    return result;
  } finally {
    if (!keep) await rm(root, { recursive: true, force: true });
  }
}

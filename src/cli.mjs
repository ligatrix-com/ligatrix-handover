// Command-line front end. `run` takes its streams and environment as
// arguments so the whole CLI can be exercised in-process by the tests.

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { extractArchive, writeArchive } from "./archive.mjs";
import { checkBundle } from "./check.mjs";
import { drill as runDrill } from "./drill.mjs";
import { hashFile, parseSha256, writeManifest, verify as verifyFolder } from "./manifest.mjs";
import { listDependencies, toMarkdown } from "./deps.mjs";
import { bar, painter, plural, useColour } from "./format.mjs";
import { readiness } from "./report.mjs";
import { skeleton } from "./templates.mjs";

export const EXIT = Object.freeze({ OK: 0, FAILED: 1, USAGE: 2 });

const VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;

const HELP = {
  main: `handover: build and verify the package a client receives at handover

Usage:
  handover <command> [options]

Commands:
  init <dir> --name "<System name>"   write a new handover package skeleton
  check <dir>                          check the package is complete; exit 1 if not
  pack <dir> [--out <file.tgz>]        pack it: a SHA-256 for every file, one archive
  verify <dir | file.tgz>              recheck every file against its checksum
  drill <dir | file.tgz>               restore into a clean folder and run the drill
                                       (verify and drill take --expect <sha256>)
  deps <package.json>                  print a dependency table with licences
  report <dir>                         print a readiness summary per section
  help [command]                       show help for a command

Options:
  -h, --help       show help
  -v, --version    print the version

Exit codes: 0 success, 1 the bundle or input has problems, 2 wrong usage.`,
  init: `Usage: handover init <dir> --name "<System name>" [--force]

Writes the handover skeleton into <dir>, creating it if needed:
  HANDOVER.md, docs/architecture.md, docs/runbook.md, docs/access-transfer.md,
  docs/dependencies.md, docs/decisions/0001-record-architecture-decisions.md,
  checklists/handover-checklist.md

Options:
  --name <name>   the system's name, used in every title (required)
  --force         overwrite files that already exist`,
  check: `Usage: handover check <dir> [--json]

Verifies a handover bundle:
  - every required file is present and not empty
  - no section is empty
  - no placeholder is left (TODO, TBD, FIXME, <fill in ...>)
  - every checklist item is ticked
  - every row of the dependency table names a licence
  - every decision record has Status, Context, Decision and Consequences

Exits 0 when the bundle is ready, 1 with the list of problems otherwise.

Options:
  --json   print the result as JSON`,
  pack: `Usage: handover pack <dir> [--out <file.tgz>] [--name "<System name>"] [--json]

Packs a complete package. It first runs "handover check" and refuses a
package that is not ready. Then it writes:
  MANIFEST.sha256   a SHA-256 checksum for every file (sha256sum format)
  handover.json     the package record: name, date, file count, size and
                    the checksum of the manifest itself
With --out, it also writes the whole package as one .tgz that opens with
"tar -xzf" on any machine, and prints that file's SHA-256.

Options:
  --out <file>    also write the packed package as a .tgz archive
  --name <name>   the name in handover.json (default: the title of HANDOVER.md)
  --json          print the record as JSON`,
  verify: `Usage: handover verify <dir | file.tgz> [--expect <sha256>] [--json]

Rechecks every file of a packed package against MANIFEST.sha256, and the
manifest against handover.json. Names every file that changed, went missing
or was added. Exits 0 when everything matches, 1 otherwise.

Without --expect, this catches damage and partial edits, but not a deliberate
rewrite of the files, the manifest and handover.json together: all three sit
in the same folder. --expect catches that. Give it the SHA-256 recorded outside
the package (in the contract, the ticket or a second system), of the archive
or of MANIFEST.sha256, and verify fails unless the package matches it. The
archive's checksum pins every byte; the manifest's pins every file it lists,
but not the name and date in handover.json.

Options:
  --expect <sha256>   the archive's or the manifest's SHA-256, as recorded
                      outside the package
  --json              print the result as JSON`,
  drill: `Usage: handover drill <dir | file.tgz> [--expect <sha256>] [--keep] [--json]

The restore drill. Copies or extracts the package into a fresh, empty
folder, verifies every file there, then runs each step of drill.json in
order (a program and its arguments, no shell) and stops at the first that
fails. Exits 0 when every step passes, 1 otherwise.

Warning: a drill runs the programs the package names, with your rights and
your environment. Drill only a package you would run yourself, or drill it on
a throwaway machine. With --expect, no step runs unless the package is the
one recorded outside it.

Options:
  --expect <sha256>   the archive's or the manifest's SHA-256, as recorded
                      outside the package; nothing runs on a mismatch
  --keep              leave the restored folder in place and print where it is
  --json              print the result as JSON`,
  deps: `Usage: handover deps <package.json | folder> [--production]

Prints a Markdown table of every declared dependency. The version comes from
package-lock.json when present, otherwise the installed package, otherwise the
range in package.json. The licence comes from the installed package in
node_modules; when it cannot be read the cell says "check", which
"handover check" refuses until someone confirms it.

Options:
  --production   leave out devDependencies`,
  report: `Usage: handover report <dir> [--json]

Prints a one-page readiness summary: the share of each part of the bundle that
is filled in, and whether the bundle passes "handover check".

Options:
  --json   print the summary as JSON`,
};

const FLAGS = {
  init: { name: "string", force: "boolean" },
  check: { json: "boolean" },
  pack: { out: "string", name: "string", json: "boolean" },
  verify: { expect: "string", json: "boolean" },
  drill: { expect: "string", keep: "boolean", json: "boolean" },
  deps: { production: "boolean" },
  report: { json: "boolean" },
};

class UsageError extends Error {}

/** Parse `argv` for one command against its known flags. */
export function parseArgs(args, spec) {
  const positionals = [];
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-h" || arg === "--help") {
      options.help = true;
      continue;
    }
    if (!arg.startsWith("--") || arg === "-") {
      if (arg.startsWith("-") && arg !== "-") throw new UsageError(`unknown option ${arg}`);
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const key = arg.slice(2, eq < 0 ? undefined : eq);
    const type = spec[key];
    if (!type) throw new UsageError(`unknown option --${key}`);
    if (type === "boolean") {
      if (eq >= 0) throw new UsageError(`--${key} takes no value`);
      options[key] = true;
    } else {
      const value = eq >= 0 ? arg.slice(eq + 1) : args[++i];
      if (value === undefined || (eq < 0 && value.startsWith("--"))) throw new UsageError(`--${key} needs a value`);
      options[key] = value;
    }
  }
  return { positionals, options };
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function init(ctx, [dir], { name, force }) {
  if (!dir) throw new UsageError("init needs a folder: handover init <dir> --name \"<System name>\"");
  if (name === undefined) throw new UsageError("init needs --name \"<System name>\"");
  const trimmed = name.trim();
  if (!trimmed || /[\r\n]/.test(name)) throw new UsageError("--name must be a single non-empty line");
  const target = resolve(ctx.cwd, dir);
  const files = skeleton({ name: trimmed, date: ctx.now().toISOString().slice(0, 10) });
  if (!force) {
    const clashes = [];
    for (const file of Object.keys(files)) if (await exists(join(target, file))) clashes.push(file);
    if (clashes.length > 0) {
      ctx.err(`${ctx.paint.red("error:")} ${dir} already has ${clashes.join(", ")}`);
      ctx.err("Nothing was written. Use --force to overwrite.");
      return EXIT.FAILED;
    }
  }
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(target, file)), { recursive: true });
    await writeFile(join(target, file), content);
  }
  ctx.out(`${ctx.paint.green("Created")} the handover bundle for ${trimmed} in ${dir}`);
  for (const file of Object.keys(files)) ctx.out(`  ${file}`);
  ctx.out("");
  ctx.out(`Next: replace every <fill in: ...> marker, then run: handover check ${dir}`);
  return EXIT.OK;
}

async function check(ctx, [dir], { json }) {
  if (!dir) throw new UsageError("check needs a folder: handover check <dir>");
  const result = await checkBundle(resolve(ctx.cwd, dir));
  if (json) {
    ctx.out(JSON.stringify({ dir, ok: result.ok, problems: result.problems }, null, 2));
    return result.ok ? EXIT.OK : EXIT.FAILED;
  }
  const { paint } = ctx;
  if (result.ok) {
    ctx.out(`${paint.green("✓")} ${dir} is ready for handover: ${plural(result.documents.size, "document")} checked, no problems.`);
    return EXIT.OK;
  }
  ctx.out(`${paint.red("✗")} ${dir} is not ready for handover: ${plural(result.problems.length, "problem")}`);
  let current;
  for (const problem of result.problems) {
    if (problem.file !== current) {
      current = problem.file;
      ctx.out("");
      ctx.out(`  ${paint.bold(current)}`);
    }
    const where = problem.line > 0 ? String(problem.line).padStart(5) : "    -";
    ctx.out(`  ${paint.dim(where)}  ${problem.message}`);
  }
  return EXIT.FAILED;
}

async function deps(ctx, [path], { production }) {
  if (!path) throw new UsageError("deps needs a path: handover deps <package.json>");
  let result;
  try {
    result = await listDependencies(resolve(ctx.cwd, path), { production });
  } catch (error) {
    ctx.err(`${ctx.paint.red("error:")} ${error.message.replaceAll(resolve(ctx.cwd) + sep, "")}`);
    return EXIT.FAILED;
  }
  if (result.rows.length === 0) {
    ctx.out(`${result.name ?? path} declares no dependencies.`);
    return EXIT.OK;
  }
  ctx.out(toMarkdown(result.rows).trimEnd());
  const unknown = result.rows.filter((r) => r.licence === "check").length;
  if (unknown > 0) {
    ctx.err(ctx.paint.yellow(`${plural(unknown, "licence")} to confirm by hand (marked "check").`));
  }
  return EXIT.OK;
}

async function report(ctx, [dir], { json }) {
  if (!dir) throw new UsageError("report needs a folder: handover report <dir>");
  const target = resolve(ctx.cwd, dir);
  try {
    if (!(await stat(target)).isDirectory()) throw new Error();
  } catch {
    ctx.err(`${ctx.paint.red("error:")} ${dir} is not a directory`);
    return EXIT.FAILED;
  }
  const summary = await readiness(target);
  summary.dir = dir;
  if (json) {
    ctx.out(JSON.stringify(summary, null, 2));
    return EXIT.OK;
  }
  const { paint } = ctx;
  const width = Math.max(...summary.parts.map((p) => p.label.length), "Overall".length);
  const tone = (percent) => (percent === 100 ? paint.green : percent >= 50 ? paint.yellow : paint.red);
  ctx.out(paint.bold(`Handover readiness: ${dir}`));
  ctx.out("");
  for (const part of summary.parts) {
    const detail = part.missing ? "missing" : `${part.done} of ${part.total}`;
    const percent = `${String(part.percent).padStart(3)}%`;
    ctx.out(`  ${part.label.padEnd(width)}  ${tone(part.percent)(bar(part.percent))}  ${percent}  ${paint.dim(detail)}`);
  }
  ctx.out(`  ${"".padEnd(width)}  ${"".padEnd(20, "─")}`);
  ctx.out(`  ${paint.bold("Overall".padEnd(width))}  ${tone(summary.overall)(bar(summary.overall))}  ${String(summary.overall).padStart(3)}%`);
  ctx.out("");
  if (summary.ready) {
    ctx.out(paint.green("Ready for handover."));
  } else {
    ctx.out(`Not ready: ${plural(summary.problems, "problem")}. Run "handover check ${dir}" for the list.`);
  }
  return EXIT.OK;
}

/** The system name from HANDOVER.md's title, without a trailing ": handover". */
async function titleOf(dir) {
  try {
    const text = await readFile(join(dir, "HANDOVER.md"), "utf8");
    const title = /^# (.+)$/m.exec(text)?.[1].trim();
    return title ? title.replace(/:\s*handover$/i, "") : null;
  } catch {
    return null;
  }
}

const short = (hash) => hash.slice(0, 12);

/** The --expect value, checked before anything is read or run. */
function expectedOf(value) {
  if (value === undefined) return undefined;
  try {
    return parseSha256(value);
  } catch {
    throw new UsageError("--expect needs a SHA-256: 64 hexadecimal characters, as recorded in the contract");
  }
}

/** ", and the archive checksum is the one expected (sha256 …)", or nothing. */
const anchored = (anchor, paint) =>
  anchor?.ok ? `, and the ${anchor.matched} checksum is the one expected ${paint.dim(`(sha256 ${short(anchor.expected)}…)`)}` : "";

async function pack(ctx, [dir], { out, name, json }) {
  if (!dir) throw new UsageError("pack needs a folder: handover pack <dir>");
  if (name !== undefined && (!name.trim() || /[\r\n]/.test(name))) throw new UsageError("--name must be a single non-empty line");
  const target = resolve(ctx.cwd, dir);
  const checked = await checkBundle(target);
  if (!checked.ok) {
    ctx.err(`${ctx.paint.red("✗")} ${dir} is not ready: ${plural(checked.problems.length, "problem")}. Nothing was packed.`);
    ctx.err(`Run "handover check ${dir}" for the list.`);
    return EXIT.FAILED;
  }
  const now = ctx.now();
  let record;
  try {
    record = await writeManifest(target, { name: name?.trim() ?? (await titleOf(target)) ?? basename(target), createdAt: now.toISOString() });
  } catch (error) {
    ctx.err(`${ctx.paint.red("error:")} ${error.message}`);
    return EXIT.FAILED;
  }
  let archive = null;
  if (out) {
    const file = resolve(ctx.cwd, out);
    await writeArchive(target, file, { mtime: Math.floor(now.getTime() / 1000) });
    archive = { file: out, bytes: (await stat(file)).size, sha256: await hashFile(file) };
  }
  if (json) {
    ctx.out(JSON.stringify({ dir, record, archive }, null, 2));
    return EXIT.OK;
  }
  const { paint } = ctx;
  ctx.out(`${paint.green("✓")} Packed ${record.name}: ${plural(record.files, "file")}, ${formatBytes(record.bytes)}`);
  ctx.out(`  manifest  ${dir}/MANIFEST.sha256 ${paint.dim(`(sha256 ${short(record.manifestSha256)}…)`)}`);
  ctx.out(`  record    ${dir}/handover.json`);
  if (archive) ctx.out(`  archive   ${archive.file}, ${formatBytes(archive.bytes)} ${paint.dim(`(sha256 ${archive.sha256})`)}`);
  return EXIT.OK;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Run `work` on a folder: the folder itself, or a .tgz extracted to a
 * temporary one. `work` also gets the archive's SHA-256 when `hashArchive` is set.
 */
async function withFolder(path, work, { hashArchive = false } = {}) {
  if ((await stat(path)).isDirectory()) return work(path, null);
  const root = await mkdtemp(join(tmpdir(), "handover-verify-"));
  try {
    const archiveSha256 = hashArchive ? await hashFile(path) : null;
    await extractArchive(path, join(root, "package"));
    return await work(join(root, "package"), archiveSha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function verify(ctx, [path], { expect, json }) {
  if (!path) throw new UsageError("verify needs a package: handover verify <dir | file.tgz>");
  const expected = expectedOf(expect);
  let result;
  try {
    result = await withFolder(
      resolve(ctx.cwd, path),
      (dir, archiveSha256) => verifyFolder(dir, { expect: expected, archiveSha256 }),
      { hashArchive: expected !== undefined },
    );
  } catch (error) {
    ctx.err(`${ctx.paint.red("error:")} ${error.code === "ENOENT" ? `${path} does not exist` : error.message}`);
    return EXIT.FAILED;
  }
  if (json) {
    ctx.out(JSON.stringify({ path, ...result }, null, 2));
    return result.ok ? EXIT.OK : EXIT.FAILED;
  }
  const { paint } = ctx;
  if (result.ok) {
    const stamp = result.anchor
      ? anchored(result.anchor, paint)
      : result.record
        ? ` ${paint.dim(`(manifest sha256 ${short(result.record.manifestSha256)}…)`)}`
        : "";
    ctx.out(`${paint.green("✓")} ${path}: all ${plural(result.checked, "file")} match their checksums${stamp}`);
    return EXIT.OK;
  }
  const count = result.changed.length + result.missing.length + result.added.length + result.problems.length;
  const what = result.anchor && !result.anchor.ok ? "is not the package that was recorded" : "does not match its manifest";
  ctx.out(`${paint.red("✗")} ${path} ${what}: ${plural(count, "problem")}`);
  for (const file of result.changed) ctx.out(`  ${paint.red("changed")}  ${file}`);
  for (const file of result.missing) ctx.out(`  ${paint.red("missing")}  ${file}`);
  for (const file of result.added) ctx.out(`  ${paint.red("added")}    ${file}`);
  for (const problem of result.problems) ctx.out(`  ${paint.red("problem")}  ${problem}`);
  return EXIT.FAILED;
}

async function drill(ctx, [path], { expect, keep, json }) {
  if (!path) throw new UsageError("drill needs a package: handover drill <dir | file.tgz>");
  const expected = expectedOf(expect);
  const source = resolve(ctx.cwd, path);
  try {
    await stat(source);
  } catch {
    ctx.err(`${ctx.paint.red("error:")} ${path} does not exist`);
    return EXIT.FAILED;
  }
  const { paint } = ctx;
  if (!json) ctx.out(paint.bold(`Restore drill: ${path}`));
  const result = await runDrill(source, {
    keep,
    expect: expected,
    onStep: json
      ? undefined
      : (step) => {
          const mark = step.ok ? paint.green("✓") : paint.red("✗");
          ctx.out(`  ${mark} ${step.name} ${paint.dim(`(${step.ms} ms)`)}`);
          if (!step.ok) {
            ctx.out(`      ${step.reason}: ${step.run}`);
            for (const line of (step.stderr || step.stdout).split("\n").filter(Boolean)) ctx.out(`      ${paint.dim(line)}`);
          }
        },
  });
  if (json) {
    ctx.out(JSON.stringify({ path, ...result }, null, 2));
    return result.ok ? EXIT.OK : EXIT.FAILED;
  }
  if (result.verify && !json) {
    const v = result.verify;
    if (v.ok && result.steps.length > 0) {
      // already reported step by step
    } else if (!v.ok) {
      const what = v.anchor && !v.anchor.ok ? "package is not the one that was recorded" : "restored copy does not match its manifest";
      ctx.out(`  ${paint.red("✗")} ${what}`);
      for (const file of v.changed) ctx.out(`      changed  ${file}`);
      for (const file of v.missing) ctx.out(`      missing  ${file}`);
      for (const file of v.added) ctx.out(`      added    ${file}`);
      for (const problem of v.problems) ctx.out(`      ${problem}`);
    }
  }
  ctx.out("");
  if (result.ok) {
    const anchor = result.verify.anchor ? `, the ${result.verify.anchor.matched} checksum the one expected` : "";
    ctx.out(`${paint.green("Drill passed:")} restored into a clean folder, ${plural(result.verify.checked, "file")} verified${anchor}, ${plural(result.steps.length, "step")} passed.`);
  } else {
    ctx.out(`${paint.red("Drill failed:")} ${result.problem}`);
  }
  if (keep) ctx.out(`Restored copy kept at ${result.restoredTo}`);
  return result.ok ? EXIT.OK : EXIT.FAILED;
}

const COMMANDS = { init, check, pack, verify, drill, deps, report };

/**
 * Run the CLI.
 * @param {string[]} argv arguments after the program name
 * @param {{ stdout?: { write(s: string): void, isTTY?: boolean }, stderr?: { write(s: string): void }, cwd?: string, env?: Record<string, string | undefined>, now?: () => Date }} [io]
 * @returns {Promise<number>} the exit code
 */
export async function run(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const env = io.env ?? process.env;
  const ctx = {
    cwd: io.cwd ?? process.cwd(),
    now: io.now ?? (() => new Date()),
    paint: painter(useColour({ isTTY: stdout.isTTY, env })),
    out: (line) => stdout.write(`${line}\n`),
    err: (line) => stderr.write(`${line}\n`),
  };
  const [command, ...rest] = argv;
  if (command === undefined || command === "-h" || command === "--help") {
    ctx.out(HELP.main);
    return command === undefined ? EXIT.USAGE : EXIT.OK;
  }
  if (command === "-v" || command === "--version" || command === "version") {
    ctx.out(VERSION);
    return EXIT.OK;
  }
  if (command === "help") {
    const topic = rest[0];
    if (topic && !HELP[topic]) {
      ctx.err(`${ctx.paint.red("error:")} no help for "${topic}"`);
      return EXIT.USAGE;
    }
    ctx.out(HELP[topic ?? "main"]);
    return EXIT.OK;
  }
  const handler = COMMANDS[command];
  if (!handler) {
    ctx.err(`${ctx.paint.red("error:")} unknown command "${command}"`);
    ctx.err('Run "handover help" for the list of commands.');
    return EXIT.USAGE;
  }
  try {
    const { positionals, options } = parseArgs(rest, FLAGS[command]);
    if (options.help) {
      ctx.out(HELP[command]);
      return EXIT.OK;
    }
    if (positionals.length > 1) throw new UsageError(`unexpected argument "${positionals[1]}"`);
    return await handler(ctx, positionals, options);
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.err(`${ctx.paint.red("error:")} ${error.message}`);
      ctx.err(`Run "handover help ${command}" for usage.`);
      return EXIT.USAGE;
    }
    throw error;
  }
}

// The manifest: a SHA-256 checksum for every file in a handover package, and
// the record that ties the manifest itself to the package.
//
// MANIFEST.sha256 uses the same line format as `sha256sum`, so a receiving
// team can check a package with standard tools and without this one:
//
//   sha256sum --check MANIFEST.sha256

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export const MANIFEST_FILE = "MANIFEST.sha256";
export const RECORD_FILE = "handover.json";

/** Files that describe the package and so are not listed in the manifest. */
const SELF = new Set([MANIFEST_FILE, RECORD_FILE]);
const SKIP_DIRS = new Set([".git", "node_modules"]);

/** SHA-256 of a buffer or string, as lowercase hex. */
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** SHA-256 of a file, streamed so large data exports do not fill memory. */
export function hashFile(path) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolvePromise(hash.digest("hex")));
  });
}

/**
 * Every regular file under `dir`, as sorted `/`-separated relative paths.
 * A symbolic link is refused: a package must hold its files, not point at
 * files somewhere else on the machine that built it.
 */
export async function listFiles(dir) {
  const found = [];
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(current, entry.name);
      const rel = relative(dir, path).split(sep).join("/");
      if (entry.isSymbolicLink()) throw new Error(`${rel} is a symbolic link; a package must contain real files`);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(path);
      } else if (entry.isFile()) {
        if (!(current === dir && SELF.has(entry.name))) found.push(rel);
      }
    }
  }
  await walk(dir);
  return found.sort(byPath);
}

/** Byte-wise path order, the same on every machine and locale. */
export function byPath(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Build the manifest entries for `dir`: path, size and checksum per file. */
export async function buildManifest(dir) {
  const files = await listFiles(dir);
  const entries = [];
  for (const path of files) {
    const full = join(dir, path);
    const { size } = await lstat(full);
    entries.push({ path, size, sha256: await hashFile(full) });
  }
  return entries;
}

/** The manifest file's text, in `sha256sum` format. */
export function formatManifest(entries) {
  return entries.map((e) => `${e.sha256}  ${e.path}\n`).join("");
}

const LINE = /^([0-9a-f]{64}) [ *](.+)$/;

/**
 * Parse manifest text. Returns the entries and a list of problems for lines
 * that are malformed, duplicated or point outside the package.
 */
export function parseManifest(text) {
  const entries = [];
  const problems = [];
  const seen = new Set();
  text.split("\n").forEach((line, index) => {
    if (line === "") return;
    const match = LINE.exec(line);
    if (!match) {
      problems.push({ line: index + 1, message: "not a checksum line (expected: <sha256>  <path>)" });
      return;
    }
    const [, hash, path] = match;
    if (!isSafePath(path)) {
      problems.push({ line: index + 1, message: `unsafe path ${JSON.stringify(path)}` });
      return;
    }
    if (seen.has(path)) {
      problems.push({ line: index + 1, message: `${path} is listed twice` });
      return;
    }
    seen.add(path);
    entries.push({ path, sha256: hash });
  });
  return { entries, problems };
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * A SHA-256 copied from outside the package (a contract, a ticket, a second
 * system), lowercased. Throws a TypeError on anything that is not 64 hex digits.
 */
export function parseSha256(value) {
  const hex = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SHA256_HEX.test(hex)) throw new TypeError("an expected checksum must be a SHA-256: 64 hexadecimal characters");
  return hex;
}

/**
 * Compare the checksum recorded outside the package with the package itself:
 * the archive's bytes, when the package came as one, or the manifest's bytes.
 * Never the checksum written in handover.json, which sits beside the files and
 * can be rewritten with them.
 */
export function checkAnchor(expected, { manifestSha256, archiveSha256 = null }) {
  const matched = archiveSha256 === expected ? "archive" : manifestSha256 === expected ? "manifest" : null;
  return { ok: matched !== null, expected, matched, manifestSha256, archiveSha256 };
}

const short = (hash) => (hash ? `${hash.slice(0, 12)}…` : "none");

function anchorProblem(anchor) {
  const found = anchor.archiveSha256
    ? `the archive's is ${short(anchor.archiveSha256)} and its manifest's is ${short(anchor.manifestSha256)}`
    : `the manifest's is ${short(anchor.manifestSha256)}`;
  return `expected sha256 ${short(anchor.expected)}, but ${found}`;
}

/** A relative path that stays inside the package. */
export function isSafePath(path) {
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Write MANIFEST.sha256 and handover.json into `dir`.
 * @returns the record written to handover.json
 */
export async function writeManifest(dir, { name, createdAt }) {
  const entries = await buildManifest(dir);
  const manifest = formatManifest(entries);
  const record = {
    format: "ligatrix-handover/1",
    name,
    createdAt,
    files: entries.length,
    bytes: entries.reduce((sum, e) => sum + e.size, 0),
    manifestSha256: sha256(manifest),
  };
  await writeFile(join(dir, MANIFEST_FILE), manifest);
  await writeFile(join(dir, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/**
 * Check every file in `dir` against its manifest.
 * Reports each file that changed, went missing or was added, and whether the
 * manifest still matches the checksum recorded in handover.json.
 *
 * Those checks catch damage and partial edits. They cannot catch someone who
 * rewrites the files, the manifest and handover.json together, because all
 * three sit in the same folder. `expect` closes that gap: the SHA-256 recorded
 * outside the package, of the manifest or (with `archiveSha256`, the checksum
 * of the archive this folder was extracted from) of the archive. The package
 * fails unless one of them is exactly that value.
 *
 * @param {string} dir
 * @param {{ expect?: string, archiveSha256?: string | null }} [options]
 */
export async function verify(dir, { expect, archiveSha256 = null } = {}) {
  const expected = expect === undefined ? undefined : parseSha256(expect);
  const result = { ok: false, record: null, anchor: null, checked: 0, changed: [], missing: [], added: [], problems: [] };

  let manifestBytes;
  try {
    manifestBytes = await readFile(join(dir, MANIFEST_FILE));
  } catch {
    if (expected !== undefined) result.anchor = checkAnchor(expected, { manifestSha256: null, archiveSha256 });
    result.problems.push(`${MANIFEST_FILE} is missing: this folder was never packed with "handover pack"`);
    return result;
  }
  // Checksums are taken over the bytes on disk, never over a decoded copy.
  const manifestSha256 = sha256(manifestBytes);
  const manifestText = manifestBytes.toString("utf8");
  if (expected !== undefined) {
    result.anchor = checkAnchor(expected, { manifestSha256, archiveSha256 });
    if (!result.anchor.ok) result.problems.push(anchorProblem(result.anchor));
  }
  try {
    result.record = JSON.parse(await readFile(join(dir, RECORD_FILE), "utf8"));
  } catch {
    result.problems.push(`${RECORD_FILE} is missing or not valid JSON`);
  }
  if (result.record && result.record.manifestSha256 !== manifestSha256) {
    result.problems.push(`${MANIFEST_FILE} does not match the checksum recorded in ${RECORD_FILE}: the manifest itself was edited`);
  }

  const parsed = parseManifest(manifestText);
  for (const p of parsed.problems) result.problems.push(`${MANIFEST_FILE}:${p.line}: ${p.message}`);

  let present;
  try {
    present = new Set(await listFiles(dir));
  } catch (error) {
    result.problems.push(error.message);
    return result;
  }
  for (const entry of parsed.entries) {
    if (!present.has(entry.path)) {
      result.missing.push(entry.path);
      continue;
    }
    present.delete(entry.path);
    result.checked++;
    if ((await hashFile(join(dir, entry.path))) !== entry.sha256) result.changed.push(entry.path);
  }
  result.added = [...present].sort(byPath);
  if (result.record && Number.isInteger(result.record.files) && result.record.files !== parsed.entries.length) {
    result.problems.push(`${RECORD_FILE} records ${result.record.files} files but the manifest lists ${parsed.entries.length}`);
  }
  result.ok =
    result.problems.length === 0 && result.changed.length === 0 && result.missing.length === 0 && result.added.length === 0;
  return result;
}

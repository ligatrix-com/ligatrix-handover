import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MANIFEST_FILE,
  RECORD_FILE,
  buildManifest,
  formatManifest,
  isSafePath,
  listFiles,
  parseManifest,
  writeManifest,
  sha256,
  verify,
} from "../src/manifest.mjs";
import { exampleCopy, tempDir } from "../test-support/helpers.mjs";

const packedCopy = async () => {
  const dir = await exampleCopy();
  const record = await writeManifest(dir, { name: "Corvane order desk", createdAt: "2026-11-24T12:00:00.000Z" });
  return { dir, record };
};

test("sha256 matches the published test vector", () => {
  assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("packing lists every file once, sorted, and records the manifest's own checksum", async () => {
  const { dir, record } = await packedCopy();
  const manifest = await readFile(join(dir, MANIFEST_FILE), "utf8");
  const paths = manifest.trimEnd().split("\n").map((line) => line.slice(66));
  assert.deepEqual(paths, [...paths].sort());
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.includes("data/orders.csv") && paths.includes("code/src/orders.mjs") && paths.includes("drill.json"));
  assert.ok(!paths.includes(MANIFEST_FILE) && !paths.includes(RECORD_FILE));
  assert.equal(record.files, paths.length);
  assert.equal(record.manifestSha256, sha256(manifest));
  assert.equal(record.format, "ligatrix-handover/1");
  assert.deepEqual(JSON.parse(await readFile(join(dir, RECORD_FILE), "utf8")), record);
});

test("the manifest uses sha256sum's line format", async () => {
  const dir = await tempDir();
  await writeFile(join(dir, "a.txt"), "abc");
  const text = formatManifest(await buildManifest(dir));
  assert.equal(text, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.txt\n");
});

test("a packed package verifies", async () => {
  const { dir, record } = await packedCopy();
  const result = await verify(dir);
  assert.equal(result.ok, true);
  assert.equal(result.checked, record.files);
  assert.deepEqual([result.changed, result.missing, result.added, result.problems], [[], [], [], []]);
});

test("verify names a file whose contents changed", async () => {
  const { dir } = await packedCopy();
  await appendFile(join(dir, "data/orders.csv"), "SO-99999,2026-11-25,C-0001,PAL-1200,1,4250,open\n");
  const result = await verify(dir);
  assert.equal(result.ok, false);
  assert.deepEqual(result.changed, ["data/orders.csv"]);
});

test("verify names a missing file and an added file", async () => {
  const { dir } = await packedCopy();
  await rm(join(dir, "docs/runbook.md"));
  await writeFile(join(dir, "docs/notes.md"), "# Notes\n");
  const result = await verify(dir);
  assert.deepEqual(result.missing, ["docs/runbook.md"]);
  assert.deepEqual(result.added, ["docs/notes.md"]);
  assert.equal(result.ok, false);
});

test("an edited manifest is caught by the record's checksum", async () => {
  const { dir } = await packedCopy();
  const path = join(dir, MANIFEST_FILE);
  const lines = (await readFile(path, "utf8")).trimEnd().split("\n");
  await writeFile(path, `${lines.filter((l) => !l.endsWith("  data/orders.csv")).join("\n")}\n`);
  await rm(join(dir, "data/orders.csv"));
  const result = await verify(dir);
  assert.equal(result.ok, false);
  assert.match(result.problems.join("\n"), /does not match the checksum recorded in handover\.json/);
});

test("a folder that was never packed is refused with a clear reason", async () => {
  const result = await verify(await exampleCopy());
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /MANIFEST\.sha256 is missing/);
});

test("manifest lines that are malformed, duplicated or escape the package are refused", () => {
  const hash = "0".repeat(64);
  const { entries, problems } = parseManifest(
    [`${hash}  ok.txt`, `${hash}  ok.txt`, `${hash}  ../outside`, `${hash}  /etc/passwd`, "not a line", `${hash} *binary.dat`].join("\n"),
  );
  assert.deepEqual(entries.map((e) => e.path), ["ok.txt", "binary.dat"]);
  assert.deepEqual(problems.map((p) => p.line), [2, 3, 4, 5]);
});

test("safe paths stay inside the package", () => {
  for (const path of ["a", "a/b.txt", "code/src/x.mjs"]) assert.equal(isSafePath(path), true, path);
  for (const path of ["", "/a", "../a", "a/../../b", "a//b", "./a", "a\\b"]) assert.equal(isSafePath(path), false, path);
});

test("a symbolic link in the package is refused", async () => {
  const dir = await tempDir();
  await mkdir(join(dir, "code"));
  await writeFile(join(dir, "code/real.txt"), "x");
  await symlink(join(dir, "code/real.txt"), join(dir, "code/link.txt"));
  await assert.rejects(listFiles(dir), /code\/link\.txt is a symbolic link/);
});

test(".git and node_modules are never part of the package", async () => {
  const dir = await tempDir();
  await mkdir(join(dir, ".git"));
  await mkdir(join(dir, "code/node_modules/x"), { recursive: true });
  await writeFile(join(dir, ".git/HEAD"), "ref");
  await writeFile(join(dir, "code/node_modules/x/index.js"), "");
  await writeFile(join(dir, "code/app.mjs"), "");
  assert.deepEqual(await listFiles(dir), ["code/app.mjs"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { extractArchive, header, readArchive, splitPath, writeArchive } from "../src/archive.mjs";
import { writeManifest, verify } from "../src/manifest.mjs";
import { exampleCopy, tempDir } from "../test-support/helpers.mjs";

const exec = promisify(execFile);
const MTIME = Date.UTC(2026, 10, 24, 12) / 1000;

async function packed() {
  const dir = await exampleCopy();
  await writeManifest(dir, { name: "Corvane order desk", createdAt: "2026-11-24T12:00:00.000Z" });
  const out = join(await tempDir(), "corvane.handover.tgz");
  await writeArchive(dir, out, { mtime: MTIME });
  return { dir, out };
}

test("the archive restores to a folder that verifies", async () => {
  const { out } = await packed();
  const target = join(await tempDir(), "restored");
  await extractArchive(out, target);
  const result = await verify(target);
  assert.equal(result.ok, true);
});

test("the record and manifest come first in the archive", async () => {
  const { out } = await packed();
  const entries = readArchive(await readFile(out));
  assert.deepEqual(entries.slice(0, 2).map((e) => e.path), ["handover.json", "MANIFEST.sha256"]);
});

test("the same packed folder always gives the same archive bytes", async () => {
  const { dir, out } = await packed();
  const again = join(await tempDir(), "again.tgz");
  await writeArchive(dir, again, { mtime: MTIME });
  assert.deepEqual(await readFile(again), await readFile(out));
});

test("standard tar opens the archive", async (t) => {
  try {
    await exec("tar", ["--version"]);
  } catch {
    t.skip("tar is not installed on this machine");
    return;
  }
  const { out } = await packed();
  const target = await tempDir();
  await exec("tar", ["-xzf", out, "-C", target]);
  assert.equal((await verify(target)).ok, true);
});

test("long paths use the ustar prefix field, and impossible ones are refused", () => {
  const deep = `${"d".repeat(60)}/${"e".repeat(60)}/file.txt`;
  assert.deepEqual(splitPath(deep), { prefix: `${"d".repeat(60)}/${"e".repeat(60)}`, name: "file.txt" });
  assert.throws(() => splitPath("x".repeat(101)), /path too long/);
});

test("a corrupted header is refused", async () => {
  const { out } = await packed();
  const tar = Buffer.from((await import("node:zlib")).gunzipSync(await readFile(out)));
  tar[10] ^= 0xff; // inside the first entry's name
  assert.throws(() => readArchive(gzipSync(tar)), /checksum mismatch/);
});

const tarOf = (...blocks) => gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));

test("an entry that would land outside the target is refused", () => {
  const data = Buffer.from("x");
  const evil = tarOf(header("../escape.txt", { size: 1, mode: 0o644, mtime: MTIME }), data, Buffer.alloc(511));
  assert.throws(() => readArchive(evil), /unsafe path/);
});

test("links and other special entries are refused", () => {
  const block = header("link.txt", { size: 0, mode: 0o644, mtime: MTIME });
  block[156] = 0x32; // "2": symbolic link
  block.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  assert.throws(() => readArchive(tarOf(block)), /only regular files are allowed/);
});

test("an archive cut short is refused", async () => {
  const dir = await tempDir();
  await mkdir(join(dir, "data"));
  await writeFile(join(dir, "data/big.csv"), "y".repeat(5000));
  await writeManifest(dir, { name: "x", createdAt: "2026-11-24T12:00:00.000Z" });
  const out = join(dir, "..", "cut.tgz");
  await writeArchive(dir, out, { mtime: MTIME });
  const tar = (await import("node:zlib")).gunzipSync(await readFile(out));
  assert.throws(() => readArchive(gzipSync(tar.subarray(0, tar.length - 4096))), /truncated/);
});

test("extracting refuses to overwrite a file twice", async () => {
  const one = header("a.txt", { size: 1, mode: 0o644, mtime: MTIME });
  const out = join(await tempDir(), "dup.tgz");
  await writeFile(out, tarOf(one, Buffer.from("1"), Buffer.alloc(511), one, Buffer.from("2"), Buffer.alloc(511)));
  await assert.rejects(extractArchive(out, join(await tempDir(), "t")), /EEXIST/);
});

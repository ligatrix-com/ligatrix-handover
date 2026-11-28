// A packed package as one file: a gzipped POSIX (ustar) tar archive.
//
// Any machine can open it with `tar -xzf`, so the client never needs this
// tool to get their files out. The archive is deterministic: the same folder
// packed at the same time always gives the same bytes, so its checksum can be
// written into a contract or a ticket.

import { createWriteStream } from "node:fs";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createGzip, gunzipSync } from "node:zlib";
import { isSafePath, listFiles, MANIFEST_FILE, RECORD_FILE } from "./manifest.mjs";

const BLOCK = 512;

function writeString(header, offset, length, value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > length) throw new Error(`tar field too long: ${value}`);
  bytes.copy(header, offset);
}

function writeOctal(header, offset, length, value) {
  const text = value.toString(8).padStart(length - 1, "0");
  if (text.length > length - 1) throw new Error(`tar number too large: ${value}`);
  header.write(`${text}\0`, offset, length, "ascii");
}

/** Split a path into ustar's `prefix` (155 bytes) and `name` (100 bytes). */
export function splitPath(path) {
  if (Buffer.byteLength(path) <= 100) return { prefix: "", name: path };
  for (let i = path.length - 1; i > 0; i--) {
    if (path[i] !== "/") continue;
    const prefix = path.slice(0, i);
    const name = path.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) return { prefix, name };
  }
  throw new Error(`path too long for a tar archive: ${path}`);
}

/** One 512-byte ustar header for a regular file. */
export function header(path, { size, mode, mtime }) {
  const block = Buffer.alloc(BLOCK);
  const { prefix, name } = splitPath(path);
  writeString(block, 0, 100, name);
  writeOctal(block, 100, 8, mode);
  writeOctal(block, 108, 8, 0); // uid
  writeOctal(block, 116, 8, 0); // gid
  writeOctal(block, 124, 12, size);
  writeOctal(block, 136, 12, mtime);
  block.fill(0x20, 148, 156); // checksum field counts as spaces while summing
  block[156] = 0x30; // "0": regular file
  writeString(block, 257, 6, "ustar");
  writeString(block, 263, 2, "00");
  writeString(block, 265, 32, "root");
  writeString(block, 297, 32, "root");
  writeString(block, 345, 155, prefix);
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return block;
}

const padding = (size) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

/**
 * Write the packed folder `dir` to `out` as a .tgz. The record and manifest
 * go first, so a reader sees what the package records before its contents.
 */
export async function writeArchive(dir, out, { mtime }) {
  const files = [RECORD_FILE, MANIFEST_FILE, ...(await listFiles(dir))];
  async function* blocks() {
    for (const path of files) {
      const full = join(dir, path);
      const stats = await lstat(full);
      const data = await readFile(full);
      const mode = stats.mode & 0o111 ? 0o755 : 0o644;
      yield header(path, { size: data.length, mode, mtime });
      yield data;
      yield padding(data.length);
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  await mkdir(dirname(out), { recursive: true });
  await pipeline(Readable.from(blocks()), createGzip({ level: 9 }), createWriteStream(out));
  return files.length;
}

function readString(block, offset, length) {
  const end = block.indexOf(0, offset);
  return block.toString("utf8", offset, end === -1 || end > offset + length ? offset + length : end);
}

function readOctal(block, offset, length) {
  const text = readString(block, offset, length).trim();
  if (!/^[0-7]*$/.test(text)) throw new Error("tar header has a malformed number");
  return text === "" ? 0 : parseInt(text, 8);
}

/**
 * Read a .tgz written by `writeArchive` (or by `tar -czf` with regular files
 * only). Every header checksum is verified, and any entry that is not a plain
 * file or folder, or whose path would land outside the target, is refused.
 * @returns {{ path: string, mode: number, data: Buffer }[]}
 */
export function readArchive(buffer) {
  const tar = gunzipSync(buffer);
  const entries = [];
  let offset = 0;
  while (offset + BLOCK <= tar.length) {
    const block = tar.subarray(offset, offset + BLOCK);
    if (block.every((byte) => byte === 0)) break;
    const stored = readOctal(block, 148, 8);
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : block[i];
    if (sum !== stored) throw new Error(`tar header checksum mismatch at byte ${offset}`);
    const prefix = readString(block, 345, 155);
    const name = readString(block, 0, 100);
    const path = prefix ? `${prefix}/${name}` : name;
    const type = String.fromCharCode(block[156] || 0x30);
    const size = readOctal(block, 124, 12);
    offset += BLOCK;
    if (type === "5") {
      offset += Math.ceil(size / BLOCK) * BLOCK;
      continue;
    }
    if (type !== "0") throw new Error(`${path}: only regular files are allowed in a package (tar type "${type}")`);
    const clean = path.replace(/^\.\//, "");
    if (!isSafePath(clean)) throw new Error(`unsafe path in archive: ${JSON.stringify(path)}`);
    if (offset + size > tar.length) throw new Error(`${clean}: archive is truncated`);
    entries.push({ path: clean, mode: readOctal(block, 100, 8), data: Buffer.from(tar.subarray(offset, offset + size)) });
    offset += Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
}

/** Extract a .tgz package into `target`, which must be empty or absent. */
export async function extractArchive(file, target) {
  const entries = readArchive(await readFile(file));
  for (const entry of entries) {
    const path = join(target, entry.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, entry.data, { mode: entry.mode & 0o111 ? 0o755 : 0o644, flag: "wx" });
  }
  return entries.length;
}

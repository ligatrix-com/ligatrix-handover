// The desk's working store: one JSON line per record, written atomically.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Replace a collection's file with `records`, never leaving it half-written. */
export async function writeCollection(dir, name, records) {
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${name}.jsonl`);
  const temp = `${path}.tmp`;
  await writeFile(temp, records.map((r) => `${JSON.stringify(r)}\n`).join(""));
  await rename(temp, path);
  return path;
}

/** Read a collection back; a missing collection is empty. */
export async function readCollection(dir, name) {
  let text;
  try {
    text = await readFile(join(dir, `${name}.jsonl`), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

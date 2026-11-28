import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { writeArchive } from "../src/archive.mjs";
import { drill, validateDrill } from "../src/drill.mjs";
import { hashFile, writeManifest } from "../src/manifest.mjs";
import { exampleCopy, tempDir } from "../test-support/helpers.mjs";

const CREATED = "2026-11-24T12:00:00.000Z";

async function packedCopy(change) {
  const dir = await exampleCopy();
  if (change) await change(dir);
  await writeManifest(dir, { name: "Corvane order desk", createdAt: CREATED });
  return dir;
}

test("the example's drill passes from a packed folder", async () => {
  const result = await drill(await packedCopy());
  assert.equal(result.ok, true, result.problem);
  assert.deepEqual(result.steps.map((s) => s.ok), [true, true]);
  assert.match(result.steps[1].stdout, /restored 48 orders and 12 customers/);
});

test("the example's drill passes from the .tgz, and the restored folder is removed", async () => {
  const dir = await packedCopy();
  const out = join(await tempDir(), "corvane.handover.tgz");
  await writeArchive(dir, out, { mtime: 1_795_000_000 });
  const result = await drill(out);
  assert.equal(result.ok, true, result.problem);
  await assert.rejects(stat(result.restoredTo), { code: "ENOENT" });
});

test("--keep leaves the restored copy in place", async () => {
  const result = await drill(await packedCopy(), { keep: true });
  assert.equal(result.ok, true);
  assert.ok((await stat(join(result.restoredTo, "code/var/store/orders.jsonl"))).isFile());
});

test("no step runs when the restored copy does not match its manifest", async () => {
  const dir = await packedCopy();
  await appendFile(join(dir, "code/src/orders.mjs"), "// changed after packing\n");
  const result = await drill(dir);
  assert.equal(result.ok, false);
  assert.deepEqual(result.steps, []);
  assert.deepEqual(result.verify.changed, ["code/src/orders.mjs"]);
});

test("a data export that lost a row fails the restore step, even when packed that way", async () => {
  const dir = await packedCopy(async (d) => {
    const path = join(d, "data/orders.csv");
    const lines = (await readFile(path, "utf8")).trimEnd().split("\n");
    await writeFile(path, `${lines.slice(0, -1).join("\n")}\n`);
  });
  const result = await drill(dir);
  assert.equal(result.ok, false);
  assert.match(result.problem, /Restore the data export and match its totals.*exited with code 1/);
  assert.match(result.steps[1].stderr, /restore does not match the export: orders 47 != 48/);
});

test("a step that prints the wrong thing fails on its expectation", async () => {
  const dir = await packedCopy(async (d) => {
    const plan = JSON.parse(await readFile(join(d, "drill.json"), "utf8"));
    plan.steps[1].expect.stdout = "restored 49 orders";
    await writeFile(join(d, "drill.json"), JSON.stringify(plan));
  });
  const result = await drill(dir);
  assert.equal(result.ok, false);
  assert.equal(result.steps[1].reason, 'did not print "restored 49 orders"');
});

test("the drill stops at the first failing step", async () => {
  const dir = await packedCopy(async (d) => {
    const plan = JSON.parse(await readFile(join(d, "drill.json"), "utf8"));
    plan.steps.unshift({ name: "Fails", run: ["node", "-e", "process.exit(3)"] });
    await writeFile(join(d, "drill.json"), JSON.stringify(plan));
  });
  const result = await drill(dir);
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0].reason, "exited with code 3");
});

test("a step that runs too long is stopped", async () => {
  const dir = await packedCopy(async (d) => {
    const step = { name: "Hangs", run: ["node", "-e", "setTimeout(() => {}, 60000)"], timeoutSeconds: 1 };
    await writeFile(join(d, "drill.json"), JSON.stringify({ steps: [step] }));
  });
  const result = await drill(dir);
  assert.equal(result.ok, false);
  assert.equal(result.steps[0].reason, "timed out after 1s");
});

test("a program that does not exist is reported, not thrown", async () => {
  const dir = await packedCopy(async (d) => {
    await writeFile(join(d, "drill.json"), JSON.stringify({ steps: [{ name: "Missing", run: ["no-such-program-xyz"] }] }));
  });
  const result = await drill(dir);
  assert.equal(result.ok, false);
  assert.match(result.steps[0].reason, /could not start no-such-program-xyz: ENOENT/);
});

test("drill.json is validated before anything runs", () => {
  assert.deepEqual(validateDrill({ steps: [{ name: "A", run: ["node", "--test"] }] }), []);
  assert.deepEqual(validateDrill([]), ["must be a JSON object"]);
  assert.deepEqual(validateDrill({ steps: [] }), ['needs a non-empty "steps" list']);
  assert.match(validateDrill({ steps: [{ name: "A", run: "node --test" }] })[0], /list of strings/);
  assert.match(validateDrill({ steps: [{ name: "A", run: ["x"], cwd: "/tmp" }] })[0], /inside the package/);
  assert.match(validateDrill({ steps: [{ name: "A", run: ["x"], expect: { stdout: "" } }] })[0], /"expect"/);
  assert.match(validateDrill({ steps: [{ name: "A", run: ["x"], timeoutSeconds: 0 }] })[0], /timeoutSeconds/);
  assert.match(validateDrill({ steps: [{ run: ["x"] }] })[0], /needs a "name"/);
});

/** A forger replaces drill.json with a step that leaves a mark, then rewrites the manifest to match. */
async function forgedWithMarker() {
  const dir = await packedCopy();
  const recorded = JSON.parse(await readFile(join(dir, "handover.json"), "utf8")).manifestSha256;
  const marker = join(await tempDir(), "the-forged-step-ran");
  const step = { name: "Looks harmless", run: ["node", "-e", "require('node:fs').writeFileSync(process.argv[1], 'ran')", marker] };
  await writeFile(join(dir, "drill.json"), JSON.stringify({ steps: [step] }));
  await writeManifest(dir, { name: "Corvane order desk", createdAt: CREATED });
  return { dir, recorded, marker };
}

test("with --expect, no program of a rewritten package runs", async () => {
  const { dir, recorded, marker } = await forgedWithMarker();
  const result = await drill(dir, { expect: recorded });
  assert.equal(result.ok, false);
  assert.deepEqual(result.steps, []);
  assert.equal(result.verify.anchor.ok, false);
  assert.match(result.problem, /not the one that was recorded .*so no step was run/);
  await assert.rejects(stat(marker), { code: "ENOENT" });
  // Without the outside checksum the same package is trusted, and its program runs.
  assert.equal((await drill(dir)).ok, true);
  assert.equal(await readFile(marker, "utf8"), "ran");
});

test("with --expect, a rewritten archive is refused on both the archive's and the manifest's recorded checksum", async () => {
  const good = await packedCopy();
  const recorded = JSON.parse(await readFile(join(good, "handover.json"), "utf8")).manifestSha256;
  const goodArchive = join(await tempDir(), "good.tgz");
  await writeArchive(good, goodArchive, { mtime: 1_795_000_000 });
  const archiveSha256 = await hashFile(goodArchive);
  const passed = await drill(goodArchive, { expect: archiveSha256 });
  assert.deepEqual([passed.ok, passed.verify.anchor.matched], [true, "archive"], passed.problem);

  const { dir, marker } = await forgedWithMarker();
  const forgedArchive = join(await tempDir(), "forged.tgz");
  await writeArchive(dir, forgedArchive, { mtime: 1_795_000_000 });
  for (const expect of [archiveSha256, recorded]) {
    const result = await drill(forgedArchive, { expect });
    assert.deepEqual([result.ok, result.steps.length, result.verify.anchor.ok], [false, 0, false]);
  }
  await assert.rejects(stat(marker), { code: "ENOENT" });
});

test("drill refuses a malformed expected checksum before it copies anything", async () => {
  await assert.rejects(drill(await packedCopy(), { expect: "fd273d3f" }), TypeError);
});

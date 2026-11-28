// The whole handover, end to end, on the example package:
// check it, pack it into one archive, verify the archive, run the restore
// drill from it, then change one byte of the data and watch verify refuse it.
//
// Runs in a temporary folder and exits 1 if any step does not do what it
// should, so CI runs it on every push.

import { appendFile, cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cli.mjs";

const example = fileURLToPath(new URL("../examples/corvane-order-desk", import.meta.url));
const work = await mkdtemp(join(tmpdir(), "handover-example-"));
const now = () => new Date("2026-11-24T12:00:00Z");
const io = { cwd: work, now, env: { ...process.env, NO_COLOR: "1" } };

async function step(args, expected) {
  process.stdout.write(`\n$ handover ${args.join(" ")}\n`);
  const code = await run(args, io);
  if (code !== expected) throw new Error(`"handover ${args.join(" ")}" exited ${code}, expected ${expected}`);
}

try {
  await cp(example, join(work, "corvane-order-desk"), { recursive: true });
  await step(["check", "corvane-order-desk"], 0);
  await step(["pack", "corvane-order-desk", "--out", "corvane-order-desk.handover.tgz"], 0);
  await step(["verify", "corvane-order-desk.handover.tgz"], 0);
  await step(["drill", "corvane-order-desk.handover.tgz"], 0);

  process.stdout.write("\n# Now change one order in the packed folder, as a careless edit would.\n");
  await appendFile(join(work, "corvane-order-desk", "data", "orders.csv"), "SO-99999,2026-11-25,C-0001,PAL-1200,1,4250,open\n");
  await step(["verify", "corvane-order-desk"], 1);

  process.stdout.write("\nEvery step did what it should.\n");
} catch (error) {
  process.stderr.write(`\nexample failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await rm(work, { recursive: true, force: true });
}

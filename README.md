# ligatrix-handover

Hand over a system: code, data, runbooks and a restore drill, every file checked by checksum.

![CI](https://github.com/ligatrix-com/ligatrix-handover/actions/workflows/ci.yml/badge.svg)

![A handover package and the commands that prove it](docs/handover.svg)

## Why

A company that pays for a custom system has one fear above the others: being locked in. If the people who built it walk
away, can the company still run it, change it and bring it back after a failure? Does it hold the code, the data, the
accounts and the knowledge, or does someone else still hold a key?

A handover usually answers with documents and a promise. This tool answers with proof:

- **Complete.** The package is refused while any document has an empty section, a placeholder, an unticked item or a
  dependency without a licence, or while the code, the data export or the restore drill is missing.
- **Untouched.** Every file carries a SHA-256 checksum, and the manifest's own checksum is recorded beside it. One changed
  byte, one missing file or one extra file is named. A deliberate rewrite of the files and both records together is refused
  too, once the archive's checksum is written down outside the package, in the contract or the ticket, and checked with
  `--expect`.
- **Restorable.** The drill restores the package into an empty folder and runs the steps that bring the system back: its
  own tests, the data restore, the totals compared with the export. It passes only if every step does.

The receiving team does not need this tool to check the package: `sha256sum` on the archive, compared with the checksum in
the contract, shows it is the package that was recorded, `tar -xzf` opens it, and `sha256sum --check MANIFEST.sha256`
checks every file in it.

## Quick start

Node.js 20 or later; nothing to install.

```sh
git clone https://github.com/ligatrix-com/ligatrix-handover.git && cd ligatrix-handover
npm test
npm run example
```

`npm run example` checks the example package, packs it into one archive, verifies the archive, runs its restore drill,
then changes one order in the data and shows verify refusing it. It exits 1 if any step does not do what it should.

## What a client receives

| Part | What it gives the new owner |
| --- | --- |
| `HANDOVER.md` | The page to read first: what the system does, who handed it to whom and when, where it lives, what support continues, both sides' sign-off. |
| `code/` | The complete source, with its tests. |
| `data/` | The data export, with the counts and totals it must restore to. |
| `docs/architecture.md` | The parts of the system and how they fit: components, storage, integrations, environments, security, known limitations. |
| `docs/runbook.md` | Command by command: start, deploy and roll back, back up, restore, rotate keys, daily checks, escalation. |
| `docs/access-transfer.md` | Every account moved to the client and confirmed: repository, hosting, domains, secrets, admin users, outside services. |
| `docs/dependencies.md` | Every library and hosted service, with its version and licence. |
| `docs/decisions/` | Numbered decision records: why the system is built the way it is. |
| `checklists/handover-checklist.md` | What was verified, item by item. |
| `drill.json` | The restore drill: the steps that bring the system back from the package. |
| `MANIFEST.sha256` | A SHA-256 for every file, in `sha256sum` format. |
| `handover.json` | The package record: name, date, file count, size, and the checksum of the manifest. |

## Usage

### `handover init <dir> --name "<System name>"`

Writes the skeleton. Every value the sending team must supply is marked `<fill in: …>`, and `drill.json` starts with no
steps, so nothing can be forgotten silently. Existing files are never overwritten unless `--force` is given.

### `handover check <dir> [--json]`

The gate before packing. Exits 1 with every problem, by file and line:

```text
$ handover check my-handover
✗ my-handover is not ready for handover: 66 problems

  HANDOVER.md
      8  unfilled placeholder <fill in: what the system does, who uses it and what would…>
     ...
  code/
      -  folder is missing or empty (the delivered source)

  data/
      -  folder is missing or empty (the data export)

  drill.json
      -  needs a non-empty "steps" list
```

It refuses a missing or empty document, an empty section, a placeholder anywhere (`TODO`, `TBD`, `FIXME`,
`<fill in …>`, code blocks included), an unticked `- [ ]` item, a dependency row with no licence, a decision record
without `Status`, `Context`, `Decision` and `Consequences`, an empty `code/` or `data/`, and a drill that is missing or
malformed.

### `handover pack <dir> [--out <file.tgz>] [--name "<System name>"] [--json]`

Runs `check` and refuses a package that is not ready. Then writes `MANIFEST.sha256` and `handover.json` into the folder
and, with `--out`, the whole package as one `.tgz`:

```text
$ handover pack corvane-order-desk --out corvane-order-desk.handover.tgz
✓ Packed Corvane order desk: 18 files, 22.7 KB
  manifest  corvane-order-desk/MANIFEST.sha256 (sha256 9cbc4e79f9ae…)
  record    corvane-order-desk/handover.json
  archive   corvane-order-desk.handover.tgz, 9.7 KB (sha256 fd273d3f1566f6d1fe0ba4a2a0dad58be902a6bbe913a881fca7b7139cf7fcc9)
```

The archive is deterministic: the same folder packed at the same time gives the same bytes. `npm run example` packs the
example at a fixed time and, on Node.js 22, prints the checksum above.

**Keep the checksum outside the package.** Write the archive's SHA-256, which `pack` prints in full, into the contract,
the ticket or a second system the receiving team controls, and give it to `verify --expect` and `drill --expect`. For a
package handed over as a folder, record the manifest's checksum instead: `sha256sum MANIFEST.sha256`, or
`record.manifestSha256` in `pack --json` (the line above shortens it). The manifest's checksum pins the contents of every
file it lists; only the archive's pins every byte, including the name and date in `handover.json`. The checksum inside
`handover.json` cannot stand in for either: it sits in the same folder as the files, so whoever rewrites the files can
rewrite it too.

### `handover verify <dir | file.tgz> [--expect <sha256>] [--json]`

Rechecks every file against the manifest, and the manifest against `handover.json`:

```text
$ handover verify corvane-order-desk.handover.tgz
✓ corvane-order-desk.handover.tgz: all 18 files match their checksums (manifest sha256 9cbc4e79f9ae…)

$ handover verify corvane-order-desk
✗ corvane-order-desk does not match its manifest: 1 problem
  changed  data/orders.csv
```

On its own, that catches damage and partial edits: a changed or lost file, a manifest edited by hand. It cannot catch a
deliberate rewrite, where someone changes the data, puts the new checksums in `MANIFEST.sha256` and `handover.json`, and
the folder agrees with itself again. `--expect` catches it. It takes the archive's or the manifest's SHA-256, as recorded
outside the package, compares it with the bytes on disk and fails on any difference:

```text
$ handover verify corvane-order-desk.handover.tgz --expect fd273d3f1566f6d1fe0ba4a2a0dad58be902a6bbe913a881fca7b7139cf7fcc9
✓ corvane-order-desk.handover.tgz: all 18 files match their checksums, and the archive checksum is the one expected (sha256 fd273d3f1566…)

$ handover verify corvane-order-desk
✓ corvane-order-desk: all 18 files match their checksums (manifest sha256 0160a93766d1…)

$ handover verify corvane-order-desk --expect 9cbc4e79f9ae97810cfee4e95215d7fb9827563632f1ab36eb20eaa2d0c3d672
✗ corvane-order-desk is not the package that was recorded: 1 problem
  problem  expected sha256 9cbc4e79f9ae…, but the manifest's is 0160a93766d1…
```

The second and third commands ran on a folder whose orders, manifest and record were all rewritten: plain `verify`
passes it, and `--expect` refuses it.

### `handover drill <dir | file.tgz> [--expect <sha256>] [--keep] [--json]`

Copies or extracts the package into a fresh, empty folder, verifies every file there, then runs each step of
`drill.json` in order and stops at the first that fails. No step runs if the restored copy does not match its manifest,
or, with `--expect`, if the package is not the one whose checksum was recorded.

**A drill runs the programs the package names**, with your rights and your environment. Drill only a package you would
run yourself, from a sender you trust, and pass `--expect` so that nothing runs from a package rewritten after it was
recorded; otherwise, drill it on a throwaway machine.

```json
{
  "steps": [
    { "name": "Run the system's own tests", "cwd": "code", "run": ["node", "--test"] },
    {
      "name": "Restore the data export and match its totals",
      "cwd": "code",
      "run": ["node", "scripts/restore.mjs", "../data", "var/store"],
      "expect": { "stdout": "matches the export" }
    }
  ]
}
```

```text
$ handover drill corvane-order-desk.handover.tgz
Restore drill: corvane-order-desk.handover.tgz
  ✓ Run the system's own tests (136 ms)
  ✓ Restore the data export and match its totals (59 ms)

Drill passed: restored into a clean folder, 18 files verified, 2 steps passed.
```

```text
$ handover drill corvane-order-desk --expect 9cbc4e79f9ae97810cfee4e95215d7fb9827563632f1ab36eb20eaa2d0c3d672
Restore drill: corvane-order-desk
  ✗ package is not the one that was recorded
      expected sha256 9cbc4e79f9ae…, but the manifest's is 0160a93766d1…

Drill failed: the package is not the one that was recorded (its checksum is not the expected one), so no step was run
```

A step is a program and its arguments, run without a shell (`node` is the Node.js running the drill). It fails on a
non-zero exit, on a timeout (`timeoutSeconds`, 120 by default), or when it does not print its `expect.stdout`. `--keep`
leaves the restored folder in place for inspection.

### `handover deps <package.json> [--production]` and `handover report <dir> [--json]`

`deps` prints the table `docs/dependencies.md` expects, with versions from the lockfile and licences from the installed
packages; a licence it cannot read is written `check`, which `handover check` refuses until a person confirms it.
`report` prints how much of each part of the package is filled in.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success: the package is ready, packed, verified or drilled |
| `1` | The package or the input has problems |
| `2` | Wrong usage: unknown command or option, missing argument |

Colour is used only on a terminal; `NO_COLOR` turns it off and `FORCE_COLOR=1` turns it on in a pipe.

### From code

```js
import { checkBundle, writeManifest, verify, drill } from "@ligatrix/handover";

const ready = await checkBundle("handover");
if (ready.ok) await writeManifest("handover", { name: "Order desk", createdAt: new Date().toISOString() });
const { ok, changed, missing, added, anchor } = await verify("handover", { expect: checksumFromTheContract });
const result = await drill("handover", { expect: checksumFromTheContract });
```

Types are in `src/index.d.ts`.

## The example

[`examples/corvane-order-desk/`](examples/corvane-order-desk/) is a complete package for the order desk of Corvane Supply
Co., a fictional distributor used in this demo. Its `code/` is a small working service with its own tests: a CSV reader,
order rules in integer cents, a file store with atomic writes, and a restore script that rebuilds the store from the
export and refuses any difference from the totals the export recorded. Its `data/` holds 48 orders and 12 customers,
all invented. Its documents pass `handover check`, and its drill passes from the archive.

## Design notes

- **The manifest is `sha256sum`'s format.** The client can check the package with standard tools and without this one,
  and so can anyone they hand it to later.
- **Two checksums, kept in two places.** `handover.json` records the manifest's checksum, which catches an accidental or
  partial edit, such as a manifest edited by hand to hide a removed file. It cannot catch a deliberate rewrite of the
  files, the manifest and `handover.json` together, because all three sit in one folder and whoever can write one can
  write the others. That takes a checksum kept outside the package, in the contract, the ticket or a second system:
  `--expect` compares it with the bytes of the archive or of `MANIFEST.sha256`, never with the value in `handover.json`.
  The archive's checksum pins every byte of the package; the manifest's pins every listed file, but not the name, date
  and size written in `handover.json`.
- **A plain tar archive, written by hand.** About 150 lines write and read POSIX ustar with gzip from Node.js's own
  `zlib`. Reading refuses links, special entries, paths that leave the target, bad header checksums and a cut archive,
  so a package cannot write outside the folder it is restored into.
- **No shell in the drill.** Each step is a program and a list of arguments, so what `drill.json` says is exactly what
  runs, with no quoting rules and no expansion.
- **The drill restores before it runs.** It never runs in the folder it was given: a step that only passes on the
  machine that built the package is the failure the drill exists to find.
- **Strict `check`, forgiving `report`.** `check` is the gate at handover; `report` shows progress on the way there. Both
  read the same analysis, so they never disagree.

## Testing

```sh
npm test
npm run lint
```

135 tests on `node:test`: each way a package can fail `check` (a copy of the example broken in exactly one place), the
manifest against changed, missing, added and symbolic-linked files and an edited manifest, a full rewrite of data, manifest
and record that plain `verify` passes and `--expect` refuses (on a folder, on a repacked archive and before a drill runs
anything), what each of the two outside checksums pins, the archive against standard
`tar`, path escapes, links, corrupted headers and truncation, the drill passing from a folder and from an archive and
failing on a changed file, a lost row, a wrong output, a non-zero exit, a timeout and a missing program, and the CLI
in-process and as a real process. CI runs the tests, the lint and `npm run example` on Node.js 20 and 22.

## Part of six

One example company, Corvane Supply Co., runs through six systems that work together:
[handover](https://github.com/ligatrix-com/ligatrix-handover) ·
[ledger](https://github.com/ligatrix-com/ligatrix-ledger) ·
[invoicing](https://github.com/ligatrix-com/ligatrix-invoicing) ·
[portal](https://github.com/ligatrix-com/ligatrix-portal) ·
[integrations](https://github.com/ligatrix-com/ligatrix-integrations) ·
[infra](https://github.com/ligatrix-com/ligatrix-infra).

## Versioning and support

Releases follow [Semantic Versioning](https://semver.org). While the version is 0.x, a minor release may change the
command-line output or the programmatic API; every change is listed in the [changelog](CHANGELOG.md). The package format
is versioned on its own (`"format": "ligatrix-handover/1"` in `handover.json`), and a package written by any 0.x release
verifies with every later one. The latest 0.2.x release is supported; report security problems as described in
[SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE), Copyright (c) 2026 Ligatrix LLC.

---
Built and maintained by the [Ligatrix](https://ligatrix.com) team. We build systems like this for companies: [book a call](https://ligatrix.com/contact/sales).

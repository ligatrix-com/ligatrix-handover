# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-11-28

A package can now be checked against the checksum written in the contract, so a rewrite of the whole package is refused,
not only an accidental edit.

### Added

- `verify --expect <sha256>` and `drill --expect <sha256>`: the archive's or the manifest's SHA-256, as recorded outside
  the package, compared with the bytes on disk. Either command fails on any difference, and the drill checks it before
  it reads `drill.json`, so no program of a rewritten package runs. The same option is `expect` in `verify()` and
  `drill()`, whose results now carry `anchor` (which checksum matched, if any). `parseSha256` is exported.
- Tests that replay a full rewrite of data, manifest and `handover.json` with this package's own functions, on a folder
  and on a repacked archive, and show plain `verify` passing it and `--expect` refusing it.

### Changed

- The README, `verify --help` and `drill --help` say exactly what is caught without `--expect` (damage and partial edits)
  and what needs it (a deliberate rewrite), and where to keep the checksum.
- The README, `drill --help` and SECURITY.md warn that a drill runs the programs the package names: drill only a package
  you would run yourself, or on a throwaway machine.
- The manifest's checksum is taken over its bytes on disk.
- The README links the other five systems the example company runs through.

The package format is unchanged (`ligatrix-handover/1`): packages written by 0.1.x verify with 0.2.0.

## [0.1.1] - 2026-11-28

### Changed

- The function that writes `MANIFEST.sha256` and `handover.json` is now `writeManifest`, and `pack` reports
  "Packed" rather than its earlier wording; output and documentation use the same words throughout.
- The README states the versioning and support policy.

## [0.1.0] - 2026-11-28

### Added

- `handover pack`: refuses a package that does not pass `check`, then writes `MANIFEST.sha256` (a SHA-256 for every
  file, in `sha256sum` format) and `handover.json` (the package record, with the manifest's own checksum); `--out`
  writes the whole package as one deterministic `.tgz`.
- `handover verify`: rechecks a packed folder or archive and names every changed, missing or added file, and an edited
  manifest.
- `handover drill`: restores a package into an empty folder, verifies it there and runs the steps in `drill.json`
  (no shell, per-step timeout, expected output); stops at the first failure.
- `check` now requires the delivered source in `code/`, the data export in `data/` and a valid `drill.json`.
- A ustar reader and writer that refuses links, special entries, unsafe paths, bad header checksums and truncation.
- `examples/corvane-order-desk`: a complete package for a fictional order desk, with working code, its tests, an
  invented data export and a drill that restores it and matches its totals.
- `npm run example`: the whole handover end to end, run in CI.
- Carried over from the handover documents tool: `init`, `check`, `deps`, `report`, the Markdown reader and the
  programmatic API, with hand-written types.

[0.2.0]: https://github.com/ligatrix-com/ligatrix-handover/releases/tag/v0.2.0
[0.1.1]: https://github.com/ligatrix-com/ligatrix-handover/releases/tag/v0.1.1
[0.1.0]: https://github.com/ligatrix-com/ligatrix-handover/releases/tag/v0.1.0

# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[0.1.1]: https://github.com/ligatrix-com/ligatrix-handover/releases/tag/v0.1.1
[0.1.0]: https://github.com/ligatrix-com/ligatrix-handover/releases/tag/v0.1.0

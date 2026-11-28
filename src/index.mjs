// Programmatic entry point, for teams that want the checks inside their own
// scripts or CI rather than through the CLI.

export { REQUIRED_FILES, DECISION_SECTIONS, PAYLOAD_DIRS } from "./bundle.mjs";
export { MANIFEST_FILE, RECORD_FILE, writeManifest, verify, parseSha256, buildManifest, formatManifest, parseManifest, sha256 } from "./manifest.mjs";
export { writeArchive, readArchive, extractArchive } from "./archive.mjs";
export { DRILL_FILE, drill, validateDrill } from "./drill.mjs";
export { checkBundle, analyse } from "./check.mjs";
export { listDependencies, toMarkdown, normaliseLicence } from "./deps.mjs";
export { readiness } from "./report.mjs";
export { skeleton } from "./templates.mjs";
export { run, EXIT } from "./cli.mjs";

export interface RequiredFile {
  readonly path: string;
  readonly label: string;
}

export declare const REQUIRED_FILES: readonly RequiredFile[];
export declare const DECISION_SECTIONS: readonly string[];
/** Folders that carry the system itself: "code" and "data". */
export declare const PAYLOAD_DIRS: readonly string[];

export type ProblemCode =
  | "not-a-directory"
  | "missing-file"
  | "empty-file"
  | "missing-title"
  | "empty-section"
  | "placeholder"
  | "unticked"
  | "no-dependency-table"
  | "empty-table"
  | "missing-licence"
  | "decision-name"
  | "decision-section"
  | "missing-code"
  | "missing-data"
  | "missing-drill"
  | "drill";

export interface Problem {
  /** Path relative to the bundle, with `/` separators. */
  file: string;
  /** 1-based line, or 0 when the problem concerns the whole file. */
  line: number;
  code: ProblemCode;
  message: string;
}

export interface Section {
  level: number;
  title: string;
  line: number;
  endLine: number;
  empty: boolean;
}

export interface Analysis {
  sections: Section[];
  tasks: { done: boolean; text: string; line: number }[];
  tables: { line: number; headers: string[]; rows: { line: number; cells: string[] }[] }[];
  placeholders: { line: number; name: string; text: string }[];
}

export interface CheckResult {
  dir: string;
  ok: boolean;
  problems: Problem[];
  documents: Map<string, Analysis>;
}

export declare function checkBundle(dir: string): Promise<CheckResult>;
export declare function analyse(text: string): Analysis;

export interface ReadinessPart {
  label: string;
  files: string[];
  done: number;
  total: number;
  percent: number;
  missing: boolean;
}

export interface Readiness {
  dir: string;
  ready: boolean;
  problems: number;
  parts: ReadinessPart[];
  overall: number;
}

export declare function readiness(dir: string): Promise<Readiness>;

export interface DependencyRow {
  name: string;
  kind: "runtime" | "optional" | "peer" | "development";
  version: string;
  source: "lockfile" | "installed" | "package.json";
  /** The declared licence, or "check" when it could not be read. */
  licence: string;
}

export declare function listDependencies(
  path: string,
  options?: { production?: boolean },
): Promise<{ manifest: string; name: string | undefined; rows: DependencyRow[] }>;
export declare function toMarkdown(rows: DependencyRow[]): string;
export declare function normaliseLicence(pkg: unknown): string | undefined;

export declare function skeleton(options: { name: string; date: string }): Record<string, string>;

export declare const EXIT: Readonly<{ OK: 0; FAILED: 1; USAGE: 2 }>;

export interface RunIO {
  stdout?: { write(text: string): unknown; isTTY?: boolean };
  stderr?: { write(text: string): unknown };
  cwd?: string;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

export declare function run(argv: string[], io?: RunIO): Promise<number>;

// Packing and verifying

export declare const MANIFEST_FILE: "MANIFEST.sha256";
export declare const RECORD_FILE: "handover.json";

export interface ManifestEntry {
  /** Path relative to the package, with `/` separators. */
  path: string;
  size: number;
  sha256: string;
}

export interface PackageRecord {
  format: "ligatrix-handover/1";
  name: string;
  /** ISO 8601 time the package was packed. */
  createdAt: string;
  files: number;
  bytes: number;
  /** SHA-256 of MANIFEST.sha256 itself. */
  manifestSha256: string;
}

/** The comparison with a checksum recorded outside the package (`expect`). */
export interface AnchorResult {
  ok: boolean;
  /** The SHA-256 recorded outside the package, lowercased. */
  expected: string;
  /** Which checksum matched it, or null when none did. */
  matched: "archive" | "manifest" | null;
  /** SHA-256 of MANIFEST.sha256's bytes on disk, or null when it is missing. */
  manifestSha256: string | null;
  /** SHA-256 of the archive the package came in, when it came as one. */
  archiveSha256: string | null;
}

export interface VerifyResult {
  ok: boolean;
  record: PackageRecord | null;
  /** Null unless `expect` was given. */
  anchor: AnchorResult | null;
  checked: number;
  changed: string[];
  missing: string[];
  added: string[];
  problems: string[];
}

export declare function sha256(data: string | Uint8Array): string;
export declare function buildManifest(dir: string): Promise<ManifestEntry[]>;
export declare function formatManifest(entries: ManifestEntry[]): string;
export declare function parseManifest(text: string): {
  entries: { path: string; sha256: string }[];
  problems: { line: number; message: string }[];
};
export declare function writeManifest(dir: string, options: { name: string; createdAt: string }): Promise<PackageRecord>;
/** Lowercase a SHA-256 copied from outside the package; throws a TypeError unless it is 64 hex digits. */
export declare function parseSha256(value: unknown): string;
/**
 * Check every file against the manifest. Without `expect`, a deliberate rewrite of the files, the manifest and
 * handover.json together passes; with `expect` (the archive's or the manifest's SHA-256, recorded outside the
 * package) it fails.
 */
export declare function verify(
  dir: string,
  options?: { expect?: string; archiveSha256?: string | null },
): Promise<VerifyResult>;

// One-file archive (.tgz, ustar)

export declare function writeArchive(dir: string, out: string, options: { mtime: number }): Promise<number>;
export declare function readArchive(buffer: Uint8Array): { path: string; mode: number; data: Buffer }[];
export declare function extractArchive(file: string, target: string): Promise<number>;

// Restore drill

export declare const DRILL_FILE: "drill.json";

export interface DrillStep {
  name: string;
  /** A program and its arguments, run without a shell. "node" runs the current Node.js. */
  run: string[];
  /** Folder inside the package to run in; the package root by default. */
  cwd?: string;
  /** Text the step must print on stdout. */
  expect?: { stdout: string };
  /** Default 120, at most 3600. */
  timeoutSeconds?: number;
}

export interface StepResult {
  name: string;
  run: string;
  ok: boolean;
  reason: string | null;
  ms: number;
  stdout: string;
  stderr: string;
}

export interface DrillResult {
  ok: boolean;
  restoredTo: string;
  kept: boolean;
  verify: VerifyResult | null;
  steps: StepResult[];
  problem: string | null;
}

export declare function validateDrill(drill: unknown): string[];
export declare function drill(
  source: string,
  options?: { keep?: boolean; expect?: string; onStep?: (result: StepResult) => void },
): Promise<DrillResult>;

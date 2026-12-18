import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export type LegacyRootCategory =
  | "approved-candidate"
  | "historical"
  | "log-source"
  | "temporary"
  | "desktop-source"
  | "unknown"
  | "denied";

export interface LegacyMappingConfig {
  legacyMetadataSnapshot: string;
  rootMappings: [];
  defaultRootPolicy: "deny";
  contentAccessEnabled: false;
  returnRawPaths: false;
  allowUnavailableRecords: false;
}

export interface LegacySourceClassification {
  rootAlias: string;
  sourceRootClass: string;
  category: LegacyRootCategory;
  extension: string;
  relativePath: string;
}

export interface LegacyNormalizedRecord {
  logicalId: string;
  sourcePathHash: string;
  sourceRootClass: string;
  contentType: string;
  metadataStatus: "valid" | "invalid";
  sourceAvailable: false;
  rootCategory: LegacyRootCategory;
  rootAlias: string;
  extension: string;
  denialReasons: string[];
}

export interface LegacyRecordValidation {
  valid: boolean;
  missingFields: string[];
  normalized?: LegacyNormalizedRecord;
}

export interface LegacyMetadataStats {
  totalRecords: number;
  validRecords: number;
  invalidRecords: number;
  duplicateLogicalIds: number;
  duplicateSourcePathHashes: number;
  byHistoricalRoot: Record<string, number>;
  byExtension: Record<string, number>;
  bySourceCategory: Record<LegacyRootCategory, number>;
  unavailableRoots: number;
  temporaryPathRecords: number;
  logSourceRecords: number;
  missingRequiredFields: number;
  deniedByDefaultPolicy: number;
  limitedExamples: LegacyNormalizedRecord[];
}

export class LegacyMetadataError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

const configSchema = z.object({
  legacyMetadataSnapshot: z.string().min(1),
  rootMappings: z.array(z.never()).length(0),
  defaultRootPolicy: z.literal("deny"),
  contentAccessEnabled: z.literal(false),
  returnRawPaths: z.literal(false),
  allowUnavailableRecords: z.literal(false)
}).strict();

const rootCategoryKeys: LegacyRootCategory[] = [
  "approved-candidate",
  "historical",
  "log-source",
  "temporary",
  "desktop-source",
  "unknown",
  "denied"
];

const historicalRoots = [
  { prefix: "/Volumes/PRIMARY_SLM/SLM_CLEAN_TEXT", rootAlias: "primary-clean-text", sourceRootClass: "primary-slm", category: "approved-candidate" as const },
  { prefix: "/Volumes/PRIMARY_SLM/SLM_DataLake_Raw_v1", rootAlias: "primary-raw-v1", sourceRootClass: "primary-slm-raw", category: "historical" as const },
  { prefix: "/Volumes/PRIMARY_SLM/SLM_LOGS", rootAlias: "primary-logs", sourceRootClass: "primary-slm-logs", category: "log-source" as const },
  { prefix: "/tmp", rootAlias: "temporary", sourceRootClass: "temporary", category: "temporary" as const },
  { prefix: "/private/tmp", rootAlias: "temporary", sourceRootClass: "temporary", category: "temporary" as const },
  { prefix: "/Users/example/Desktop", rootAlias: "desktop-source", sourceRootClass: "desktop", category: "desktop-source" as const },
  { prefix: "/Users/example-legacy/Desktop", rootAlias: "desktop-source", sourceRootClass: "desktop", category: "desktop-source" as const },
  { prefix: "/Users/example-legacy/SLM", rootAlias: "legacy-user-slm", sourceRootClass: "legacy-user-slm", category: "historical" as const }
];

const deniedPrefixes = [
  "/etc",
  "/var",
  "/private",
  "/Users/example/.ssh",
  "/Users/example/.aws",
  "/Users/example/Library/Keychains",
  "/Users/example-legacy/.ssh",
  "/Users/example-legacy/.aws",
  "/Users/example-legacy/Library/Keychains"
];

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function countIn(record: Record<string, number>, key: string): void {
  record[key] = (record[key] ?? 0) + 1;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedRelative(rawPath: string, prefix: string): string {
  const relative = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length).replace(/^\/+/, "") : rawPath;
  return relative.replace(/\\/g, "/").replace(/^\/+/, "");
}

function inferContentType(extension: string): string {
  if (["txt", "md", "json", "jsonl", "html", "csv"].includes(extension)) return "text";
  if (extension === "pdf") return "pdf";
  if (["docx", "pages", "pptx", "key", "xlsx", "numbers"].includes(extension)) return "document";
  return "unknown";
}

export function loadLegacyMappingConfig(configPath: string, projectRoot = process.cwd()): LegacyMappingConfig {
  const absolutePath = path.isAbsolute(configPath) ? configPath : path.join(projectRoot, configPath);
  if (!fs.existsSync(absolutePath)) {
    throw new LegacyMetadataError("LEGACY_CONFIG_MISSING", "Legacy mapping config is missing");
  }
  const parsed = JSON.parse(fs.readFileSync(absolutePath, "utf8")) as unknown;
  return configSchema.parse(parsed) as LegacyMappingConfig;
}

export function resolveSnapshotPath(config: LegacyMappingConfig, projectRoot = process.cwd()): string {
  const snapshotPath = path.isAbsolute(config.legacyMetadataSnapshot)
    ? config.legacyMetadataSnapshot
    : path.join(projectRoot, config.legacyMetadataSnapshot);
  if (!fs.existsSync(snapshotPath)) {
    throw new LegacyMetadataError("LEGACY_SNAPSHOT_MISSING", "Legacy metadata snapshot is missing");
  }
  return snapshotPath;
}

export function classifyLegacySourcePath(rawPath: string): LegacySourceClassification {
  const extension = path.extname(rawPath).replace(/^\./, "").toLowerCase() || "none";

  if (!path.posix.isAbsolute(rawPath) && !rawPath.startsWith("file:")) {
    return {
      rootAlias: "relative",
      sourceRootClass: "relative-legacy",
      category: "historical",
      extension,
      relativePath: rawPath.replace(/\\/g, "/").replace(/^\/+/, "")
    };
  }

  if (rawPath.startsWith("file:")) {
    return {
      rootAlias: "file-uri",
      sourceRootClass: "file-uri",
      category: "denied",
      extension,
      relativePath: ""
    };
  }

  for (const prefix of deniedPrefixes) {
    if (rawPath === prefix || rawPath.startsWith(`${prefix}/`)) {
      return {
        rootAlias: "denied",
        sourceRootClass: "denied",
        category: "denied",
        extension,
        relativePath: ""
      };
    }
  }

  for (const root of historicalRoots) {
    if (rawPath === root.prefix || rawPath.startsWith(`${root.prefix}/`)) {
      return {
        rootAlias: root.rootAlias,
        sourceRootClass: root.sourceRootClass,
        category: root.category,
        extension,
        relativePath: normalizedRelative(rawPath, root.prefix)
      };
    }
  }

  return {
    rootAlias: "unknown",
    sourceRootClass: "unknown",
    category: "unknown",
    extension,
    relativePath: ""
  };
}

export function normalizeLegacyMetadataRecord(record: unknown): LegacyRecordValidation {
  if (!isObject(record)) {
    return { valid: false, missingFields: ["file"] };
  }

  const file = record.file;
  const missingFields = typeof file === "string" && file.trim().length > 0 ? [] : ["file"];
  if (missingFields.length > 0) {
    return { valid: false, missingFields };
  }

  const sourcePath = (file as string).trim();
  const sourcePathHash = sha256(sourcePath);
  const classification = classifyLegacySourcePath(sourcePath);
  const mode = typeof record.mode === "string" ? record.mode : "unknown-mode";
  const chunk = typeof record.chunk === "number" || typeof record.chunk === "string" ? String(record.chunk) : "unknown-chunk";
  const logicalHash = sha256(["legacy-documents", sourcePathHash, mode, chunk].join("\0")).slice(0, 40);
  const denialReasons = ["DEFAULT_POLICY_DENY", "SOURCE_UNAVAILABLE"];

  if (classification.category === "temporary") denialReasons.push("TEMPORARY_SOURCE_DENIED");
  if (classification.category === "log-source") denialReasons.push("LOG_SOURCE_DENIED");
  if (classification.category === "unknown") denialReasons.push("UNKNOWN_ROOT_DENIED");
  if (classification.category === "denied") denialReasons.push("DENIED_ROOT");

  return {
    valid: true,
    missingFields: [],
    normalized: {
      logicalId: `rook://legacy-documents/${logicalHash}`,
      sourcePathHash,
      sourceRootClass: classification.sourceRootClass,
      contentType: inferContentType(classification.extension),
      metadataStatus: "valid",
      sourceAvailable: false,
      rootCategory: classification.category,
      rootAlias: classification.rootAlias,
      extension: classification.extension,
      denialReasons
    }
  };
}

export async function* streamJsonArrayObjects(filePath: string): AsyncGenerator<unknown> {
  if (!fs.existsSync(filePath)) {
    throw new LegacyMetadataError("LEGACY_SNAPSHOT_MISSING", "Legacy metadata snapshot is missing");
  }

  const stream = fs.createReadStream(filePath, { encoding: "utf8", highWaterMark: 1024 * 1024 });
  let started = false;
  let finished = false;
  let depth = 0;
  let inString = false;
  let escape = false;
  let objectBuffer = "";

  for await (const chunk of stream) {
    for (const char of chunk) {
      if (!started) {
        if (/\s/.test(char)) continue;
        if (char !== "[") throw new LegacyMetadataError("LEGACY_METADATA_MALFORMED", "Expected top-level JSON array");
        started = true;
        continue;
      }

      if (finished) {
        if (!/\s/.test(char)) throw new LegacyMetadataError("LEGACY_METADATA_MALFORMED", "Unexpected content after array");
        continue;
      }

      if (depth === 0) {
        if (/\s/.test(char) || char === ",") continue;
        if (char === "]") {
          finished = true;
          continue;
        }
        if (char !== "{") throw new LegacyMetadataError("LEGACY_METADATA_MALFORMED", "Expected JSON object in array");
      }

      objectBuffer += char;

      if (escape) {
        escape = false;
        continue;
      }
      if (char === "\\" && inString) {
        escape = true;
        continue;
      }
      if (char === "\"") {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;

      if (depth === 0 && objectBuffer.length > 0) {
        try {
          yield JSON.parse(objectBuffer) as unknown;
        } catch {
          throw new LegacyMetadataError("LEGACY_METADATA_MALFORMED", "Metadata record is malformed JSON");
        } finally {
          objectBuffer = "";
        }
      }
    }
  }

  if (!started || !finished || depth !== 0 || objectBuffer.length > 0 || inString) {
    throw new LegacyMetadataError("LEGACY_METADATA_MALFORMED", "Metadata array is incomplete or malformed");
  }
}

export async function analyzeLegacyMetadata(configPath: string, projectRoot = process.cwd()): Promise<LegacyMetadataStats> {
  const config = loadLegacyMappingConfig(configPath, projectRoot);
  const snapshotPath = resolveSnapshotPath(config, projectRoot);
  const stats: LegacyMetadataStats = {
    totalRecords: 0,
    validRecords: 0,
    invalidRecords: 0,
    duplicateLogicalIds: 0,
    duplicateSourcePathHashes: 0,
    byHistoricalRoot: {},
    byExtension: {},
    bySourceCategory: Object.fromEntries(rootCategoryKeys.map((key) => [key, 0])) as Record<LegacyRootCategory, number>,
    unavailableRoots: 0,
    temporaryPathRecords: 0,
    logSourceRecords: 0,
    missingRequiredFields: 0,
    deniedByDefaultPolicy: 0,
    limitedExamples: []
  };
  const logicalIds = new Set<string>();
  const duplicateLogicalIds = new Set<string>();
  const pathHashes = new Set<string>();
  const duplicatePathHashes = new Set<string>();

  for await (const record of streamJsonArrayObjects(snapshotPath)) {
    stats.totalRecords += 1;
    const validation = normalizeLegacyMetadataRecord(record);
    if (!validation.valid || !validation.normalized) {
      stats.invalidRecords += 1;
      stats.missingRequiredFields += validation.missingFields.length > 0 ? 1 : 0;
      continue;
    }

    const normalized = validation.normalized;
    stats.validRecords += 1;
    countIn(stats.byHistoricalRoot, normalized.rootAlias);
    countIn(stats.byExtension, normalized.extension);
    stats.bySourceCategory[normalized.rootCategory] += 1;
    stats.unavailableRoots += normalized.sourceAvailable ? 0 : 1;
    stats.temporaryPathRecords += normalized.rootCategory === "temporary" ? 1 : 0;
    stats.logSourceRecords += normalized.rootCategory === "log-source" ? 1 : 0;
    stats.deniedByDefaultPolicy += normalized.denialReasons.includes("DEFAULT_POLICY_DENY") ? 1 : 0;

    if (logicalIds.has(normalized.logicalId)) duplicateLogicalIds.add(normalized.logicalId);
    logicalIds.add(normalized.logicalId);
    if (pathHashes.has(normalized.sourcePathHash)) duplicatePathHashes.add(normalized.sourcePathHash);
    pathHashes.add(normalized.sourcePathHash);

    if (stats.limitedExamples.length < 3) {
      stats.limitedExamples.push(normalized);
    }
  }

  stats.duplicateLogicalIds = duplicateLogicalIds.size;
  stats.duplicateSourcePathHashes = duplicatePathHashes.size;
  return stats;
}

export async function resolveLegacyLogicalId(configPath: string, logicalId: string, projectRoot = process.cwd()): Promise<LegacyNormalizedRecord | undefined> {
  const config = loadLegacyMappingConfig(configPath, projectRoot);
  const snapshotPath = resolveSnapshotPath(config, projectRoot);
  for await (const record of streamJsonArrayObjects(snapshotPath)) {
    const validation = normalizeLegacyMetadataRecord(record);
    if (validation.normalized?.logicalId === logicalId) return validation.normalized;
  }
  return undefined;
}

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  classifyLegacySourcePath,
  normalizeLegacyMetadataRecord,
  streamJsonArrayObjects,
  type LegacyRootCategory
} from "./legacyMetadataAdapter.js";

export type DryRunClassification = "candidate" | "denied" | "unavailable" | "unresolved";

export interface ProductionMappingDryRunResult {
  totalRecords: number;
  byClassification: Record<DryRunClassification, number>;
  byRootAlias: Record<string, number>;
  byPolicy: Record<string, number>;
  contentAccessEnabled: false;
  returnRawPaths: false;
  followSymlinks: false;
  defaultRootPolicy: "deny";
  logicalIdExamples: string[];
  rawPathReturned: false;
  contentReadAttempted: false;
}

export class ProductionMappingError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

const allowedExplicitAliases = new Set(["primary-clean-text", "primary-raw-v1", "primary-logs"]);
const deniedAliases = new Set(["desktop-source", "relative", "temporary", "unknown", "log-source", "raw-source", "unresolved"]);

const rootMappingSchema = z.object({
  alias: z.string().min(1),
  physicalRoot: z.string().min(1),
  policy: z.enum(["candidate", "deny"]),
  contentAccessEnabled: z.literal(false)
}).strict();

const dryRunConfigSchema = z.object({
  mode: z.literal("dry-run"),
  contentAccessEnabled: z.literal(false),
  metadataSnapshot: z.string().min(1),
  defaultRootPolicy: z.literal("deny"),
  returnRawPaths: z.literal(false),
  followSymlinks: z.literal(false),
  rootMappings: z.array(rootMappingSchema).min(1)
}).strict();

export type ProductionMappingDryRunConfig = z.infer<typeof dryRunConfigSchema>;

function resolveProjectPath(projectRoot: string, inputPath: string): string {
  return path.isAbsolute(inputPath) ? inputPath : path.join(projectRoot, inputPath);
}

function increment(record: Record<string, number>, key: string): void {
  record[key] = (record[key] ?? 0) + 1;
}

function rejectUnsafePhysicalRoot(root: string): void {
  if (root === "/" || root.trim() === "") {
    throw new ProductionMappingError("ROOT_MAPPING_UNSAFE", "Root mapping cannot target filesystem root");
  }
  if (root.includes("*")) {
    throw new ProductionMappingError("ROOT_MAPPING_UNSAFE", "Wildcard root mappings are not allowed");
  }
  const normalized = path.posix.normalize(root);
  if (normalized !== root || root.includes("/../") || root.endsWith("/..")) {
    throw new ProductionMappingError("ROOT_MAPPING_UNSAFE", "Parent-directory root mappings are not allowed");
  }
}

function validateMappings(config: ProductionMappingDryRunConfig): void {
  const byAlias = new Map<string, ProductionMappingDryRunConfig["rootMappings"][number]>();
  const byRoot = new Map<string, string>();
  for (const mapping of config.rootMappings) {
    rejectUnsafePhysicalRoot(mapping.physicalRoot);
    if (!allowedExplicitAliases.has(mapping.alias)) {
      throw new ProductionMappingError("ROOT_MAPPING_UNSUPPORTED", "Only approved explicit root aliases may be mapped");
    }
    if (deniedAliases.has(mapping.alias) && mapping.policy !== "deny") {
      throw new ProductionMappingError("ROOT_MAPPING_CONFLICT", "Denied aliases cannot be candidates");
    }
    const existing = byAlias.get(mapping.alias);
    if (existing) {
      throw new ProductionMappingError("ROOT_MAPPING_DUPLICATE", "Duplicate root mapping alias");
    }
    const existingRootAlias = byRoot.get(mapping.physicalRoot);
    if (existingRootAlias && existingRootAlias !== mapping.alias) {
      throw new ProductionMappingError("ROOT_MAPPING_CONFLICT", "Physical root mapped to multiple aliases");
    }
    byAlias.set(mapping.alias, mapping);
    byRoot.set(mapping.physicalRoot, mapping.alias);
  }
}

export function loadProductionMappingDryRunConfig(configPath: string, projectRoot = process.cwd()): ProductionMappingDryRunConfig {
  const absolutePath = resolveProjectPath(projectRoot, configPath);
  if (!fs.existsSync(absolutePath)) {
    throw new ProductionMappingError("PRODUCTION_MAPPING_MISSING", "Production mapping config is missing");
  }
  const parsed = dryRunConfigSchema.parse(JSON.parse(fs.readFileSync(absolutePath, "utf8")) as unknown);
  validateMappings(parsed);
  return parsed;
}

function classifyRecord(rootCategory: LegacyRootCategory, mappedPolicy?: "candidate" | "deny"): DryRunClassification {
  if (rootCategory === "unknown") return "unresolved";
  if (mappedPolicy === "candidate") return "candidate";
  if (mappedPolicy === "deny") return "denied";
  return "denied";
}

export async function validateProductionMappingDryRun(configPath: string, projectRoot = process.cwd()): Promise<ProductionMappingDryRunResult> {
  const config = loadProductionMappingDryRunConfig(configPath, projectRoot);
  const snapshotPath = resolveProjectPath(projectRoot, config.metadataSnapshot);
  if (!fs.existsSync(snapshotPath)) {
    throw new ProductionMappingError("PRODUCTION_METADATA_MISSING", "Production metadata snapshot is missing");
  }

  const mappingByAlias = new Map(config.rootMappings.map((mapping) => [mapping.alias, mapping]));
  const result: ProductionMappingDryRunResult = {
    totalRecords: 0,
    byClassification: { candidate: 0, denied: 0, unavailable: 0, unresolved: 0 },
    byRootAlias: {},
    byPolicy: {},
    contentAccessEnabled: false,
    returnRawPaths: false,
    followSymlinks: false,
    defaultRootPolicy: "deny",
    logicalIdExamples: [],
    rawPathReturned: false,
    contentReadAttempted: false
  };

  for await (const record of streamJsonArrayObjects(snapshotPath)) {
    result.totalRecords += 1;
    const normalized = normalizeLegacyMetadataRecord(record).normalized;
    if (!normalized || !("file" in (record as Record<string, unknown>))) {
      increment(result.byClassification, "unresolved");
      continue;
    }

    const rawPath = (record as { file: string }).file;
    const source = classifyLegacySourcePath(rawPath);
    const mapping = mappingByAlias.get(source.rootAlias);
    const classification = classifyRecord(source.category, mapping?.policy);
    increment(result.byClassification, classification);
    increment(result.byClassification, "unavailable");
    increment(result.byRootAlias, source.rootAlias);
    increment(result.byPolicy, mapping?.policy ?? "deny");
    if (result.logicalIdExamples.length < 3) {
      result.logicalIdExamples.push(normalized.logicalId);
    }
  }

  return result;
}

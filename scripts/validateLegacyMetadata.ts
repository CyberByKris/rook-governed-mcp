import path from "node:path";
import { analyzeLegacyMetadata } from "../src/legacy/legacyMetadataAdapter.js";

const projectRoot = process.cwd();
const configPath = path.join(projectRoot, "config", "legacy-production-mapping.example.json");

const stats = await analyzeLegacyMetadata(configPath, projectRoot);

console.log(JSON.stringify({
  status: "validated",
  totalRecords: stats.totalRecords,
  validRecords: stats.validRecords,
  invalidRecords: stats.invalidRecords,
  duplicateLogicalIds: stats.duplicateLogicalIds,
  duplicateSourcePathHashes: stats.duplicateSourcePathHashes,
  byHistoricalRoot: stats.byHistoricalRoot,
  byExtension: stats.byExtension,
  bySourceCategory: stats.bySourceCategory,
  unavailableRoots: stats.unavailableRoots,
  temporaryPathRecords: stats.temporaryPathRecords,
  logSourceRecords: stats.logSourceRecords,
  missingRequiredFields: stats.missingRequiredFields,
  deniedByDefaultPolicy: stats.deniedByDefaultPolicy,
  limitedExamples: stats.limitedExamples
}, null, 2));

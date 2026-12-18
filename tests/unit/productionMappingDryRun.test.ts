import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadProductionMappingDryRunConfig,
  validateProductionMappingDryRun
} from "../../src/legacy/productionMappingDryRun.js";
import { tempPath } from "../helpers.js";

const baseRecords = [
  { file: "/Volumes/PRIMARY_SLM/SLM_CLEAN_TEXT/a.txt", chunk: 0, mode: "cyber", content: "must stay data" },
  { file: "/Volumes/PRIMARY_SLM/SLM_DataLake_Raw_v1/a.pdf", chunk: 0, mode: "cyber" },
  { file: "/Volumes/PRIMARY_SLM/SLM_LOGS/a.jsonl", chunk: 0, mode: "cyber" },
  { file: "relative/a.txt", chunk: 0, mode: "cyber" },
  { file: "/Users/example/Desktop/a.txt", chunk: 0, mode: "cyber" },
  { file: "/unknown/a.txt", chunk: 0, mode: "cyber" },
  { file: "/tmp/a.txt", chunk: 0, mode: "cyber" }
];

function writeConfig(overrides: Record<string, unknown> = {}, records: unknown[] = baseRecords): { configPath: string; snapshotPath: string } {
  const root = tempPath(`production-dry-run-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(root, { recursive: true });
  const snapshotPath = path.join(root, "metadata.json");
  fs.writeFileSync(snapshotPath, JSON.stringify(records, null, 2));
  const config = {
    mode: "dry-run",
    contentAccessEnabled: false,
    metadataSnapshot: snapshotPath,
    defaultRootPolicy: "deny",
    returnRawPaths: false,
    followSymlinks: false,
    rootMappings: [
      { alias: "primary-clean-text", physicalRoot: "/Volumes/PRIMARY_SLM/SLM_CLEAN_TEXT", policy: "candidate", contentAccessEnabled: false },
      { alias: "primary-raw-v1", physicalRoot: "/Volumes/PRIMARY_SLM/SLM_DataLake_Raw_v1", policy: "deny", contentAccessEnabled: false },
      { alias: "primary-logs", physicalRoot: "/Volumes/PRIMARY_SLM/SLM_LOGS", policy: "deny", contentAccessEnabled: false }
    ],
    ...overrides
  };
  const configPath = path.join(root, "config.json");
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { configPath, snapshotPath };
}

describe("production mapping dry-run validator", () => {
  it("enforces default deny and disabled content access", async () => {
    const { configPath } = writeConfig();
    const config = loadProductionMappingDryRunConfig(configPath);
    expect(config.defaultRootPolicy).toBe("deny");
    expect(config.contentAccessEnabled).toBe(false);
    expect(config.returnRawPaths).toBe(false);
    expect(config.followSymlinks).toBe(false);
    expect(config.rootMappings.every((mapping) => mapping.contentAccessEnabled === false)).toBe(true);
    const result = await validateProductionMappingDryRun(configPath);
    expect(result.byClassification.candidate).toBe(1);
    expect(result.byClassification.denied).toBe(5);
    expect(result.byClassification.unresolved).toBe(1);
    expect(result.byClassification.unavailable).toBe(baseRecords.length);
    expect(result.contentReadAttempted).toBe(false);
    expect(result.rawPathReturned).toBe(false);
  });

  it("fails closed for missing mapping configuration and missing metadata", async () => {
    expect(() => loadProductionMappingDryRunConfig(tempPath("missing-production-mapping.json"))).toThrow(/PRODUCTION_MAPPING_MISSING/);
    const { configPath, snapshotPath } = writeConfig();
    fs.unlinkSync(snapshotPath);
    await expect(validateProductionMappingDryRun(configPath)).rejects.toThrow(/PRODUCTION_METADATA_MISSING/);
  });

  it("keeps raw, log, relative, desktop, unknown, and temporary roots denied or unresolved", async () => {
    const { configPath } = writeConfig();
    const result = await validateProductionMappingDryRun(configPath);
    expect(result.byRootAlias["primary-raw-v1"]).toBe(1);
    expect(result.byRootAlias["primary-logs"]).toBe(1);
    expect(result.byRootAlias.relative).toBe(1);
    expect(result.byRootAlias["desktop-source"]).toBe(1);
    expect(result.byRootAlias.unknown).toBe(1);
    expect(result.byRootAlias.temporary).toBe(1);
    expect(result.byPolicy.deny).toBe(6);
  });

  it("generates stable logical IDs without raw paths", async () => {
    const { configPath } = writeConfig({}, [baseRecords[0]]);
    const first = await validateProductionMappingDryRun(configPath);
    const second = await validateProductionMappingDryRun(configPath);
    expect(first.logicalIdExamples).toEqual(second.logicalIdExamples);
    expect(first.logicalIdExamples[0]).toMatch(/^rook:\/\/legacy-documents\/[a-f0-9]{40}$/);
    expect(JSON.stringify(first)).not.toContain("/Volumes/PRIMARY_SLM");
  });

  it("rejects malformed and unsafe mappings", () => {
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ mode: "active" }).configPath)).toThrow();
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ rootMappings: [{ alias: "primary-clean-text", physicalRoot: "/Volumes/*", policy: "candidate", contentAccessEnabled: false }] }).configPath)).toThrow(/ROOT_MAPPING_UNSAFE/);
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ rootMappings: [{ alias: "primary-clean-text", physicalRoot: "/", policy: "candidate", contentAccessEnabled: false }] }).configPath)).toThrow(/ROOT_MAPPING_UNSAFE/);
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ rootMappings: [{ alias: "primary-clean-text", physicalRoot: "/Volumes/PRIMARY_SLM/../secret", policy: "candidate", contentAccessEnabled: false }] }).configPath)).toThrow(/ROOT_MAPPING_UNSAFE/);
  });

  it("rejects duplicate and conflicting mappings", () => {
    expect(() => loadProductionMappingDryRunConfig(writeConfig({
      rootMappings: [
        { alias: "primary-clean-text", physicalRoot: "/Volumes/PRIMARY_SLM/SLM_CLEAN_TEXT", policy: "candidate", contentAccessEnabled: false },
        { alias: "primary-clean-text", physicalRoot: "/Volumes/PRIMARY_SLM/SLM_CLEAN_TEXT_2", policy: "candidate", contentAccessEnabled: false }
      ]
    }).configPath)).toThrow(/ROOT_MAPPING_DUPLICATE/);

    expect(() => loadProductionMappingDryRunConfig(writeConfig({
      rootMappings: [
        { alias: "primary-clean-text", physicalRoot: "/Volumes/PRIMARY_SLM/shared", policy: "candidate", contentAccessEnabled: false },
        { alias: "primary-raw-v1", physicalRoot: "/Volumes/PRIMARY_SLM/shared", policy: "deny", contentAccessEnabled: false }
      ]
    }).configPath)).toThrow(/ROOT_MAPPING_CONFLICT/);
  });

  it("rejects symlink following, raw path responses, content access, and unsupported aliases", () => {
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ followSymlinks: true }).configPath)).toThrow();
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ returnRawPaths: true }).configPath)).toThrow();
    expect(() => loadProductionMappingDryRunConfig(writeConfig({ contentAccessEnabled: true }).configPath)).toThrow();
    expect(() => loadProductionMappingDryRunConfig(writeConfig({
      rootMappings: [{ alias: "relative", physicalRoot: "/Users/example-legacy/SLM", policy: "candidate", contentAccessEnabled: false }]
    }).configPath)).toThrow(/ROOT_MAPPING_UNSUPPORTED/);
  });
});

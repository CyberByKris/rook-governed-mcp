import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "../src/config/schema.js";
import { createToolContext } from "../src/server/createContext.js";
import type { ToolContext } from "../src/tools/context.js";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function fixturePath(...parts: string[]): string {
  return path.join(projectRoot, "tests", "fixtures", ...parts);
}

export function tempPath(...parts: string[]): string {
  return path.join(projectRoot, "runtime", "temp", ...parts);
}

export function baseConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const writeRoot = tempPath(runId);
  return {
    policyVersion: "test-policy",
    contentRoots: {
      approvedDocuments: [fixturePath("content", "approved")],
      mediaTranscripts: [fixturePath("media")]
    },
    writeRoots: {
      audit: path.join(writeRoot, "audit"),
      database: path.join(writeRoot, "database"),
      indexes: path.join(writeRoot, "indexes"),
      temp: path.join(writeRoot, "temp")
    },
    metadata: {
      collectionsPath: fixturePath("collections.json"),
      documentsPath: fixturePath("documents.json"),
      mediaPath: fixturePath("media.json"),
      personasPath: fixturePath("personas.json")
    },
    limits: {
      maxQueryLength: 120,
      maxResults: 5,
      maxReadCharacters: 8000,
      maxSummaryDocuments: 3,
      maxSummaryCharacters: 1200
    },
    ...overrides
  };
}

export function musicConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return baseConfig({
    metadata: {
      ...baseConfig().metadata,
      personasPath: fixturePath("music-personas.json")
    },
    musicArchive: {
      enabled: true,
      allowRealSource: false,
      configPath: fixturePath("music-archive.config.json"),
      metadataPath: fixturePath("music-metadata.json")
    },
    ...overrides
  });
}

export function writeConfig(config: AppConfig): string {
  fs.mkdirSync(path.join(projectRoot, "runtime", "temp"), { recursive: true });
  const configPath = tempPath(`config-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return configPath;
}

export function testContext(overrides: Partial<AppConfig> = {}): ToolContext {
  return createToolContext(writeConfig(baseConfig(overrides)), {
    bridgeId: "test-document-bridge",
    persona: "cybersecurity-strategist"
  });
}

export function musicTestContext(overrides: Partial<AppConfig> = {}): ToolContext {
  return createToolContext(writeConfig(musicConfig(overrides)), {
    bridgeId: "test-music-bridge",
    persona: "music-curator"
  });
}

export function closeContext(context: ToolContext): void {
  context.audit.close();
}

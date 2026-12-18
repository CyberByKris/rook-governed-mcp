import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appConfigSchema, type AppConfig } from "./schema.js";

export function projectRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
}

function expandProjectRoot(value: string, root: string): string {
  return value.replaceAll("${PROJECT_ROOT}", root);
}

function expandConfigPaths(config: unknown, root: string): unknown {
  if (typeof config === "string") return expandProjectRoot(config, root);
  if (Array.isArray(config)) return config.map((item) => expandConfigPaths(item, root));
  if (config && typeof config === "object") {
    return Object.fromEntries(
      Object.entries(config).map(([key, value]) => [key, expandConfigPaths(value, root)])
    );
  }
  return config;
}

export function loadConfig(configPath = process.env.ROOK_MCP_CONFIG): AppConfig {
  const root = projectRoot();
  const resolvedPath = configPath
    ? path.resolve(configPath)
    : path.join(root, "config", "default.config.json");

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`CONFIG_MISSING: ${resolvedPath}`);
  }

  const parsed = JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as unknown;
  return appConfigSchema.parse(expandConfigPaths(parsed, root));
}

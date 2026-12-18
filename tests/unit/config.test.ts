import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/loadConfig.js";
import { baseConfig, writeConfig } from "../helpers.js";

describe("configuration loading", () => {
  it("loads a strict valid config", () => {
    const config = loadConfig(writeConfig(baseConfig()));
    expect(config.policyVersion).toBe("test-policy");
    expect(config.contentRoots.approvedDocuments[0]).toContain("tests/fixtures/content/approved");
  });

  it("fails closed when config is missing", () => {
    expect(() => loadConfig("/missing/config.json")).toThrow(/CONFIG_MISSING/);
  });
});

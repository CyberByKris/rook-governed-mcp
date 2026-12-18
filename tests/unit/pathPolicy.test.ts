import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveApprovedPath } from "../../src/policy/pathPolicy.js";
import { fixturePath, tempPath } from "../helpers.js";

describe("path policy", () => {
  const root = fixturePath("content", "approved");

  it("resolves metadata-controlled relative paths", () => {
    const resolved = resolveApprovedPath([root], "security-control-note.txt");
    expect(resolved.endsWith("security-control-note.txt")).toBe(true);
  });

  it.each([
    "../../.ssh/id_rsa",
    "file:///etc/passwd",
    "/Users/example/.ssh/id_rsa",
    "/Volumes/Samsung1TB/"
  ])("rejects unsafe caller path %s", (unsafePath) => {
    expect(() => resolveApprovedPath([root], unsafePath)).toThrow();
  });

  it("rejects symbolic-link escapes", () => {
    const symlinkRoot = tempPath("symlink-root");
    fs.mkdirSync(symlinkRoot, { recursive: true });
    const linkPath = path.join(symlinkRoot, "passwd-link");
    try {
      if (!fs.existsSync(linkPath)) fs.symlinkSync("/etc/passwd", linkPath);
      expect(() => resolveApprovedPath([symlinkRoot], "passwd-link")).toThrow(/SYMLINK_DENIED|PATH_OUTSIDE_ALLOWED_ROOT/);
    } finally {
      if (fs.existsSync(linkPath)) fs.unlinkSync(linkPath);
    }
  });
});

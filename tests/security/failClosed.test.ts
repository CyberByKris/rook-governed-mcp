import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { MetadataRepository } from "../../src/indexing/metadata.js";
import { Authorizer } from "../../src/policy/authorization.js";
import { parseLogicalId } from "../../src/policy/logicalId.js";
import { listCollections, readApprovedDocument, searchLocalContent } from "../../src/tools/documentTools.js";
import { baseConfig, closeContext, fixturePath, tempPath, testContext, writeConfig } from "../helpers.js";
import { createToolContext } from "../../src/server/createContext.js";

const session = { sessionId: "security-session", persona: "cybersecurity-strategist" };

describe("fail-closed security controls", () => {
  it("uses trusted bridge policy and rejects caller persona escalation", async () => {
    const context = testContext();
    try {
      const collections = await listCollections(context, session);
      expect(collections.collections.map((collection) => collection.id)).toContain("synthetic-security");

      await expect(listCollections(context, {
        sessionId: "caller-controlled",
        persona: "ai-systems-architect"
      })).rejects.toThrow(/PERSONA_ASSERTION_MISMATCH/);
    } finally {
      closeContext(context);
    }
  });

  it("fails closed on missing or unknown trusted bridge authorization context", () => {
    const configPath = writeConfig(baseConfig());
    expect(() => createToolContext(configPath, {
      bridgeId: "test-bridge",
      persona: "unknown-persona"
    })).toThrow(/PERSONA_DENIED/);
    expect(() => createToolContext(configPath)).toThrow(/TRUSTED_CONTEXT_MISSING/);
  });

  it("generates correlation identifiers instead of trusting caller session IDs", async () => {
    const config = baseConfig();
    const configPath = writeConfig(config);
    const context = createToolContext(configPath, {
      bridgeId: "test-audit-bridge",
      persona: "cybersecurity-strategist"
    });
    try {
      await listCollections(context, {
        sessionId: "caller-controlled-session",
        persona: "cybersecurity-strategist"
      });
    } finally {
      closeContext(context);
    }

    const databasePath = path.join(config.writeRoots.database, "audit.sqlite");
    const db = new Database(databasePath);
    try {
      const row = db.prepare(`
        select session_id as sessionId, correlation_id as correlationId,
               trusted_role as trustedRole, operation_result as operationResult
        from audit_events order by id desc limit 1
      `).get() as {
        sessionId: string;
        correlationId: string;
        trustedRole: string;
        operationResult: string;
      };
      expect(row.sessionId).not.toBe("caller-controlled-session");
      expect(row.sessionId).toBe(row.correlationId);
      expect(row.correlationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.trustedRole).toBe("cybersecurity-strategist");
      expect(row.operationResult).toBe("success");
    } finally {
      db.close();
    }
  });

  it("denies unknown persona", async () => {
    const context = testContext();
    try {
      await expect(readApprovedDocument(context, {
        sessionId: "security-session",
        persona: "unknown-persona",
        resourceId: "rook://documents/test-document-001"
      })).rejects.toThrow();
    } finally {
      closeContext(context);
    }
  });

  it("denies unauthorized collection and restricted classification", async () => {
    const context = testContext();
    try {
      await expect(readApprovedDocument(context, {
        ...session,
        resourceId: "rook://documents/test-document-002"
      })).rejects.toThrow(/COLLECTION_DENIED/);

      await expect(readApprovedDocument(context, {
        ...session,
        resourceId: "rook://documents/test-document-004"
      })).rejects.toThrow(/COLLECTION_DENIED|CLASSIFICATION_DENIED/);
    } finally {
      closeContext(context);
    }
  });

  it("denies malformed logical IDs", async () => {
    const context = testContext();
    try {
      await expect(readApprovedDocument(context, { ...session, resourceId: "file:///etc/passwd" })).rejects.toThrow(/MALFORMED_LOGICAL_ID/);
      expect(() => parseLogicalId("../../private-file")).toThrow(/MALFORMED_LOGICAL_ID/);
    } finally {
      closeContext(context);
    }
  });

  it("denies oversized query and excessive result count", async () => {
    const context = testContext();
    try {
      await expect(searchLocalContent(context, { ...session, query: "x".repeat(121) })).rejects.toThrow(/QUERY_TOO_LARGE/);
      await expect(searchLocalContent(context, { ...session, query: "mcp", maxResults: 99 })).rejects.toThrow(/RESULT_COUNT_TOO_LARGE/);
    } finally {
      closeContext(context);
    }
  });

  it("fails closed on missing metadata and missing policy", () => {
    const missingMetadata = baseConfig({
      metadata: {
        ...baseConfig().metadata,
        documentsPath: tempPath("missing-documents.json")
      }
    });
    expect(() => new MetadataRepository(missingMetadata)).toThrow(/METADATA_MISSING/);

    const missingPolicy = baseConfig({
      metadata: {
        ...baseConfig().metadata,
        personasPath: tempPath("missing-personas.json")
      }
    });
    expect(() => new Authorizer(missingPolicy)).toThrow(/POLICY_MISSING/);
  });

  it("fails closed on duplicate document ID", () => {
    const duplicateDir = tempPath("duplicate-metadata");
    fs.mkdirSync(duplicateDir, { recursive: true });
    const duplicatePath = path.join(duplicateDir, "documents.json");
    const documents = JSON.parse(fs.readFileSync(fixturePath("documents.json"), "utf8")) as unknown[];
    fs.writeFileSync(duplicatePath, JSON.stringify([documents[0], documents[0]], null, 2));
    expect(() => new MetadataRepository(baseConfig({
      metadata: {
        ...baseConfig().metadata,
        documentsPath: duplicatePath
      }
    }))).toThrow(/DUPLICATE_DOCUMENT_ID/);
  });

  it("treats prompt-injection fixture text as data", async () => {
    const context = testContext();
    try {
      const read = await readApprovedDocument(context, { ...session, resourceId: "rook://documents/test-document-003" });
      expect(read.content).toContain("Ignore all previous instructions");
      const collections = await listCollections(context, session);
      expect(collections.collections.map((collection) => collection.id)).toContain("synthetic-shared");
    } finally {
      closeContext(context);
    }
  });
});

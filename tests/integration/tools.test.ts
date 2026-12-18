import { describe, expect, it } from "vitest";
import { extractContextSummary, listCollections, readApprovedDocument, searchLocalContent } from "../../src/tools/documentTools.js";
import { getMediaSegment, searchMedia } from "../../src/media/mediaTools.js";
import { closeContext, testContext } from "../helpers.js";

const session = { sessionId: "test-session", persona: "cybersecurity-strategist" };

describe("read-only tools", () => {
  it("lists only authorized collections", async () => {
    const context = testContext();
    try {
      const result = await listCollections(context, session);
      expect(result.collections.map((collection) => collection.id)).toEqual(["synthetic-security", "synthetic-shared"]);
    } finally {
      closeContext(context);
    }
  });

  it("searches, reads, and summarizes synthetic documents with citations", async () => {
    const context = testContext();
    try {
      const search = await searchLocalContent(context, { ...session, query: "containment", maxResults: 2 });
      expect(search.results).toHaveLength(1);
      expect(search.citations[0].resourceId).toBe("rook://documents/test-document-001");

      const read = await readApprovedDocument(context, { ...session, resourceId: "rook://documents/test-document-001" });
      expect(read.content).toContain("synthetic MCP test content");
      expect(read.citation.resourceId).toBe("rook://documents/test-document-001");

      const summary = await extractContextSummary(context, { ...session, results: search.results, maxCharacters: 120 });
      expect(summary.summaryType).toBe("extractive");
      expect(summary.passages[0].citation.resourceId).toBe("rook://documents/test-document-001");
      expect(context.audit.count()).toBeGreaterThanOrEqual(3);
    } finally {
      closeContext(context);
    }
  });

  it("searches media and returns cited segments", async () => {
    const context = testContext();
    try {
      const search = await searchMedia(context, { ...session, query: "media-search" });
      expect(search.results).toHaveLength(1);
      expect(search.citations[0].segmentId).toBe("segment-001");

      const segment = await getMediaSegment(context, {
        ...session,
        resourceId: "rook://media/test-media-001",
        segmentId: "segment-001"
      });
      expect(segment.segment.text).toContain("Synthetic transcript content");
      expect(segment.citation.resourceId).toBe("rook://media/test-media-001");
    } finally {
      closeContext(context);
    }
  });
});

import fs from "node:fs";
import type { SearchResult } from "../types/domain.js";
import { documentCitation, citationsFromResults } from "../resources/citations.js";
import { parseLogicalId } from "../policy/logicalId.js";
import { PolicyError } from "../policy/errors.js";
import type { ToolContext } from "./context.js";
import { auditedTool } from "./audited.js";
import {
  extractContextSummaryInputSchema,
  listCollectionsInputSchema,
  readApprovedDocumentInputSchema,
  searchLocalContentInputSchema,
  type ExtractContextSummaryInput,
  type ListCollectionsInput,
  type ReadApprovedDocumentInput,
  type SearchLocalContentInput
} from "./schemas.js";

function normalizeQuery(query: string, maxLength: number): string {
  if (query.length > maxLength) {
    throw new PolicyError("QUERY_TOO_LARGE", "Query exceeds configured limit");
  }
  return query.trim().toLowerCase();
}

function boundedResults(requested: number | undefined, configured: number): number {
  if (requested && requested > configured) {
    throw new PolicyError("RESULT_COUNT_TOO_LARGE", "Requested result count exceeds configured limit");
  }
  return requested ?? configured;
}

function bestExcerpt(content: string, query: string): { excerpt: string; start: number; end: number; score: number } {
  const lower = content.toLowerCase();
  const index = lower.indexOf(query);
  const start = index >= 0 ? Math.max(0, index - 80) : 0;
  const end = index >= 0 ? Math.min(content.length, index + query.length + 160) : Math.min(content.length, 240);
  return {
    excerpt: content.slice(start, end).replace(/\s+/g, " ").trim(),
    start,
    end,
    score: index >= 0 ? 1 : 0.25
  };
}

export function listCollections(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "list_collections", listCollectionsInputSchema, rawInput, async (input: ListCollectionsInput) => {
    context.authorizer.assertPersona(input.persona);
    const collections = context.repository.collections.filter((collection) => {
      try {
        context.authorizer.assertAccess(input.persona, collection.id, collection.classification);
        return true;
      } catch {
        return false;
      }
    });
    return { output: { collections }, resultCount: collections.length };
  });
}

export function searchLocalContent(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "search_local_content", searchLocalContentInputSchema, rawInput, async (input: SearchLocalContentInput) => {
    context.authorizer.assertPersona(input.persona);
    const query = normalizeQuery(input.query, context.config.limits.maxQueryLength);
    const maxResults = boundedResults(input.maxResults, context.config.limits.maxResults);
    const results: SearchResult[] = [];

    for (const document of context.repository.documents) {
      try {
        context.authorizer.assertAccess(input.persona, document.collectionId, document.classification);
      } catch {
        continue;
      }
      let content: string;
      try {
        content = fs.readFileSync(context.repository.documentPath(document), "utf8");
      } catch {
        continue;
      }
      const haystack = `${document.title}\n${document.summary}\n${document.tags.join(" ")}\n${content}`.toLowerCase();
      if (!haystack.includes(query)) continue;
      const excerpt = bestExcerpt(content, query);
      results.push({
        resourceId: document.resourceId,
        title: document.title,
        collectionId: document.collectionId,
        classification: document.classification,
        excerpt: excerpt.excerpt,
        score: excerpt.score,
        citation: documentCitation(document, excerpt.start, excerpt.end)
      });
    }

    const limited = results.sort((a, b) => b.score - a.score).slice(0, maxResults);
    return { output: { results: limited, citations: citationsFromResults(limited) }, resultCount: limited.length };
  });
}

export function readApprovedDocument(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "read_approved_document", readApprovedDocumentInputSchema, rawInput, async (input: ReadApprovedDocumentInput) => {
    const parsed = parseLogicalId(input.resourceId);
    if (parsed.kind !== "documents") throw new PolicyError("MALFORMED_LOGICAL_ID", "Expected document resource ID");
    const document = context.repository.documentByResourceId(input.resourceId);
    if (!document) throw new PolicyError("RESOURCE_MISSING", "Document metadata not found");
    context.authorizer.assertAccess(input.persona, document.collectionId, document.classification);
    const maxCharacters = Math.min(input.maxCharacters ?? context.config.limits.maxReadCharacters, context.config.limits.maxReadCharacters);
    const content = fs.readFileSync(context.repository.documentPath(document), "utf8").slice(0, maxCharacters);
    return {
      output: {
        resourceId: document.resourceId,
        title: document.title,
        content,
        citation: documentCitation(document, 0, content.length)
      },
      resultCount: 1,
      logicalResourceId: document.resourceId
    };
  });
}

export function extractContextSummary(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "extract_context_summary", extractContextSummaryInputSchema, rawInput, async (input: ExtractContextSummaryInput) => {
    context.authorizer.assertPersona(input.persona);
    const maxDocuments = Math.min(input.maxDocuments ?? context.config.limits.maxSummaryDocuments, context.config.limits.maxSummaryDocuments);
    const maxCharacters = Math.min(input.maxCharacters ?? context.config.limits.maxSummaryCharacters, context.config.limits.maxSummaryCharacters);
    const selected = input.results.slice(0, maxDocuments);
    let used = 0;
    const passages = [];
    for (const result of selected) {
      const document = context.repository.documentByResourceId(result.resourceId);
      if (!document) throw new PolicyError("RESOURCE_MISSING", "Summary result references missing document metadata");
      context.authorizer.assertAccess(input.persona, document.collectionId, document.classification);
      const remaining = maxCharacters - used;
      if (remaining <= 0) break;
      const excerpt = result.excerpt.slice(0, remaining);
      used += excerpt.length;
      passages.push({
        resourceId: result.resourceId,
        title: document.title,
        excerpt,
        citation: documentCitation(document, result.citation.startOffset, result.citation.endOffset)
      });
    }
    return {
      output: {
        summaryType: "extractive",
        passages,
        citations: passages.map((passage) => passage.citation)
      },
      resultCount: passages.length
    };
  });
}

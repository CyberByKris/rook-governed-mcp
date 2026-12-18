import { mediaCitation } from "../resources/citations.js";
import { parseLogicalId } from "../policy/logicalId.js";
import { PolicyError } from "../policy/errors.js";
import type { ToolContext } from "../tools/context.js";
import { auditedTool } from "../tools/audited.js";
import {
  getMediaSegmentInputSchema,
  searchMediaInputSchema,
  type GetMediaSegmentInput,
  type SearchMediaInput
} from "../tools/schemas.js";

function normalizeQuery(query: string, maxLength: number): string {
  if (query.length > maxLength) throw new PolicyError("QUERY_TOO_LARGE", "Query exceeds configured limit");
  return query.trim().toLowerCase();
}

function boundedResults(requested: number | undefined, configured: number): number {
  if (requested && requested > configured) throw new PolicyError("RESULT_COUNT_TOO_LARGE", "Requested result count exceeds configured limit");
  return requested ?? configured;
}

export function searchMedia(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "search_media", searchMediaInputSchema, rawInput, async (input: SearchMediaInput) => {
    context.authorizer.assertPersona(input.persona);
    const query = normalizeQuery(input.query, context.config.limits.maxQueryLength);
    const maxResults = boundedResults(input.maxResults, context.config.limits.maxResults);
    const results = [];
    for (const media of context.repository.media) {
      context.authorizer.assertAccess(input.persona, media.collectionId, media.classification);
      for (const segment of media.segments) {
        if (!segment.text.toLowerCase().includes(query)) continue;
        results.push({
          resourceId: media.resourceId,
          mediaId: media.mediaId,
          title: media.title,
          segmentId: segment.segmentId,
          excerpt: segment.text,
          startSeconds: segment.startSeconds,
          endSeconds: segment.endSeconds,
          citation: mediaCitation(media, segment.segmentId, segment.startSeconds, segment.endSeconds)
        });
      }
    }
    const limited = results.slice(0, maxResults);
    return { output: { results: limited, citations: limited.map((result) => result.citation) }, resultCount: limited.length };
  });
}

export function getMediaSegment(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "get_media_segment", getMediaSegmentInputSchema, rawInput, async (input: GetMediaSegmentInput) => {
    const parsed = parseLogicalId(input.resourceId);
    if (parsed.kind !== "media") throw new PolicyError("MALFORMED_LOGICAL_ID", "Expected media resource ID");
    const media = context.repository.mediaByResourceId(input.resourceId);
    if (!media) throw new PolicyError("RESOURCE_MISSING", "Media metadata not found");
    context.authorizer.assertAccess(input.persona, media.collectionId, media.classification);
    const segment = media.segments.find((entry) => entry.segmentId === input.segmentId);
    if (!segment) throw new PolicyError("RESOURCE_MISSING", "Media segment not found");
    return {
      output: {
        resourceId: media.resourceId,
        mediaId: media.mediaId,
        title: media.title,
        segment,
        citation: mediaCitation(media, segment.segmentId, segment.startSeconds, segment.endSeconds)
      },
      resultCount: 1,
      logicalResourceId: media.resourceId
    };
  });
}

import type { Citation, DocumentRecord, MediaTranscript, SearchResult } from "../types/domain.js";

export function documentCitation(
  document: DocumentRecord,
  startOffset?: number,
  endOffset?: number
): Citation {
  return {
    resourceId: document.resourceId,
    title: document.title,
    collectionId: document.collectionId,
    startOffset,
    endOffset
  };
}

export function mediaCitation(
  media: MediaTranscript,
  segmentId: string,
  startSeconds: number,
  endSeconds: number
): Citation {
  return {
    resourceId: media.resourceId,
    title: media.title,
    mediaId: media.mediaId,
    collectionId: media.collectionId,
    segmentId,
    startSeconds,
    endSeconds
  };
}

export function citationsFromResults(results: SearchResult[]): Citation[] {
  return results.map((result) => result.citation);
}

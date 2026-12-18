export type Classification = "test" | "internal" | "restricted";

export interface Citation {
  resourceId: string;
  title: string;
  collectionId?: string;
  mediaId?: string;
  segmentId?: string;
  startOffset?: number;
  endOffset?: number;
  startSeconds?: number;
  endSeconds?: number;
}

export interface Collection {
  id: string;
  title: string;
  description: string;
  classification: Classification;
}

export interface DocumentRecord {
  id: string;
  resourceId: string;
  title: string;
  collectionId: string;
  classification: Classification;
  relativePath: string;
  summary: string;
  tags: string[];
}

export interface SearchResult {
  resourceId: string;
  title: string;
  collectionId: string;
  classification: Classification;
  excerpt: string;
  score: number;
  citation: Citation;
}

export interface MediaSegment {
  segmentId: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export interface MediaTranscript {
  mediaId: string;
  resourceId: string;
  title: string;
  classification: Classification;
  sourceType: "audio" | "video";
  durationSeconds: number;
  collectionId: string;
  segments: MediaSegment[];
}

export interface ToolSession {
  sessionId: string;
  persona: string;
}

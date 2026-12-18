import type { Classification } from "../types/domain.js";

export type MusicMediaType = "document" | "audio" | "graphics" | "video";
export type MusicReadStatus = "readable" | "metadata_only" | "skipped" | "missing";
export type MusicExtractionStatus =
  | "extracted"
  | "metadata_only"
  | "skipped_size_limit"
  | "skipped_binary"
  | "skipped_excluded"
  | "skipped_symlink"
  | "skipped_broken_symlink"
  | "missing";

export interface MusicCollectionConfig {
  collectionId: string;
  displayName: string;
  classification: Classification;
  sourceMode: "fixture" | "real";
  approvedRoot: string;
  readOnly: true;
  allowedFileTypes: {
    documentsAndLyrics: string[];
    audioMetadataOnly: string[];
    graphicsMetadataOnly: string[];
    videoMetadataOnly: string[];
  };
  exclusions: {
    pruneNames: string[];
    pruneExtensions: string[];
    skipHiddenDotfilesByDefault: boolean;
    skipBrokenSymlinks: boolean;
  };
  limits: {
    maxDocumentExtractBytes: number;
    maxExtractedTextBytes: number;
    maxBinaryMetadataBytes: number;
    maxResults: number;
    maxReadCharacters: number;
  };
  symlinks: {
    followSymlinks: false;
    allowSymlinkMetadataInsideRoot: boolean;
    rejectTargetsOutsideApprovedRoot: boolean;
    skipBrokenSymlinks: boolean;
  };
}

export interface MusicMetadataRecord {
  collectionId: string;
  logicalId: string;
  fileName: string;
  relativePath: string;
  absolutePath: string;
  parentFolder: string;
  category: string;
  extension: string;
  mediaType: MusicMediaType;
  logicalSizeBytes: number;
  modifiedTime: string;
  createdTime?: string;
  sha256?: string;
  title: string;
  canonicalTitle: string;
  normalizedSongTitle: string;
  detectedDocumentTitle?: string;
  titleAliases: string[];
  groupingConfidence: "exact" | "normalized" | "probable_alias" | "uncertain";
  versionMarker?: string;
  versionLabel?: string;
  assetRole: "draft" | "demo" | "edit" | "remix" | "master" | "release" | "lyrics" | "graphic" | "video" | "unknown";
  candidateRank?: number;
  candidateReason?: string;
  readStatus: MusicReadStatus;
  extractionStatus: MusicExtractionStatus;
  citationUri: string;
  extractedText?: string;
}

export interface MusicSearchResult {
  resourceId: string;
  collectionId: string;
  collectionName: string;
  title: string;
  fileName: string;
  relativePath: string;
  absolutePath: string;
  modifiedTime: string;
  mediaType: MusicMediaType;
  category: string;
  excerpt: string;
  score: number;
  citation: {
    resourceId: string;
    title: string;
    collectionId: string;
    collectionName: string;
    relativePath: string;
    fileName: string;
    modifiedTime: string;
    absolutePath: string;
  };
}

export interface MusicRefreshChange {
  logicalId: string;
  status: "added" | "changed" | "missing" | "unchanged";
  relativePath: string;
}

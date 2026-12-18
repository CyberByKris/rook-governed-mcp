import { z } from "zod";

export const sessionSchema = z.object({
  sessionId: z.string().min(1).max(100),
  persona: z.string().min(1).max(80)
}).strict();

export const listCollectionsInputSchema = sessionSchema;

export const searchLocalContentInputSchema = sessionSchema.extend({
  query: z.string().min(1),
  maxResults: z.number().int().positive().optional()
}).strict();

export const readApprovedDocumentInputSchema = sessionSchema.extend({
  resourceId: z.string().min(1),
  maxCharacters: z.number().int().positive().optional()
}).strict();

export const extractContextSummaryInputSchema = sessionSchema.extend({
  results: z.array(z.object({
    resourceId: z.string().min(1),
    excerpt: z.string().min(1),
    citation: z.object({
      resourceId: z.string().min(1),
      title: z.string().min(1),
      collectionId: z.string().optional(),
      startOffset: z.number().optional(),
      endOffset: z.number().optional()
    }).passthrough()
  }).passthrough()).min(1),
  maxDocuments: z.number().int().positive().optional(),
  maxCharacters: z.number().int().positive().optional()
}).strict();

export const searchMediaInputSchema = sessionSchema.extend({
  query: z.string().min(1),
  maxResults: z.number().int().positive().optional()
}).strict();

export const getMediaSegmentInputSchema = sessionSchema.extend({
  resourceId: z.string().min(1),
  segmentId: z.string().min(1)
}).strict();

export const searchMusicArchiveInputSchema = sessionSchema.extend({
  query: z.string().min(1),
  category: z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"]).optional(),
  textOnly: z.boolean().optional(),
  maxResults: z.number().int().positive().optional()
}).strict();

const musicCategorySchema = z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"]);
const musicMediaTypeSchema = z.enum(["document", "audio", "graphics", "video"]);

export const queryMusicAssetsInputSchema = sessionSchema.extend({
  extension: z.string().min(1).optional(),
  mediaType: musicMediaTypeSchema.optional(),
  category: musicCategorySchema.optional(),
  minimumSizeBytes: z.number().int().nonnegative().optional(),
  maximumSizeBytes: z.number().int().nonnegative().optional(),
  titlePathText: z.string().min(1).optional(),
  extractedText: z.string().min(1).optional(),
  modifiedAfter: z.string().min(1).optional(),
  modifiedBefore: z.string().min(1).optional(),
  maxResults: z.number().int().positive().optional()
}).strict();

export const analyzeMusicAssetCoverageInputSchema = sessionSchema.extend({
  presentMediaTypes: z.array(musicMediaTypeSchema).optional(),
  missingMediaTypes: z.array(musicMediaTypeSchema).optional(),
  presentCategories: z.array(musicCategorySchema).optional(),
  missingCategories: z.array(musicCategorySchema).optional(),
  minimumAssetCount: z.number().int().positive().optional(),
  maxGroups: z.number().int().positive().optional()
}).strict();

export const readMusicDocumentInputSchema = sessionSchema.extend({
  resourceId: z.string().min(1),
  maxCharacters: z.number().int().positive().optional()
}).strict();

export const getMusicAssetInputSchema = sessionSchema.extend({
  resourceId: z.string().min(1)
}).strict();

export const listSongAssetsInputSchema = sessionSchema.extend({
  normalizedSongTitle: z.string().min(1).optional(),
  songTitle: z.string().min(1).optional()
}).strict();

export const analyzeSongReleaseReadinessInputSchema = sessionSchema.extend({
  songTitle: z.string().min(1),
  maxAssets: z.number().int().positive().optional()
}).strict();

export type ListCollectionsInput = z.infer<typeof listCollectionsInputSchema>;
export type SearchLocalContentInput = z.infer<typeof searchLocalContentInputSchema>;
export type ReadApprovedDocumentInput = z.infer<typeof readApprovedDocumentInputSchema>;
export type ExtractContextSummaryInput = z.infer<typeof extractContextSummaryInputSchema>;
export type SearchMediaInput = z.infer<typeof searchMediaInputSchema>;
export type GetMediaSegmentInput = z.infer<typeof getMediaSegmentInputSchema>;
export type SearchMusicArchiveInput = z.infer<typeof searchMusicArchiveInputSchema>;
export type QueryMusicAssetsInput = z.infer<typeof queryMusicAssetsInputSchema>;
export type AnalyzeMusicAssetCoverageInput = z.infer<typeof analyzeMusicAssetCoverageInputSchema>;
export type ReadMusicDocumentInput = z.infer<typeof readMusicDocumentInputSchema>;
export type GetMusicAssetInput = z.infer<typeof getMusicAssetInputSchema>;
export type ListSongAssetsInput = z.infer<typeof listSongAssetsInputSchema>;
export type AnalyzeSongReleaseReadinessInput = z.infer<typeof analyzeSongReleaseReadinessInputSchema>;

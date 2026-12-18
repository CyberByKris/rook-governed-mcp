import fs from "node:fs";
import { z } from "zod";
import type { AppConfig } from "../config/schema.js";
import type { Collection, DocumentRecord, MediaTranscript } from "../types/domain.js";
import { documentResourceId, mediaResourceId } from "../policy/logicalId.js";
import { assertAllowedRoot, resolveApprovedPath } from "../policy/pathPolicy.js";
import { PolicyError } from "../policy/errors.js";

const classificationSchema = z.enum(["test", "internal", "restricted"]);

const collectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  classification: classificationSchema
}).strict();

const documentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  collectionId: z.string().min(1),
  classification: classificationSchema,
  relativePath: z.string().min(1),
  summary: z.string().min(1),
  tags: z.array(z.string().min(1))
}).strict();

const mediaSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  classification: classificationSchema,
  sourceType: z.enum(["audio", "video"]),
  durationSeconds: z.number().positive(),
  collectionId: z.string().min(1),
  segments: z.array(z.object({
    segmentId: z.string().min(1),
    startSeconds: z.number().nonnegative(),
    endSeconds: z.number().positive(),
    text: z.string().min(1)
  }).strict()).min(1)
}).strict();

function readJsonArray<T>(filePath: string, schema: z.ZodType<T>, missingCode: string): T[] {
  if (!fs.existsSync(filePath)) {
    throw new PolicyError(missingCode, `${filePath} is missing`);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  return z.array(schema).parse(parsed);
}

function assertUnique(values: string[], code: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new PolicyError(code, `Duplicate ID: ${value}`);
    seen.add(value);
  }
}

export class MetadataRepository {
  readonly collections: Collection[];
  readonly documents: DocumentRecord[];
  readonly media: MediaTranscript[];

  constructor(private readonly config: AppConfig) {
    this.collections = readJsonArray(config.metadata.collectionsPath, collectionSchema, "METADATA_MISSING");
    const documents = readJsonArray(config.metadata.documentsPath, documentSchema, "METADATA_MISSING");
    const media = readJsonArray(config.metadata.mediaPath, mediaSchema, "METADATA_MISSING");

    assertUnique(this.collections.map((entry) => entry.id), "DUPLICATE_COLLECTION_ID");
    assertUnique(documents.map((entry) => entry.id), "DUPLICATE_DOCUMENT_ID");
    assertUnique(media.map((entry) => entry.mediaId), "DUPLICATE_MEDIA_ID");

    const collectionIds = new Set(this.collections.map((entry) => entry.id));
    for (const root of config.contentRoots.approvedDocuments) {
      assertAllowedRoot(root);
    }
    for (const root of config.contentRoots.mediaTranscripts) {
      assertAllowedRoot(root);
    }

    for (const document of documents) {
      if (!collectionIds.has(document.collectionId)) {
        throw new PolicyError("COLLECTION_MISSING", "Document references an unknown collection");
      }
    }
    for (const transcript of media) {
      if (!collectionIds.has(transcript.collectionId)) {
        throw new PolicyError("COLLECTION_MISSING", "Media references an unknown collection");
      }
    }

    this.documents = documents.map((entry) => ({ ...entry, resourceId: documentResourceId(entry.id) }));
    this.media = media.map((entry) => ({ ...entry, resourceId: mediaResourceId(entry.mediaId) }));
  }

  documentByResourceId(resourceId: string): DocumentRecord | undefined {
    return this.documents.find((document) => document.resourceId === resourceId);
  }

  mediaByResourceId(resourceId: string): MediaTranscript | undefined {
    return this.media.find((media) => media.resourceId === resourceId);
  }

  documentPath(document: DocumentRecord): string {
    return resolveApprovedPath(this.config.contentRoots.approvedDocuments, document.relativePath);
  }
}

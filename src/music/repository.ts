import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { AppConfig } from "../config/schema.js";
import { musicResourceId } from "../policy/logicalId.js";
import { PolicyError } from "../policy/errors.js";
import { loadMusicConfig } from "./config.js";
import { assertMusicPathAllowed, classifyMusicExtension } from "./policy.js";
import type { MusicCollectionConfig, MusicMetadataRecord, MusicRefreshChange } from "./types.js";

const logicalIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{2,80}$/);

const musicRecordSchema = z.object({
  logical_id: logicalIdSchema,
  file_name: z.string().min(1),
  relative_path: z.string().min(1),
  parent_folder: z.string().min(1),
  category: z.string().min(1),
  extension: z.string().min(1),
  media_type: z.enum(["document", "audio", "graphics", "video"]),
  logical_size_bytes: z.number().int().nonnegative(),
  modified_time: z.string().min(1),
  created_time: z.string().min(1).optional(),
  sha256: z.string().min(1).optional(),
  title: z.string().min(1),
  canonical_title: z.string().min(1).optional(),
  normalized_song_title: z.string().min(1),
  detected_document_title: z.string().min(1).optional(),
  title_aliases: z.array(z.string().min(1)).optional(),
  grouping_confidence: z.enum(["exact", "normalized", "probable_alias", "uncertain"]).optional(),
  version_marker: z.string().min(1).optional(),
  version_label: z.string().min(1).optional(),
  asset_role: z.enum(["draft", "demo", "edit", "remix", "master", "release", "lyrics", "graphic", "video", "unknown"]).optional(),
  candidate_rank: z.number().int().positive().optional(),
  candidate_reason: z.string().min(1).optional(),
  read_status: z.enum(["readable", "metadata_only", "skipped", "missing"]),
  extraction_status: z.enum([
    "extracted",
    "metadata_only",
    "skipped_size_limit",
    "skipped_binary",
    "skipped_excluded",
    "skipped_symlink",
    "skipped_broken_symlink",
    "missing"
  ]),
  extracted_text: z.string().optional()
}).strict();

function readMusicRecords(filePath: string): z.infer<typeof musicRecordSchema>[] {
  if (!fs.existsSync(filePath)) {
    throw new PolicyError("MUSIC_METADATA_MISSING", "Music metadata fixture is missing");
  }
  return z.array(musicRecordSchema).parse(JSON.parse(fs.readFileSync(filePath, "utf8")));
}

function assertUnique(values: string[], code: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new PolicyError(code, `Duplicate value: ${value}`);
    seen.add(value);
  }
}

const ASSET_MARKER_PATTERN = /\b(lyrics and chords|guitar chords|radio edit|cover|artwork|graphic|video|lyrics|lyric|mastered|remastered|remaster|master|remix|mix|edit|instrumental|acoustic|demo|final|revised|hifi|midi|duet|copy)\b/gi;
const ARTIST_PREFIX_PATTERN = /^(krispymemphismusic|krispy\s*memphis\s*music)[\s_-]+/i;
const VERSION_PATTERNS = [
  /(?:^|[\s_-])(-?\d+)(?=$|[\s_-])/i,
  /\bv(\d+[a-z]?)\b/i,
  /\bversion\s+(\d+[a-z]?)\b/i,
  /\btake\s+(\d+[a-z]?)\b/i,
  /\bmix\s+(\d+[a-z]?)\b/i,
  /\bedit\s+(\d+[a-z]?)\b/i,
  /\bfinal\s+(\d+[a-z]?)\b/i
];

function baseTitleText(value: string): string {
  let cleaned = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[’‘]/g, "'")
    .replace(/[_]+/g, " ")
    .replace(ARTIST_PREFIX_PATTERN, "")
    .replace(ASSET_MARKER_PATTERN, " ");
  for (const pattern of VERSION_PATTERNS) cleaned = cleaned.replace(pattern, " ");
  return cleaned
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

export function normalizeSongTitle(value: string): string {
  return baseTitleText(value)
    .replace(/\b(the)\b/gi, " ")
    .replace(/\s+/g, "-");
}

function displayTitleFromNormalized(normalized: string): string {
  return normalized
    .split("-")
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(" ");
}

function detectDocumentTitle(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const first = lines.find((line) => line.length >= 2 && line.length <= 120);
  if (!first) return undefined;
  const cleaned = first.replace(/^#+\s*/, "").replace(/^(title|song)\s*:\s*/i, "").trim();
  return cleaned || undefined;
}

export function detectMusicVersionLabel(value: string): string | undefined {
  const cleaned = value.replace(/\.[^.]+$/, "").replace(/[’‘]/g, "'").replace(/[_]+/g, " ");
  const labels: string[] = [];
  const markerMatches = [...cleaned.matchAll(ASSET_MARKER_PATTERN)].map((match) => match[0].toLowerCase());
  labels.push(...markerMatches);
  for (const pattern of VERSION_PATTERNS) {
    const match = cleaned.match(pattern);
    if (match?.[1]) labels.push(match[0].trim().replace(/^[-_\s]+/, ""));
  }
  const unique = [...new Set(labels.map((label) => label.replace(/\s+/g, " ").trim()).filter(Boolean))];
  return unique.length ? unique.join(", ") : undefined;
}

function inferAssetRole(category: string, mediaType: string, title: string, versionLabel?: string): MusicMetadataRecord["assetRole"] {
  const haystack = `${category} ${title} ${versionLabel ?? ""}`.toLowerCase();
  if (category === "Lyrics") return "lyrics";
  if (category === "Graphics" || mediaType === "graphics" || /\b(cover|artwork|graphic)\b/.test(haystack)) return "graphic";
  if (category === "Videos" || mediaType === "video" || /\bvideo\b/.test(haystack)) return "video";
  if (category === "Released" || /\b(released|distrokid|release)\b/.test(haystack)) return "release";
  if (category === "Masters" || /\b(master|mastered|remastered)\b/.test(haystack)) return "master";
  if (/\bdemo\b/.test(haystack)) return "demo";
  if (/\b(remix|mix)\b/.test(haystack)) return "remix";
  if (/\b(edit|radio edit)\b/.test(haystack)) return "edit";
  if (/\b(draft|revised)\b/.test(haystack)) return "draft";
  return "unknown";
}

function candidateReason(raw: z.infer<typeof musicRecordSchema>, versionLabel?: string): { rank?: number; reason?: string } {
  if (raw.media_type !== "audio") return {};
  const reasons: string[] = [];
  let rank = 100;
  const haystack = `${raw.relative_path} ${raw.title} ${versionLabel ?? ""}`.toLowerCase();
  if (/\b(master|mastered|remastered|final|released)\b/.test(haystack)) {
    rank -= 40;
    reasons.push("explicit master/final/released marker");
  }
  if (/\/(masters|released)\//i.test(`/${raw.relative_path}`)) {
    rank -= 25;
    reasons.push("located under Masters or Released");
  }
  if (/distrokid songs/i.test(raw.relative_path)) {
    rank -= 15;
    reasons.push("located under DistroKid Songs");
  }
  if ([".wav", ".aiff", ".aif"].includes(raw.extension.toLowerCase())) {
    rank -= 10;
    reasons.push("lossless audio format");
  }
  if (raw.logical_size_bytes > 40 * 1024 * 1024) {
    rank -= 5;
    reasons.push("larger PCM-size file");
  }
  return {
    rank: Math.max(1, rank),
    reason: reasons.length ? reasons.join("; ") : "audio version requiring review; no authoritative release marker"
  };
}

export function deriveMusicTitleMetadata(raw: {
  file_name: string;
  title: string;
  category: string;
  media_type: string;
  extension: string;
  relative_path: string;
  logical_size_bytes: number;
  extracted_text?: string;
}) {
  const detectedDocumentTitle = raw.media_type === "document" ? detectDocumentTitle(raw.extracted_text) : undefined;
  const normalizedSongTitle = normalizeSongTitle(raw.title || raw.file_name);
  const documentNormalized = detectedDocumentTitle ? normalizeSongTitle(detectedDocumentTitle) : undefined;
  const finalNormalized = documentNormalized && documentNormalized.length >= 3 ? documentNormalized : normalizedSongTitle;
  const versionLabel = detectMusicVersionLabel(raw.file_name);
  const candidate = candidateReason({
    logical_id: "music-derived-placeholder",
    file_name: raw.file_name,
    relative_path: raw.relative_path,
    parent_folder: "",
    category: raw.category,
    extension: raw.extension,
    media_type: raw.media_type as "document" | "audio" | "graphics" | "video",
    logical_size_bytes: raw.logical_size_bytes,
    modified_time: "1970-01-01T00:00:00.000Z",
    title: raw.title,
    normalized_song_title: finalNormalized,
    read_status: "metadata_only",
    extraction_status: "metadata_only"
  }, versionLabel);
  return {
    canonicalTitle: displayTitleFromNormalized(finalNormalized),
    normalizedSongTitle: finalNormalized,
    detectedDocumentTitle,
    titleAliases: detectedDocumentTitle && normalizeSongTitle(detectedDocumentTitle) !== normalizedSongTitle ? [detectedDocumentTitle] : [],
    groupingConfidence: detectedDocumentTitle ? "normalized" as const : "normalized" as const,
    versionLabel,
    assetRole: inferAssetRole(raw.category, raw.media_type, raw.title, versionLabel),
    candidateRank: candidate.rank,
    candidateReason: candidate.reason
  };
}

function validateRecord(config: MusicCollectionConfig, raw: z.infer<typeof musicRecordSchema>): MusicMetadataRecord {
  const extension = raw.extension.toLowerCase();
  const mediaType = classifyMusicExtension(config, extension);
  if (mediaType !== raw.media_type) {
    throw new PolicyError("MUSIC_METADATA_INVALID", "Music media type does not match extension policy");
  }
  const absolutePath = raw.read_status === "missing" || raw.extraction_status === "missing"
    ? path.join(config.approvedRoot, raw.relative_path)
    : assertMusicPathAllowed(config, raw.relative_path);
  if (path.basename(raw.relative_path) !== raw.file_name) {
    throw new PolicyError("MUSIC_METADATA_INVALID", "Music file name does not match relative path");
  }

  const maxBytes = mediaType === "document"
    ? config.limits.maxDocumentExtractBytes
    : config.limits.maxBinaryMetadataBytes;
  const isTooLarge = raw.logical_size_bytes > maxBytes;
  if (isTooLarge && raw.extraction_status !== "skipped_size_limit") {
    throw new PolicyError("MUSIC_SIZE_LIMIT", "Oversized Music item must be marked skipped_size_limit");
  }
  if (mediaType !== "document" && raw.extracted_text) {
    throw new PolicyError("MUSIC_BINARY_TEXT_DENIED", "Binary Music assets cannot carry extracted text");
  }
  if (mediaType !== "document" && raw.read_status === "readable") {
    throw new PolicyError("MUSIC_BINARY_READ_DENIED", "Binary Music assets must be metadata-only");
  }

  const derived = deriveMusicTitleMetadata({
    file_name: raw.file_name,
    title: raw.title,
    category: raw.category,
    media_type: raw.media_type,
    extension: extension,
    relative_path: raw.relative_path,
    logical_size_bytes: raw.logical_size_bytes,
    extracted_text: raw.extracted_text
  });

  return {
    collectionId: config.collectionId,
    logicalId: raw.logical_id,
    fileName: raw.file_name,
    relativePath: raw.relative_path,
    absolutePath,
    parentFolder: raw.parent_folder,
    category: raw.category,
    extension,
    mediaType,
    logicalSizeBytes: raw.logical_size_bytes,
    modifiedTime: raw.modified_time,
    createdTime: raw.created_time,
    sha256: raw.sha256,
    title: raw.title,
    canonicalTitle: raw.canonical_title ?? derived.canonicalTitle,
    normalizedSongTitle: raw.normalized_song_title || derived.normalizedSongTitle,
    detectedDocumentTitle: raw.detected_document_title ?? derived.detectedDocumentTitle,
    titleAliases: raw.title_aliases ?? derived.titleAliases,
    groupingConfidence: raw.grouping_confidence ?? derived.groupingConfidence,
    versionMarker: raw.version_marker,
    versionLabel: raw.version_label ?? derived.versionLabel ?? raw.version_marker,
    assetRole: raw.asset_role ?? derived.assetRole,
    candidateRank: raw.candidate_rank ?? derived.candidateRank,
    candidateReason: raw.candidate_reason ?? derived.candidateReason,
    readStatus: isTooLarge ? "skipped" : raw.read_status,
    extractionStatus: isTooLarge ? "skipped_size_limit" : raw.extraction_status,
    citationUri: musicResourceId(raw.logical_id),
    extractedText: raw.extracted_text?.slice(0, config.limits.maxExtractedTextBytes)
  };
}

export class MusicMetadataRepository {
  readonly config: MusicCollectionConfig;
  readonly records: MusicMetadataRecord[];

  constructor(appConfig: AppConfig) {
    this.config = loadMusicConfig(appConfig);
    const musicArchive = appConfig.musicArchive;
    if (!musicArchive?.metadataPath) {
      throw new PolicyError("MUSIC_METADATA_MISSING", "Music metadata path is not configured");
    }
    const rawRecords = readMusicRecords(musicArchive.metadataPath);
    assertUnique(rawRecords.map((record) => record.logical_id), "DUPLICATE_MUSIC_LOGICAL_ID");
    this.records = rawRecords.map((record) => validateRecord(this.config, record));
  }

  collection() {
    return {
      id: this.config.collectionId,
      title: this.config.displayName,
      description: "Read-only Synology Music archive collection.",
      classification: this.config.classification
    };
  }

  byResourceId(resourceId: string): MusicMetadataRecord | undefined {
    return this.records.find((record) => record.citationUri === resourceId);
  }
}

export function compareMusicManifests(previous: MusicMetadataRecord[], current: MusicMetadataRecord[]): MusicRefreshChange[] {
  const previousById = new Map(previous.map((record) => [record.logicalId, record]));
  const currentById = new Map(current.map((record) => [record.logicalId, record]));
  const changes: MusicRefreshChange[] = [];

  for (const record of current) {
    const before = previousById.get(record.logicalId);
    if (!before) {
      changes.push({ logicalId: record.logicalId, relativePath: record.relativePath, status: "added" });
    } else if (
      before.relativePath !== record.relativePath ||
      before.logicalSizeBytes !== record.logicalSizeBytes ||
      before.modifiedTime !== record.modifiedTime
    ) {
      changes.push({ logicalId: record.logicalId, relativePath: record.relativePath, status: "changed" });
    } else {
      changes.push({ logicalId: record.logicalId, relativePath: record.relativePath, status: "unchanged" });
    }
  }

  for (const record of previous) {
    if (!currentById.has(record.logicalId)) {
      changes.push({ logicalId: record.logicalId, relativePath: record.relativePath, status: "missing" });
    }
  }

  return changes;
}

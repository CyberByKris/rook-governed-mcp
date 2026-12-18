import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { AppConfig } from "../config/schema.js";
import { PolicyError } from "../policy/errors.js";
import type { MusicCollectionConfig } from "./types.js";

const extensionSchema = z.string().regex(/^\.[a-z0-9]+$/);

const rawMusicConfigSchema = z.object({
  collection: z.object({
    collection_id: z.literal("music-archive"),
    display_name: z.string().min(1),
    classification: z.enum(["test", "internal", "restricted"]),
    source_mode: z.enum(["fixture", "real"]),
    approved_root: z.string().min(1).refine((value) => value.startsWith("/"), "approved root must be absolute"),
    read_only: z.literal(true)
  }).passthrough(),
  allowed_file_types: z.object({
    documents_and_lyrics: z.array(extensionSchema).min(1),
    audio_metadata_only: z.array(extensionSchema).min(1),
    graphics_metadata_only: z.array(extensionSchema).min(1),
    video_metadata_only: z.array(extensionSchema).min(1)
  }).strict(),
  exclusions: z.object({
    prune_names: z.array(z.string().min(1)),
    prune_extensions: z.array(extensionSchema),
    skip_hidden_dotfiles_by_default: z.boolean(),
    skip_broken_symlinks: z.boolean()
  }).strict(),
  limits: z.object({
    max_document_extract_bytes: z.number().int().positive(),
    max_extracted_text_bytes: z.number().int().positive(),
    max_binary_metadata_bytes: z.number().int().positive(),
    max_results: z.number().int().positive().max(25),
    max_read_characters: z.number().int().positive().max(50000)
  }).passthrough(),
  symlinks: z.object({
    follow_symlinks: z.literal(false),
    allow_symlink_metadata_inside_root: z.boolean(),
    reject_targets_outside_approved_root: z.boolean(),
    skip_broken_symlinks: z.boolean()
  }).strict()
}).passthrough();

export function hasMusicArchive(contextConfig: AppConfig): boolean {
  return contextConfig.musicArchive?.enabled === true;
}

function projectRoot(): string {
  return process.cwd();
}

function expandProjectRoot(value: string): string {
  return value.replaceAll("${PROJECT_ROOT}", projectRoot());
}

export function loadMusicConfig(contextConfig: AppConfig): MusicCollectionConfig {
  const musicArchive = contextConfig.musicArchive;
  if (!musicArchive?.enabled) {
    throw new PolicyError("MUSIC_COLLECTION_DISABLED", "Music archive collection is not enabled");
  }
  if (!fs.existsSync(musicArchive.configPath)) {
    throw new PolicyError("MUSIC_CONFIG_MISSING", "Music archive configuration is missing");
  }
  const raw = JSON.parse(fs.readFileSync(musicArchive.configPath, "utf8")) as unknown;
  const expanded = typeof raw === "object" && raw
    ? JSON.parse(JSON.stringify(raw).replaceAll("${PROJECT_ROOT}", projectRoot())) as unknown
    : raw;
  const parsed = rawMusicConfigSchema.parse(expanded);
  if (parsed.collection.source_mode === "real" && !musicArchive.allowRealSource) {
    throw new PolicyError("REAL_MUSIC_SOURCE_DISABLED", "Real Music source access is disabled");
  }
  return {
    collectionId: parsed.collection.collection_id,
    displayName: parsed.collection.display_name,
    classification: parsed.collection.classification,
    sourceMode: parsed.collection.source_mode,
    approvedRoot: expandProjectRoot(parsed.collection.approved_root),
    readOnly: parsed.collection.read_only,
    allowedFileTypes: {
      documentsAndLyrics: parsed.allowed_file_types.documents_and_lyrics,
      audioMetadataOnly: parsed.allowed_file_types.audio_metadata_only,
      graphicsMetadataOnly: parsed.allowed_file_types.graphics_metadata_only,
      videoMetadataOnly: parsed.allowed_file_types.video_metadata_only
    },
    exclusions: {
      pruneNames: parsed.exclusions.prune_names,
      pruneExtensions: parsed.exclusions.prune_extensions,
      skipHiddenDotfilesByDefault: parsed.exclusions.skip_hidden_dotfiles_by_default,
      skipBrokenSymlinks: parsed.exclusions.skip_broken_symlinks
    },
    limits: {
      maxDocumentExtractBytes: parsed.limits.max_document_extract_bytes,
      maxExtractedTextBytes: parsed.limits.max_extracted_text_bytes,
      maxBinaryMetadataBytes: parsed.limits.max_binary_metadata_bytes,
      maxResults: parsed.limits.max_results,
      maxReadCharacters: parsed.limits.max_read_characters
    },
    symlinks: {
      followSymlinks: parsed.symlinks.follow_symlinks,
      allowSymlinkMetadataInsideRoot: parsed.symlinks.allow_symlink_metadata_inside_root,
      rejectTargetsOutsideApprovedRoot: parsed.symlinks.reject_targets_outside_approved_root,
      skipBrokenSymlinks: parsed.symlinks.skip_broken_symlinks
    }
  };
}

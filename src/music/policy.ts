import fs from "node:fs";
import path from "node:path";
import { PolicyError } from "../policy/errors.js";
import { assertAllowedRoot } from "../policy/pathPolicy.js";
import type { MusicCollectionConfig } from "./types.js";

function hasTraversal(input: string): boolean {
  return input.split(/[\\/]+/).includes("..");
}

function hasScheme(input: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input);
}

function isHiddenPath(relativePath: string): boolean {
  return relativePath.split(/[\\/]+/).some((part) => part.startsWith("."));
}

export function assertMusicPathAllowed(config: MusicCollectionConfig, relativePath: string): string {
  if (!relativePath || relativePath.includes("\0") || path.isAbsolute(relativePath) || hasScheme(relativePath) || hasTraversal(relativePath)) {
    throw new PolicyError("MUSIC_PATH_DENIED", "Music paths must be metadata-controlled relative paths");
  }

  const parts = relativePath.split(/[\\/]+/);
  if (config.exclusions.skipHiddenDotfilesByDefault && isHiddenPath(relativePath)) {
    throw new PolicyError("MUSIC_PATH_EXCLUDED", "Hidden Music paths are excluded");
  }
  if (parts.some((part) => config.exclusions.pruneNames.includes(part))) {
    throw new PolicyError("MUSIC_PATH_EXCLUDED", "Music path is excluded by name");
  }
  if (parts.some((part) => config.exclusions.pruneExtensions.includes(path.extname(part).toLowerCase()))) {
    throw new PolicyError("MUSIC_PATH_EXCLUDED", "Music path is excluded by extension");
  }

  const realRoot = assertAllowedRoot(config.approvedRoot);
  const candidate = path.resolve(realRoot, path.normalize(relativePath));
  if (candidate !== realRoot && !candidate.startsWith(`${realRoot}${path.sep}`)) {
    throw new PolicyError("MUSIC_PATH_OUTSIDE_ROOT", "Music path resolves outside the approved root");
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(candidate);
  } catch {
    throw new PolicyError("MUSIC_PATH_MISSING", "Music source path does not exist");
  }
  if (stat.isSymbolicLink()) {
    let target: string;
    try {
      target = fs.realpathSync(candidate);
    } catch {
      throw new PolicyError("MUSIC_BROKEN_SYMLINK_DENIED", "Broken symlinks are denied");
    }
    if (target !== realRoot && !target.startsWith(`${realRoot}${path.sep}`)) {
      throw new PolicyError("MUSIC_SYMLINK_DENIED", "Symlink target is outside the approved root");
    }
    throw new PolicyError("MUSIC_SYMLINK_DENIED", "Symlinks are denied");
  }
  return candidate;
}

export function classifyMusicExtension(config: MusicCollectionConfig, extension: string): "document" | "audio" | "graphics" | "video" {
  const ext = extension.toLowerCase();
  if (config.allowedFileTypes.documentsAndLyrics.includes(ext)) return "document";
  if (config.allowedFileTypes.audioMetadataOnly.includes(ext)) return "audio";
  if (config.allowedFileTypes.graphicsMetadataOnly.includes(ext)) return "graphics";
  if (config.allowedFileTypes.videoMetadataOnly.includes(ext)) return "video";
  throw new PolicyError("MUSIC_EXTENSION_DENIED", "Music file extension is not allowed");
}

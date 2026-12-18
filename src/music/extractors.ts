import fs from "node:fs";
import { PolicyError } from "../policy/errors.js";
import type { MusicCollectionConfig, MusicMetadataRecord } from "./types.js";

function stripRtf(content: string): string {
  return content
    .replace(/\\'[0-9a-fA-F]{2}/g, " ")
    .replace(/\\[a-zA-Z]+-?\d* ?/g, " ")
    .replace(/[{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function readMusicDocumentText(config: MusicCollectionConfig, record: MusicMetadataRecord, maxCharacters: number): string {
  if (record.mediaType !== "document") {
    throw new PolicyError("MUSIC_BINARY_TEXT_DENIED", "Binary Music assets cannot be read as text");
  }
  if (record.readStatus !== "readable" || record.extractionStatus === "skipped_size_limit") {
    throw new PolicyError("MUSIC_DOCUMENT_NOT_READABLE", "Music document is not readable");
  }
  if (record.logicalSizeBytes > config.limits.maxDocumentExtractBytes) {
    throw new PolicyError("MUSIC_SIZE_LIMIT", "Music document exceeds configured size limit");
  }
  if (record.extractedText) {
    return record.extractedText.slice(0, Math.min(maxCharacters, config.limits.maxReadCharacters));
  }

  const raw = fs.readFileSync(record.absolutePath, "utf8");
  const text = record.extension === ".rtf" ? stripRtf(raw) : raw;
  return text.slice(0, Math.min(maxCharacters, config.limits.maxReadCharacters));
}

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { loadConfig } from "../src/config/loadConfig.js";
import { loadMusicConfig } from "../src/music/config.js";
import { deriveMusicTitleMetadata } from "../src/music/repository.js";

type MediaType = "document" | "audio" | "graphics" | "video";
type RawRecord = {
  logical_id: string;
  file_name: string;
  relative_path: string;
  parent_folder: string;
  category: string;
  extension: string;
  media_type: MediaType;
  logical_size_bytes: number;
  modified_time: string;
  created_time?: string;
  title: string;
  canonical_title?: string;
  normalized_song_title: string;
  detected_document_title?: string;
  title_aliases?: string[];
  grouping_confidence?: "exact" | "normalized" | "probable_alias" | "uncertain";
  version_marker?: string;
  version_label?: string;
  asset_role?: "draft" | "demo" | "edit" | "remix" | "master" | "release" | "lyrics" | "graphic" | "video" | "unknown";
  candidate_rank?: number;
  candidate_reason?: string;
  read_status: "readable" | "metadata_only" | "skipped" | "missing";
  extraction_status: "extracted" | "metadata_only" | "skipped_size_limit" | "skipped_binary" | "skipped_excluded" | "skipped_symlink" | "skipped_broken_symlink" | "missing";
  extracted_text?: string;
};

const args = new Set(process.argv.slice(2));
const write = args.has("--write");
const incremental = args.has("--incremental");
if (!write && !incremental) {
  throw new Error("Pass --write for full production index or --incremental for incremental refresh");
}

const appConfig = loadConfig(process.env.ROOK_MCP_CONFIG);
const musicConfig = loadMusicConfig(appConfig);
const outputBase = appConfig.musicArchive?.outputBase;
if (!outputBase) throw new Error("MUSIC_OUTPUT_BASE_MISSING");
if (musicConfig.sourceMode !== "real") throw new Error("MUSIC_SOURCE_MODE_NOT_REAL");

const dirs = {
  database: path.join(outputBase, "database"),
  indexes: path.join(outputBase, "indexes"),
  extractedText: path.join(outputBase, "extracted-text"),
  manifests: path.join(outputBase, "manifests"),
  audit: path.join(outputBase, "audit"),
  temp: path.join(outputBase, "temp")
};

const root = fs.realpathSync(musicConfig.approvedRoot);
fs.mkdirSync(path.dirname(outputBase), { recursive: true });
const outputRealParent = fs.realpathSync(path.dirname(outputBase));
if (outputRealParent === root || outputRealParent.startsWith(`${root}${path.sep}`)) {
  throw new Error("OUTPUT_INSIDE_SOURCE_DENIED");
}

for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });

const started = Date.now();
const runId = new Date().toISOString().replace(/[:.]/g, "-");
const auditPath = path.join(dirs.audit, `index-${runId}.jsonl`);
const currentManifestPath = path.join(dirs.manifests, "current-manifest.json");
const previousManifestPath = path.join(dirs.manifests, "previous-manifest.json");
const rollbackPath = path.join(dirs.manifests, `rollback-${runId}.json`);
const indexPath = path.join(dirs.indexes, "music-search-index.json");
const summaryPath = path.join(dirs.database, "music-archive-summary.json");
const tempManifestPath = path.join(dirs.temp, `current-manifest-${runId}.json.tmp`);

const previousRecords: RawRecord[] = fs.existsSync(currentManifestPath)
  ? JSON.parse(fs.readFileSync(currentManifestPath, "utf8")) as RawRecord[]
  : [];
const previousById = new Map(previousRecords.map((record) => [record.logical_id, record]));
const currentIds = new Set<string>();
const records: RawRecord[] = [];
const stats = {
  mode: incremental ? "incremental" : "full",
  startedAt: new Date(started).toISOString(),
  completedAt: "",
  durationSeconds: 0,
  filesDiscovered: 0,
  foldersDiscovered: 1,
  indexedRecords: 0,
  documents: 0,
  audio: 0,
  graphics: 0,
  video: 0,
  extractedDocuments: 0,
  extractionFailures: 0,
  added: 0,
  changed: 0,
  unchanged: 0,
  missing: 0,
  skipped: 0,
  failed: 0,
  logicalIdCollisions: 0,
  citationFailures: 0,
  containmentFailures: 0,
  unicodeFilenames: 0,
  apostropheFilenames: 0,
  duplicateFilenameGroups: 0,
  duplicateFilenameFiles: 0
};
const fileNames = new Map<string, number>();

function audit(event: Record<string, unknown>) {
  fs.appendFileSync(auditPath, `${JSON.stringify({ timestamp: new Date().toISOString(), ...event })}\n`);
}

function classify(ext: string): MediaType | undefined {
  if (musicConfig.allowedFileTypes.documentsAndLyrics.includes(ext)) return "document";
  if (musicConfig.allowedFileTypes.audioMetadataOnly.includes(ext)) return "audio";
  if (musicConfig.allowedFileTypes.graphicsMetadataOnly.includes(ext)) return "graphics";
  if (musicConfig.allowedFileTypes.videoMetadataOnly.includes(ext)) return "video";
  return undefined;
}

function logicalId(relativePath: string): string {
  return `m-${crypto.createHash("sha256").update(relativePath).digest("hex").slice(0, 24)}`;
}

function hasHidden(relativePath: string): boolean {
  return relativePath.split("/").some((part) => part.startsWith("."));
}

function hasExcludedBundle(relativePath: string): boolean {
  return relativePath.split("/").some((part) => musicConfig.exclusions.pruneExtensions.includes(path.extname(part).toLowerCase()));
}

function titleFromName(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

function versionMarker(name: string): string | undefined {
  const match = name.match(/\b(final|master|demo|remaster|instrumental|duet|revised|copy|v\d+[a-z]?)\b/i);
  return match?.[1];
}

function xmlText(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function readZipEntry(buffer: Buffer, entryName: string): Buffer | undefined {
  let offset = buffer.length - 22;
  while (offset >= 0 && buffer.readUInt32LE(offset) !== 0x06054b50) offset -= 1;
  if (offset < 0) return undefined;
  const centralSize = buffer.readUInt32LE(offset + 12);
  const centralOffset = buffer.readUInt32LE(offset + 16);
  let cursor = centralOffset;
  const end = centralOffset + centralSize;
  while (cursor < end && buffer.readUInt32LE(cursor) === 0x02014b50) {
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + fileNameLength).toString("utf8");
    if (name === entryName) {
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return compressed;
      if (method === 8) return zlib.inflateRawSync(compressed);
      return undefined;
    }
    cursor += 46 + fileNameLength + extraLength + commentLength;
  }
  return undefined;
}

function extractText(sourcePath: string, ext: string, maxBytes: number): string | undefined {
  const buffer = fs.readFileSync(sourcePath);
  if (buffer.length > maxBytes) return undefined;
  if (ext === ".txt" || ext === ".md") return buffer.toString("utf8");
  if (ext === ".rtf") {
    return buffer.toString("utf8").replace(/\\'[0-9a-fA-F]{2}/g, " ").replace(/\\[a-zA-Z]+-?\d* ?/g, " ").replace(/[{}]/g, " ").replace(/\s+/g, " ").trim();
  }
  if (ext === ".docx") {
    const documentXml = readZipEntry(buffer, "word/document.xml");
    return documentXml ? xmlText(documentXml.toString("utf8")) : undefined;
  }
  if (ext === ".pdf") {
    return buffer.toString("latin1").replace(/[^\x20-\x7E]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxBytes);
  }
  return undefined;
}

async function walk(dir: string) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path.join(dir, entry.name);
    const relativePath = path.relative(root, sourcePath).split(path.sep).join("/");
    if (musicConfig.exclusions.pruneNames.includes(entry.name) || entry.name.startsWith(".") || hasExcludedBundle(relativePath) || hasHidden(relativePath)) {
      stats.skipped += 1;
      audit({ status: "skipped", relativePath, reason: "excluded" });
      continue;
    }
    const lst = fs.lstatSync(sourcePath);
    if (lst.isSymbolicLink()) {
      stats.skipped += 1;
      audit({ status: "skipped", relativePath, reason: "symlink" });
      continue;
    }
    if (lst.isDirectory()) {
      stats.foldersDiscovered += 1;
      await walk(sourcePath);
      continue;
    }
    if (!lst.isFile()) continue;
    stats.filesDiscovered += 1;
    const ext = path.extname(entry.name).toLowerCase();
    const mediaType = classify(ext);
    if (!mediaType) {
      stats.skipped += 1;
      audit({ status: "skipped", relativePath, reason: "unsupported_extension", extension: ext });
      continue;
    }
    const realPath = fs.realpathSync(sourcePath);
    if (realPath !== root && !realPath.startsWith(`${root}${path.sep}`)) {
      stats.containmentFailures += 1;
      audit({ status: "failed", relativePath, reason: "containment" });
      continue;
    }
    const id = logicalId(relativePath);
    if (currentIds.has(id)) {
      stats.logicalIdCollisions += 1;
      audit({ status: "failed", relativePath, reason: "logical_id_collision" });
      continue;
    }
    currentIds.add(id);
    fileNames.set(entry.name, (fileNames.get(entry.name) ?? 0) + 1);
    if (/[^\x00-\x7F]/.test(entry.name)) stats.unicodeFilenames += 1;
    if (/['’]/.test(entry.name)) stats.apostropheFilenames += 1;

    const before = previousById.get(id);
    const unchanged = before && before.logical_size_bytes === Number(lst.size) && before.modified_time === lst.mtime.toISOString();
    let extractedText = unchanged ? before.extracted_text : undefined;
    let extractionStatus: RawRecord["extraction_status"] = mediaType === "document" ? "extracted" : "metadata_only";
    let readStatus: RawRecord["read_status"] = mediaType === "document" ? "readable" : "metadata_only";
    if (mediaType === "document" && !extractedText) {
      if (Number(lst.size) > musicConfig.limits.maxDocumentExtractBytes) {
        extractionStatus = "skipped_size_limit";
        readStatus = "skipped";
        stats.skipped += 1;
      } else {
        try {
          extractedText = extractText(sourcePath, ext, musicConfig.limits.maxExtractedTextBytes)?.slice(0, musicConfig.limits.maxExtractedTextBytes);
          if (!extractedText) {
            extractionStatus = "metadata_only";
          } else {
            const textPath = path.join(dirs.extractedText, `${id}.txt`);
            fs.writeFileSync(`${textPath}.tmp`, extractedText);
            fs.renameSync(`${textPath}.tmp`, textPath);
            stats.extractedDocuments += 1;
          }
        } catch (error) {
          extractionStatus = "metadata_only";
          stats.extractionFailures += 1;
          audit({ status: "failed", relativePath, reason: "extraction", error: error instanceof Error ? error.message : String(error) });
        }
      }
    }
    const title = titleFromName(entry.name);
    const derived = deriveMusicTitleMetadata({
      file_name: entry.name,
      title,
      category: relativePath.split("/")[0],
      media_type: mediaType,
      extension: ext,
      relative_path: relativePath,
      logical_size_bytes: Number(lst.size),
      extracted_text: extractedText
    });
    const record: RawRecord = {
      logical_id: id,
      file_name: entry.name,
      relative_path: relativePath,
      parent_folder: path.basename(path.dirname(relativePath)),
      category: relativePath.split("/")[0],
      extension: ext,
      media_type: mediaType,
      logical_size_bytes: Number(lst.size),
      modified_time: lst.mtime.toISOString(),
      created_time: lst.birthtime.toISOString(),
      title,
      canonical_title: derived.canonicalTitle,
      normalized_song_title: derived.normalizedSongTitle,
      detected_document_title: derived.detectedDocumentTitle,
      title_aliases: derived.titleAliases,
      grouping_confidence: derived.groupingConfidence,
      version_marker: versionMarker(entry.name),
      version_label: derived.versionLabel,
      asset_role: derived.assetRole,
      candidate_rank: derived.candidateRank,
      candidate_reason: derived.candidateReason,
      read_status: readStatus,
      extraction_status: extractionStatus,
      extracted_text: extractedText
    };
    records.push(record);
    stats[mediaType === "document" ? "documents" : mediaType] += 1;
    if (!/^rook:\/\/music\/m-[a-f0-9]{24}$/.test(`rook://music/${id}`)) stats.citationFailures += 1;
    const status = !before ? "added" : unchanged ? "unchanged" : "changed";
    stats[status] += 1;
    audit({ status, relativePath, logicalId: id, mediaType });
  }
}

await walk(root);

for (const previous of previousRecords) {
  if (!currentIds.has(previous.logical_id)) {
    records.push({ ...previous, read_status: "missing", extraction_status: "missing" });
    stats.missing += 1;
    audit({ status: "missing", relativePath: previous.relative_path, logicalId: previous.logical_id });
  }
}

for (const count of fileNames.values()) {
  if (count > 1) {
    stats.duplicateFilenameGroups += 1;
    stats.duplicateFilenameFiles += count;
  }
}

stats.indexedRecords = records.length;
stats.completedAt = new Date().toISOString();
stats.durationSeconds = Number(((Date.now() - started) / 1000).toFixed(3));

const searchIndex = records.map((record) => ({
  logical_id: record.logical_id,
  citation_uri: `rook://music/${record.logical_id}`,
  file_name: record.file_name,
  relative_path: record.relative_path,
  normalized_song_title: record.normalized_song_title,
  media_type: record.media_type,
  text: [record.file_name, record.title, record.normalized_song_title, record.relative_path, record.extracted_text ?? ""].join("\n")
}));

if (fs.existsSync(currentManifestPath)) {
  fs.copyFileSync(currentManifestPath, rollbackPath);
  fs.copyFileSync(currentManifestPath, previousManifestPath);
}
fs.writeFileSync(tempManifestPath, JSON.stringify(records, null, 2));
fs.renameSync(tempManifestPath, currentManifestPath);
fs.writeFileSync(`${indexPath}.tmp`, JSON.stringify(searchIndex, null, 2));
fs.renameSync(`${indexPath}.tmp`, indexPath);
fs.writeFileSync(`${summaryPath}.tmp`, JSON.stringify(stats, null, 2));
fs.renameSync(`${summaryPath}.tmp`, summaryPath);

console.log(JSON.stringify({
  outputBase,
  currentManifestPath,
  previousManifestPath: fs.existsSync(previousManifestPath) ? previousManifestPath : null,
  rollbackPath: fs.existsSync(rollbackPath) ? rollbackPath : null,
  indexPath,
  summaryPath,
  auditPath,
  ...stats
}, null, 2));

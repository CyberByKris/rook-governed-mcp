import { parseLogicalId } from "../policy/logicalId.js";
import { PolicyError } from "../policy/errors.js";
import { auditedTool } from "../tools/audited.js";
import type { ToolContext } from "../tools/context.js";
import {
  analyzeSongReleaseReadinessInputSchema,
  getMusicAssetInputSchema,
  analyzeMusicAssetCoverageInputSchema,
  listCollectionsInputSchema,
  listSongAssetsInputSchema,
  queryMusicAssetsInputSchema,
  readMusicDocumentInputSchema,
  searchMusicArchiveInputSchema,
  type AnalyzeMusicAssetCoverageInput,
  type AnalyzeSongReleaseReadinessInput,
  type GetMusicAssetInput,
  type ListCollectionsInput,
  type ListSongAssetsInput,
  type QueryMusicAssetsInput,
  type ReadMusicDocumentInput,
  type SearchMusicArchiveInput
} from "../tools/schemas.js";
import { hasMusicArchive } from "./config.js";
import { readMusicDocumentText } from "./extractors.js";
import { MusicMetadataRepository, normalizeSongTitle } from "./repository.js";
import type { MusicMetadataRecord, MusicSearchResult } from "./types.js";

function repository(context: ToolContext): MusicMetadataRepository {
  return new MusicMetadataRepository(context.config);
}

function citation(repo: MusicMetadataRepository, record: MusicMetadataRecord) {
  return {
    resourceId: record.citationUri,
    title: record.title,
    collectionId: repo.config.collectionId,
    collectionName: repo.config.displayName,
    relativePath: record.relativePath,
    fileName: record.fileName,
    modifiedTime: record.modifiedTime,
    absolutePath: record.absolutePath
  };
}

function normalizeQuery(query: string, maxLength: number): string {
  if (query.length > maxLength) throw new PolicyError("QUERY_TOO_LARGE", "Query exceeds configured limit");
  return query.trim().toLowerCase();
}

function boundedResults(requested: number | undefined, configured: number): number {
  if (requested && requested > configured) throw new PolicyError("RESULT_COUNT_TOO_LARGE", "Requested result count exceeds configured limit");
  return requested ?? configured;
}

function normalizeExtension(extension: string): string {
  const trimmed = extension.trim().toLowerCase();
  return trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, "\"")
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchingExcerpt(text: string, query: string): string {
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  let index = lowerText.indexOf(lowerQuery);
  if (index < 0) {
    const normalizedQuery = normalizeSearchText(query);
    const tokens = normalizedQuery.split(" ").filter(Boolean);
    const firstToken = tokens[0];
    index = firstToken ? normalizeSearchText(text).indexOf(firstToken) : -1;
  }
  const start = index >= 0 ? Math.max(0, index - 80) : 0;
  const end = index >= 0 ? Math.min(text.length, index + query.length + 180) : Math.min(text.length, 260);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function musicRecordOutput(repo: MusicMetadataRepository, record: MusicMetadataRecord) {
  return {
    collectionId: repo.config.collectionId,
    collectionName: repo.config.displayName,
    logicalId: record.logicalId,
    resourceId: record.citationUri,
    fileName: record.fileName,
    relativePath: record.relativePath,
    absolutePath: record.absolutePath,
    parentFolder: record.parentFolder,
    category: record.category,
    extension: record.extension,
    mediaType: record.mediaType,
    logicalSizeBytes: record.logicalSizeBytes,
    modifiedTime: record.modifiedTime,
    createdTime: record.createdTime,
    title: record.title,
    canonicalTitle: record.canonicalTitle,
    normalizedSongTitle: record.normalizedSongTitle,
    detectedDocumentTitle: record.detectedDocumentTitle,
    titleAliases: record.titleAliases,
    groupingConfidence: record.groupingConfidence,
    versionMarker: record.versionMarker,
    versionLabel: record.versionLabel,
    assetRole: record.assetRole,
    candidateRank: record.candidateRank,
    candidateReason: record.candidateReason,
    readStatus: record.readStatus,
    extractionStatus: record.extractionStatus,
    citation: citation(repo, record)
  };
}

function titleTokens(value: string): string[] {
  return normalizeSongTitle(value)
    .split("-")
    .filter((token) => token && !["the", "that", "a", "an"].includes(token));
}

function groupMatchConfidence(record: MusicMetadataRecord, requestedTitle?: string, requestedNormalized?: string): "exact" | "normalized" | "probable_alias" | "uncertain" | undefined {
  const normalized = requestedNormalized || (requestedTitle ? normalizeSongTitle(requestedTitle) : undefined);
  if (!normalized && !requestedTitle) return "normalized";
  if (normalized && record.normalizedSongTitle === normalized) return "normalized";
  if (requestedTitle && record.title.toLowerCase() === requestedTitle.toLowerCase()) return "exact";
  const requestedTokens = titleTokens(requestedTitle ?? normalized ?? "");
  const recordTokens = titleTokens(record.detectedDocumentTitle ?? record.title);
  if (requestedTokens.length >= 2 && requestedTokens.join(" ") === recordTokens.join(" ")) return "probable_alias";
  const requestedSet = new Set(requestedTokens);
  const recordSet = new Set(recordTokens);
  const overlap = [...requestedSet].filter((token) => recordSet.has(token)).length;
  if (requestedTokens.length >= 2 && recordTokens.length >= 2 && overlap >= Math.max(2, Math.min(requestedTokens.length, recordTokens.length) - 1)) {
    return "probable_alias";
  }
  return undefined;
}

function strongerConfidence(values: Array<"exact" | "normalized" | "probable_alias" | "uncertain">): "exact" | "normalized" | "probable_alias" | "uncertain" {
  if (values.includes("exact")) return "exact";
  if (values.includes("normalized")) return "normalized";
  if (values.includes("probable_alias")) return "probable_alias";
  return "uncertain";
}

function groupRecords(repo: MusicMetadataRepository, input: { songTitle?: string; normalizedSongTitle?: string }) {
  const groups = new Map<string, Array<{ record: MusicMetadataRecord; confidence: "exact" | "normalized" | "probable_alias" | "uncertain" }>>();
  for (const record of repo.records) {
    const confidence = groupMatchConfidence(record, input.songTitle, input.normalizedSongTitle);
    if (!confidence) continue;
    const key = input.normalizedSongTitle || (input.songTitle ? normalizeSongTitle(input.songTitle) : record.normalizedSongTitle);
    const records = groups.get(key) ?? [];
    records.push({ record, confidence });
    groups.set(key, records);
  }
  if (input.songTitle || input.normalizedSongTitle) return groups;
  for (const record of repo.records) {
    const records = groups.get(record.normalizedSongTitle) ?? [];
    records.push({ record, confidence: "normalized" });
    groups.set(record.normalizedSongTitle, records);
  }
  return groups;
}

function alternateVersions(records: MusicMetadataRecord[]) {
  return records.filter((record, index, all) => {
    return all.some((other) => other.logicalId !== record.logicalId && (
      other.versionLabel !== record.versionLabel ||
      other.extension !== record.extension ||
      other.category !== record.category ||
      other.parentFolder !== record.parentFolder ||
      other.assetRole !== record.assetRole
    ));
  });
}

function exactDuplicates(records: MusicMetadataRecord[]) {
  const groups = new Map<string, MusicMetadataRecord[]>();
  for (const record of records) {
    const key = `${record.fileName}|${record.logicalSizeBytes}|${record.sha256 ?? ""}`;
    const values = groups.get(key) ?? [];
    values.push(record);
    groups.set(key, values);
  }
  return [...groups.values()].filter((values) => values.length > 1).flat();
}

function bucketBy(records: MusicMetadataRecord[]) {
  return {
    audio: records.filter((record) => record.mediaType === "audio"),
    lyrics: records.filter((record) => record.mediaType === "document" || record.category === "Lyrics"),
    graphics: records.filter((record) => record.mediaType === "graphics" || record.category === "Graphics"),
    video: records.filter((record) => record.mediaType === "video" || record.category === "Videos"),
    masters: records.filter((record) => record.category === "Masters" || record.assetRole === "master"),
    released: records.filter((record) => record.category === "Released" || record.assetRole === "release")
  };
}

function releaseReadinessOutput(repo: MusicMetadataRepository, input: { songTitle: string; maxAssets?: number }) {
  const groups = groupRecords(repo, { songTitle: input.songTitle });
  const first = [...groups.values()][0] ?? [];
  const records = first.map((item) => item.record).slice(0, input.maxAssets ?? repo.config.limits.maxResults);
  const confidences = first.map((item) => item.confidence);
  const buckets = bucketBy(records);
  const missingCategories = [
    ["audio", buckets.audio],
    ["lyrics", buckets.lyrics],
    ["graphics", buckets.graphics],
    ["video", buckets.video],
    ["masters", buckets.masters],
    ["released", buckets.released]
  ].filter(([, values]) => (values as MusicMetadataRecord[]).length === 0).map(([name]) => name as string);
  const aliases = [...new Set(records.flatMap((record) => record.titleAliases ?? []).concat(
    first.filter((item) => item.confidence === "probable_alias").map((item) => item.record.detectedDocumentTitle ?? item.record.title)
  ).filter((alias) => alias && normalizeSongTitle(alias) !== normalizeSongTitle(input.songTitle)))];
  const alternates = alternateVersions(records);
  const duplicates = exactDuplicates(records);
  const candidates = records
    .filter((record) => record.mediaType === "audio")
    .sort((a, b) => (a.candidateRank ?? 999) - (b.candidateRank ?? 999) || b.logicalSizeBytes - a.logicalSizeBytes)
    .map((record, index) => ({
      rank: index + 1,
      reason: record.candidateReason ?? "audio version requiring review; no authoritative release marker",
      asset: musicRecordOutput(repo, record)
    }));
  return {
    canonicalTitle: input.songTitle,
    normalizedSongTitle: normalizeSongTitle(input.songTitle),
    aliases,
    groupingConfidence: strongerConfidence(confidences.length ? confidences : ["uncertain"]),
    assets: records.map((record) => musicRecordOutput(repo, record)),
    assetsByCategory: {
      audio: buckets.audio.map((record) => musicRecordOutput(repo, record)),
      lyrics: buckets.lyrics.map((record) => musicRecordOutput(repo, record)),
      graphics: buckets.graphics.map((record) => musicRecordOutput(repo, record)),
      video: buckets.video.map((record) => musicRecordOutput(repo, record)),
      masters: buckets.masters.map((record) => musicRecordOutput(repo, record)),
      released: buckets.released.map((record) => musicRecordOutput(repo, record))
    },
    alternateVersions: alternates.map((record) => musicRecordOutput(repo, record)),
    exactDuplicates: duplicates.map((record) => musicRecordOutput(repo, record)),
    candidateRanking: candidates,
    missingCategories,
    manualReviewItems: [
      ...(aliases.length ? [`Review probable title aliases: ${aliases.join(", ")}`] : []),
      ...(candidates.length ? ["Candidate ranking is heuristic; no authoritative best file is selected."] : ["No audio candidate versions found."]),
      ...(missingCategories.length ? [`Missing categories: ${missingCategories.join(", ")}`] : [])
    ],
    citations: records.map((record) => citation(repo, record))
  };
}

export function listMusicCollections(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "list_music_collections", listCollectionsInputSchema, rawInput, async (input: ListCollectionsInput) => {
    context.authorizer.assertPersona(input.persona);
    if (!hasMusicArchive(context.config)) {
      return { output: { collections: [] }, resultCount: 0 };
    }
    const repo = repository(context);
    const collection = repo.collection();
    try {
      context.authorizer.assertAccess(input.persona, collection.id, collection.classification);
    } catch {
      return { output: { collections: [] }, resultCount: 0 };
    }
    return { output: { collections: [collection] }, resultCount: 1 };
  });
}

export function searchMusicArchive(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "search_music_archive", searchMusicArchiveInputSchema, rawInput, async (input: SearchMusicArchiveInput) => {
    context.authorizer.assertPersona(input.persona);
    const repo = repository(context);
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const query = normalizeQuery(input.query, context.config.limits.maxQueryLength);
    const maxResults = boundedResults(input.maxResults, Math.min(context.config.limits.maxResults, repo.config.limits.maxResults));
    const results: MusicSearchResult[] = [];

    for (const record of repo.records) {
      if (input.category && record.category !== input.category) continue;
      if (input.textOnly && (record.mediaType !== "document" || !record.extractedText)) continue;
      const haystack = input.textOnly
        ? (record.extractedText ?? "").toLowerCase()
        : [
          record.fileName,
          record.title,
          record.normalizedSongTitle,
          record.relativePath,
          record.extractedText ?? ""
        ].join("\n").toLowerCase();
      if (!haystack.includes(query)) continue;
      const text = input.textOnly ? (record.extractedText ?? "") : (record.extractedText ?? record.title);
      const lower = text.toLowerCase();
      const index = lower.indexOf(query);
      const start = index >= 0 ? Math.max(0, index - 80) : 0;
      const end = index >= 0 ? Math.min(text.length, index + query.length + 160) : Math.min(text.length, 240);
      results.push({
        resourceId: record.citationUri,
        collectionId: repo.config.collectionId,
        collectionName: repo.config.displayName,
        title: record.title,
        fileName: record.fileName,
        relativePath: record.relativePath,
        absolutePath: record.absolutePath,
        modifiedTime: record.modifiedTime,
        mediaType: record.mediaType,
        category: record.category,
        excerpt: text.slice(start, end).replace(/\s+/g, " ").trim(),
        score: index >= 0 ? 1 : 0.5,
        citation: citation(repo, record)
      });
    }

    const limited = results.sort((a, b) => b.score - a.score).slice(0, maxResults);
    return { output: { results: limited, citations: limited.map((result) => result.citation) }, resultCount: limited.length };
  });
}

export function queryMusicAssets(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "query_music_assets", queryMusicAssetsInputSchema, rawInput, async (input: QueryMusicAssetsInput) => {
    context.authorizer.assertPersona(input.persona);
    const repo = repository(context);
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const maxResults = boundedResults(input.maxResults, Math.min(context.config.limits.maxResults, repo.config.limits.maxResults));
    const extension = input.extension ? normalizeExtension(input.extension) : undefined;
    const titlePathText = input.titlePathText?.trim().toLowerCase();
    const extractedText = input.extractedText?.trim();
    const normalizedExtractedText = extractedText ? normalizeSearchText(extractedText) : undefined;
    const results: Array<ReturnType<typeof musicRecordOutput> & { excerpt?: string }> = [];

    for (const record of repo.records) {
      if (extension && record.extension !== extension) continue;
      if (input.mediaType && record.mediaType !== input.mediaType) continue;
      if (input.category && record.category !== input.category) continue;
      if (input.minimumSizeBytes !== undefined && record.logicalSizeBytes < input.minimumSizeBytes) continue;
      if (input.maximumSizeBytes !== undefined && record.logicalSizeBytes > input.maximumSizeBytes) continue;
      if (input.modifiedAfter && record.modifiedTime < input.modifiedAfter) continue;
      if (input.modifiedBefore && record.modifiedTime > input.modifiedBefore) continue;
      if (titlePathText) {
        const haystack = [record.fileName, record.title, record.relativePath, record.normalizedSongTitle].join("\n").toLowerCase();
        if (!haystack.includes(titlePathText)) continue;
      }
      if (extractedText) {
        if (record.mediaType !== "document" || record.readStatus !== "readable" || !record.extractedText) continue;
        if (!normalizeSearchText(record.extractedText).includes(normalizedExtractedText ?? "")) continue;
      }
      results.push({
        ...musicRecordOutput(repo, record),
        ...(extractedText && record.extractedText ? { excerpt: matchingExcerpt(record.extractedText, extractedText) } : {})
      });
    }

    const limited = results.slice(0, maxResults);
    return {
      output: {
        results: limited,
        citations: limited.map((record) => record.citation)
      },
      resultCount: limited.length
    };
  });
}

export function readMusicDocument(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "read_music_document", readMusicDocumentInputSchema, rawInput, async (input: ReadMusicDocumentInput) => {
    const parsed = parseLogicalId(input.resourceId);
    if (parsed.kind !== "music") throw new PolicyError("MALFORMED_LOGICAL_ID", "Expected music resource ID");
    const repo = repository(context);
    const record = repo.byResourceId(input.resourceId);
    if (!record) throw new PolicyError("RESOURCE_MISSING", "Music metadata not found");
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const maxCharacters = Math.min(input.maxCharacters ?? repo.config.limits.maxReadCharacters, repo.config.limits.maxReadCharacters);
    const content = readMusicDocumentText(repo.config, record, maxCharacters);
    return {
      output: {
        ...musicRecordOutput(repo, record),
        content
      },
      resultCount: 1,
      logicalResourceId: record.citationUri
    };
  });
}

export function getMusicAsset(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "get_music_asset", getMusicAssetInputSchema, rawInput, async (input: GetMusicAssetInput) => {
    const parsed = parseLogicalId(input.resourceId);
    if (parsed.kind !== "music") throw new PolicyError("MALFORMED_LOGICAL_ID", "Expected music resource ID");
    const repo = repository(context);
    const record = repo.byResourceId(input.resourceId);
    if (!record) throw new PolicyError("RESOURCE_MISSING", "Music metadata not found");
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    return {
      output: {
        ...musicRecordOutput(repo, record),
        fileReference: {
          mode: "metadata_only",
          absolutePath: record.absolutePath
        }
      },
      resultCount: 1,
      logicalResourceId: record.citationUri
    };
  });
}

export function listSongAssets(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "list_song_assets", listSongAssetsInputSchema, rawInput, async (input: ListSongAssetsInput) => {
    context.authorizer.assertPersona(input.persona);
    const repo = repository(context);
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const groups = groupRecords(repo, input);
    const outputGroups = [...groups.entries()].map(([normalizedSongTitle, grouped]) => {
      const records = grouped.map((item) => item.record);
      const confidences = grouped.map((item) => item.confidence);
      const aliases = [...new Set(records.flatMap((record) => record.titleAliases ?? []).concat(
        grouped.filter((item) => item.confidence === "probable_alias").map((item) => item.record.detectedDocumentTitle ?? item.record.title)
      ).filter(Boolean) as string[])];
      return {
      normalizedSongTitle,
      grouping: "inferred_from_filename" as const,
      groupingConfidence: strongerConfidence(confidences),
      canonicalTitle: records[0]?.canonicalTitle ?? normalizedSongTitle,
      aliases,
      alternateVersions: alternateVersions(records).map((record) => musicRecordOutput(repo, record)),
      exactDuplicates: exactDuplicates(records).map((record) => musicRecordOutput(repo, record)),
      assets: records.map((record) => musicRecordOutput(repo, record))
    };
    });
    return { output: { groups: outputGroups }, resultCount: outputGroups.length };
  });
}

export function analyzeSongReleaseReadiness(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "analyze_song_release_readiness", analyzeSongReleaseReadinessInputSchema, rawInput, async (input: AnalyzeSongReleaseReadinessInput) => {
    context.authorizer.assertPersona(input.persona);
    const repo = repository(context);
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const output = releaseReadinessOutput(repo, input);
    return { output, resultCount: output.assets.length };
  });
}

export function analyzeMusicAssetCoverage(context: ToolContext, rawInput: unknown) {
  return auditedTool(context, "analyze_music_asset_coverage", analyzeMusicAssetCoverageInputSchema, rawInput, async (input: AnalyzeMusicAssetCoverageInput) => {
    context.authorizer.assertPersona(input.persona);
    const repo = repository(context);
    context.authorizer.assertAccess(input.persona, repo.config.collectionId, repo.config.classification);
    const maxGroups = boundedResults(input.maxGroups, Math.min(context.config.limits.maxResults, repo.config.limits.maxResults));
    const groups = new Map<string, MusicMetadataRecord[]>();

    for (const record of repo.records) {
      const records = groups.get(record.normalizedSongTitle) ?? [];
      records.push(record);
      groups.set(record.normalizedSongTitle, records);
    }

    const outputGroups = [...groups.entries()].map(([normalizedSongTitle, records]) => {
      const mediaTypeCounts: Record<string, number> = { document: 0, audio: 0, graphics: 0, video: 0 };
      const categoryCounts: Record<string, number> = { Songs: 0, Lyrics: 0, Graphics: 0, Videos: 0, Masters: 0, Released: 0, Archive: 0 };
      for (const record of records) {
        mediaTypeCounts[record.mediaType] = (mediaTypeCounts[record.mediaType] ?? 0) + 1;
        categoryCounts[record.category] = (categoryCounts[record.category] ?? 0) + 1;
      }
      const presentMediaTypes = Object.entries(mediaTypeCounts).filter(([, count]) => count > 0).map(([type]) => type);
      const presentCategories = Object.entries(categoryCounts).filter(([, count]) => count > 0).map(([category]) => category);
      const missingMediaTypes = Object.entries(mediaTypeCounts).filter(([, count]) => count === 0).map(([type]) => type);
      const missingCategories = Object.entries(categoryCounts).filter(([, count]) => count === 0).map(([category]) => category);
      return {
        normalizedSongTitle,
        grouping: "inferred_from_filename" as const,
        groupingConfidence: "inferred" as const,
        assetCount: records.length,
        mediaTypeCounts,
        categoryCounts,
        presentMediaTypes,
        missingMediaTypes,
        presentCategories,
        missingCategories,
        assets: records.map((record) => musicRecordOutput(repo, record))
      };
    }).filter((group) => {
      if (input.minimumAssetCount !== undefined && group.assetCount < input.minimumAssetCount) return false;
      if (input.presentMediaTypes?.some((type) => group.mediaTypeCounts[type] <= 0)) return false;
      if (input.missingMediaTypes?.some((type) => group.mediaTypeCounts[type] > 0)) return false;
      if (input.presentCategories?.some((category) => group.categoryCounts[category] <= 0)) return false;
      if (input.missingCategories?.some((category) => group.categoryCounts[category] > 0)) return false;
      return true;
    }).slice(0, maxGroups);

    return { output: { groups: outputGroups }, resultCount: outputGroups.length };
  });
}

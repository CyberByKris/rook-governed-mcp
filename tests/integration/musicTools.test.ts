import { describe, expect, it } from "vitest";
import { extractContextSummary, listCollections, readApprovedDocument, searchLocalContent } from "../../src/tools/documentTools.js";
import {
  analyzeMusicAssetCoverage,
  analyzeSongReleaseReadiness,
  getMusicAsset,
  listMusicCollections,
  listSongAssets,
  queryMusicAssets,
  readMusicDocument,
  searchMusicArchive
} from "../../src/music/musicTools.js";
import { closeContext, musicTestContext, testContext } from "../helpers.js";

const session = { sessionId: "music-session", persona: "music-curator" };

describe("music archive tools", () => {
  it("lists the fixture music collection without changing existing collection tools", async () => {
    const context = musicTestContext();
    try {
      const music = await listMusicCollections(context, session);
      expect(music.collections.map((collection) => collection.id)).toEqual(["music-archive"]);
    } finally {
      closeContext(context);
    }

    const defaultContext = testContext();
    try {
      const existing = await listCollections(defaultContext, { sessionId: "existing-session", persona: "cybersecurity-strategist" });
      expect(existing.collections.map((collection) => collection.id)).toEqual(["synthetic-security", "synthetic-shared"]);
    } finally {
      closeContext(defaultContext);
    }
  });

  it("searches fixture filenames, paths, normalized titles, and extracted text with citations", async () => {
    const context = musicTestContext();
    try {
      const result = await searchMusicArchive(context, { ...session, query: "verified phrase", maxResults: 5 });
      expect(result.results).toHaveLength(1);
      expect(result.citations[0].resourceId).toBe("rook://music/music-blue-moon-lyrics");
      expect(result.citations[0].relativePath).toBe("Lyrics/Harbor Light.txt");

      const byCategory = await searchMusicArchive(context, { ...session, query: "harbor-light", category: "Songs" });
      expect(byCategory.results.every((entry) => entry.category === "Songs")).toBe(true);

      const textOnly = await searchMusicArchive(context, { ...session, query: "Memphis", textOnly: true });
      expect(textOnly.results).toHaveLength(1);
      expect(textOnly.results[0].mediaType).toBe("document");
      expect(textOnly.results[0].resourceId).toBe("rook://music/music-blue-moon-lyrics");
    } finally {
      closeContext(context);
    }
  });

  it("filters music assets by metadata without reading binary content", async () => {
    const context = musicTestContext();
    try {
      const result = await queryMusicAssets(context, {
        ...session,
        extension: ".wav",
        mediaType: "audio",
        category: "Masters",
        minimumSizeBytes: 30,
        maxResults: 5
      });
      expect(result.results.map((entry) => entry.resourceId)).toEqual(expect.arrayContaining(["rook://music/music-blue-moon-master"]));
      expect(result.results[0].logicalSizeBytes).toBeGreaterThan(30);
      expect(result.results[0]).not.toHaveProperty("content");
    } finally {
      closeContext(context);
    }
  });

  it("searches readable lyric text without returning unrelated binary assets", async () => {
    const context = musicTestContext();
    try {
      const result = await queryMusicAssets(context, {
        ...session,
        mediaType: "document",
        category: "Lyrics",
        extractedText: "Memphis",
        maxResults: 5
      });
      expect(result.results).toHaveLength(1);
      expect(result.results[0].resourceId).toBe("rook://music/music-blue-moon-lyrics");
      expect(result.results.every((entry) => entry.mediaType === "document")).toBe(true);
      expect(result.results[0].excerpt).toMatch(/Memphis/i);

      const zero = await queryMusicAssets(context, {
        ...session,
        mediaType: "document",
        category: "Lyrics",
        extractedText: "not in extracted text",
        maxResults: 5
      });
      expect(zero.results).toHaveLength(0);
    } finally {
      closeContext(context);
    }
  });

  it("analyzes collection-wide inferred song group asset coverage", async () => {
    const context = musicTestContext();
    try {
      const audioNoVideo = await analyzeMusicAssetCoverage(context, {
        ...session,
        presentMediaTypes: ["audio"],
        missingMediaTypes: ["video"]
      });
      expect(audioNoVideo.groups.map((group) => group.normalizedSongTitle)).toEqual(expect.arrayContaining(["quiet-harbor", "autumn-road"]));
      expect(audioNoVideo.groups[0].mediaTypeCounts.audio).toBeGreaterThan(0);
      expect(audioNoVideo.groups[0].missingMediaTypes).toContain("video");

      const lyricsNoGraphics = await analyzeMusicAssetCoverage(context, {
        ...session,
        presentCategories: ["Lyrics"],
        missingCategories: ["Graphics"]
      });
      expect(lyricsNoGraphics.groups.map((group) => group.normalizedSongTitle)).toEqual(expect.arrayContaining(["quiet-harbor", "too-large"]));
      expect(lyricsNoGraphics.groups.every((group) => group.grouping === "inferred_from_filename")).toBe(true);
    } finally {
      closeContext(context);
    }
  });

  it("reads approved lyric documents and refuses binary assets as text", async () => {
    const context = musicTestContext();
    try {
      const read = await readMusicDocument(context, {
        ...session,
        resourceId: "rook://music/music-dont-go-lyrics"
      });
      expect(read.content).toContain("Don't go quietly");
      expect(read.citation.resourceId).toBe("rook://music/music-dont-go-lyrics");

      await expect(readMusicDocument(context, {
        ...session,
        resourceId: "rook://music/music-blue-moon-audio"
      })).rejects.toThrow(/MUSIC_BINARY_TEXT_DENIED/);
    } finally {
      closeContext(context);
    }
  });

  it("returns metadata-only asset references without embedding content", async () => {
    const context = musicTestContext();
    try {
      const asset = await getMusicAsset(context, {
        ...session,
        resourceId: "rook://music/music-blue-moon-cover"
      });
      expect(asset.mediaType).toBe("graphics");
      expect(asset.fileReference.mode).toBe("metadata_only");
      expect(asset).not.toHaveProperty("content");
    } finally {
      closeContext(context);
    }
  });

  it("groups likely song assets by normalized title and labels inferred groups", async () => {
    const context = musicTestContext();
    try {
      const result = await listSongAssets(context, {
        ...session,
        normalizedSongTitle: "harbor-light"
      });
      expect(result.groups).toHaveLength(1);
      expect(result.groups[0].grouping).toBe("inferred_from_filename");
      expect(result.groups[0].groupingConfidence).toBe("normalized");
      expect(result.groups[0].assets.map((asset) => asset.category)).toEqual(expect.arrayContaining([
        "Lyrics",
        "Songs",
        "Graphics",
        "Videos",
        "Masters",
        "Released"
      ]));
    } finally {
      closeContext(context);
    }
  });

  it("groups North Star aliases and versions without merging unrelated titles", async () => {
    const context = musicTestContext();
    try {
      const result = await listSongAssets(context, {
        ...session,
        songTitle: "North Star"
      });
      expect(result.groups).toHaveLength(1);
      const group = result.groups[0];
      const filenames = group.assets.map((asset) => asset.fileName);
      expect(filenames).toEqual(expect.arrayContaining([
        "North Star.wav",
        "North Star-2.wav",
        "North Star Alternate Lyrics.docx",
        "North Star Remastered.wav",
        "North Star v2.mp3",
        "North Star Cover.png",
        "North Star Video.mp4"
      ]));
      expect(filenames).not.toContain("Autumn Road.wav");
      expect(group.aliases).toContain("North Star Alternate");
      expect(group.groupingConfidence).toBe("normalized");
      expect(group.alternateVersions.map((asset) => asset.fileName)).toEqual(expect.arrayContaining([
        "North Star.wav",
        "North Star-2.wav"
      ]));
      expect(group.exactDuplicates).toHaveLength(0);
      expect(group.assets.find((asset) => asset.fileName === "North Star-2.wav")?.versionLabel).toBe("2");
      expect(group.assets.find((asset) => asset.fileName === "North Star v2.mp3")?.versionLabel).toBe("v2");
      expect(group.assets.every((asset) => asset.resourceId.startsWith("rook://music/"))).toBe(true);
    } finally {
      closeContext(context);
    }
  });

  it("analyzes North Star release readiness with heuristic candidate reasons", async () => {
    const context = musicTestContext();
    try {
      const result = await analyzeSongReleaseReadiness(context, {
        ...session,
        songTitle: "North Star"
      });
      expect(result.canonicalTitle).toBe("North Star");
      expect(result.aliases).toContain("North Star Alternate");
      expect(result.assetsByCategory.audio.map((asset) => asset.fileName)).toEqual(expect.arrayContaining([
        "North Star.wav",
        "North Star-2.wav",
        "North Star Remastered.wav",
        "North Star v2.mp3"
      ]));
      expect(result.assetsByCategory.lyrics.map((asset) => asset.fileName)).toContain("North Star Alternate Lyrics.docx");
      expect(result.assetsByCategory.graphics.map((asset) => asset.fileName)).toContain("North Star Cover.png");
      expect(result.assetsByCategory.video.map((asset) => asset.fileName)).toContain("North Star Video.mp4");
      expect(result.assetsByCategory.masters.map((asset) => asset.fileName)).toContain("North Star Remastered.wav");
      expect(result.alternateVersions.map((asset) => asset.fileName)).toEqual(expect.arrayContaining([
        "North Star.wav",
        "North Star-2.wav",
        "North Star Remastered.wav"
      ]));
      expect(result.exactDuplicates).toHaveLength(0);
      expect(result.candidateRanking[0].reason).toMatch(/heuristic|master|lossless|DistroKid|review/i);
      expect(result.manualReviewItems.join(" ")).toMatch(/no authoritative best file|heuristic/i);
      expect(result.citations.every((citation) => citation.resourceId.startsWith("rook://music/"))).toBe(true);
    } finally {
      closeContext(context);
    }
  });

  it("preserves existing read, search, media, and summary tools under default config", async () => {
    const context = testContext();
    try {
      const search = await searchLocalContent(context, {
        sessionId: "existing-tools",
        persona: "cybersecurity-strategist",
        query: "containment"
      });
      expect(search.results).toHaveLength(1);
      const read = await readApprovedDocument(context, {
        sessionId: "existing-tools",
        persona: "cybersecurity-strategist",
        resourceId: "rook://documents/test-document-001"
      });
      expect(read.content).toContain("synthetic MCP test content");
      const summary = await extractContextSummary(context, {
        sessionId: "existing-tools",
        persona: "cybersecurity-strategist",
        results: search.results
      });
      expect(summary.passages).toHaveLength(1);
    } finally {
      closeContext(context);
    }
  });
});

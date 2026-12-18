import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ToolContext } from "../tools/context.js";
import {
  extractContextSummary,
  listCollections,
  readApprovedDocument,
  searchLocalContent
} from "../tools/documentTools.js";
import { getMediaSegment, searchMedia } from "../media/mediaTools.js";
import {
  analyzeMusicAssetCoverage,
  analyzeSongReleaseReadiness,
  getMusicAsset,
  listMusicCollections,
  listSongAssets,
  queryMusicAssets,
  readMusicDocument,
  searchMusicArchive
} from "../music/musicTools.js";
import { registerPersonaPrompts } from "../prompts/personaPrompts.js";
import { registerRookResources } from "../resources/registerResources.js";

function jsonContent(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(value, null, 2)
      }
    ]
  };
}

const sessionShape = {
  sessionId: z.string().min(1).max(100),
  persona: z.string().min(1).max(80)
};

export function createMcpServer(context: ToolContext): McpServer {
  const server = new McpServer({
    name: "rook-knowledge-mcp",
    version: "0.1.0"
  });

  server.registerTool("list_collections", {
    title: "List collections",
    description: "List collections allowed for the active persona.",
    inputSchema: sessionShape
  }, async (input) => jsonContent(await listCollections(context, input)));

  server.registerTool("search_local_content", {
    title: "Search local content",
    description: "Search synthetic approved documents through metadata-controlled access.",
    inputSchema: {
      ...sessionShape,
      query: z.string().min(1),
      maxResults: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await searchLocalContent(context, input)));

  server.registerTool("read_approved_document", {
    title: "Read approved document",
    description: "Read a synthetic document by logical rook://documents ID.",
    inputSchema: {
      ...sessionShape,
      resourceId: z.string().min(1),
      maxCharacters: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await readApprovedDocument(context, input)));

  server.registerTool("extract_context_summary", {
    title: "Extract context summary",
    description: "Create an extractive citation-preserving summary from already-authorized results.",
    inputSchema: {
      ...sessionShape,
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
    }
  }, async (input) => jsonContent(await extractContextSummary(context, input)));

  server.registerTool("search_media", {
    title: "Search media",
    description: "Search synthetic transcript segments.",
    inputSchema: {
      ...sessionShape,
      query: z.string().min(1),
      maxResults: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await searchMedia(context, input)));

  server.registerTool("get_media_segment", {
    title: "Get media segment",
    description: "Read one synthetic transcript segment by logical rook://media ID.",
    inputSchema: {
      ...sessionShape,
      resourceId: z.string().min(1),
      segmentId: z.string().min(1)
    }
  }, async (input) => jsonContent(await getMediaSegment(context, input)));

  server.registerTool("list_music_collections", {
    title: "List music collections",
    description: "List configured read-only music collections allowed for the active persona.",
    inputSchema: sessionShape
  }, async (input) => jsonContent(await listMusicCollections(context, input)));

  server.registerTool("search_music_archive", {
    title: "Search music archive",
    description: "Search fixture-backed Music archive metadata and extracted lyric/document text.",
    inputSchema: {
      ...sessionShape,
      query: z.string().min(1),
      category: z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"]).optional(),
      textOnly: z.boolean().optional(),
      maxResults: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await searchMusicArchive(context, input)));

  server.registerTool("query_music_assets", {
    title: "Query music assets",
    description: "Filter read-only Music archive metadata by extension, media type, category, size, path/title text, extracted document text, or modified time.",
    inputSchema: {
      ...sessionShape,
      extension: z.string().min(1).optional(),
      mediaType: z.enum(["document", "audio", "graphics", "video"]).optional(),
      category: z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"]).optional(),
      minimumSizeBytes: z.number().int().nonnegative().optional(),
      maximumSizeBytes: z.number().int().nonnegative().optional(),
      titlePathText: z.string().min(1).optional(),
      extractedText: z.string().min(1).optional(),
      modifiedAfter: z.string().min(1).optional(),
      modifiedBefore: z.string().min(1).optional(),
      maxResults: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await queryMusicAssets(context, input)));

  server.registerTool("read_music_document", {
    title: "Read music document",
    description: "Read an approved fixture-backed Music document by rook://music logical ID.",
    inputSchema: {
      ...sessionShape,
      resourceId: z.string().min(1),
      maxCharacters: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await readMusicDocument(context, input)));

  server.registerTool("get_music_asset", {
    title: "Get music asset",
    description: "Return metadata and a file reference for a Music audio, graphics, or video asset.",
    inputSchema: {
      ...sessionShape,
      resourceId: z.string().min(1)
    }
  }, async (input) => jsonContent(await getMusicAsset(context, input)));

  server.registerTool("list_song_assets", {
    title: "List song assets",
    description: "Group likely related Music assets by normalized song title.",
    inputSchema: {
      ...sessionShape,
      normalizedSongTitle: z.string().min(1).optional(),
      songTitle: z.string().min(1).optional()
    }
  }, async (input) => jsonContent(await listSongAssets(context, input)));

  server.registerTool("analyze_song_release_readiness", {
    title: "Analyze song release readiness",
    description: "Analyze grouped Music archive assets, alternate versions, candidate rankings, and missing release categories for one song title.",
    inputSchema: {
      ...sessionShape,
      songTitle: z.string().min(1),
      maxAssets: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await analyzeSongReleaseReadiness(context, input)));

  server.registerTool("analyze_music_asset_coverage", {
    title: "Analyze music asset coverage",
    description: "Analyze inferred song groups for present and missing Music asset types and categories.",
    inputSchema: {
      ...sessionShape,
      presentMediaTypes: z.array(z.enum(["document", "audio", "graphics", "video"])).optional(),
      missingMediaTypes: z.array(z.enum(["document", "audio", "graphics", "video"])).optional(),
      presentCategories: z.array(z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"])).optional(),
      missingCategories: z.array(z.enum(["Songs", "Lyrics", "Graphics", "Videos", "Masters", "Released", "Archive"])).optional(),
      minimumAssetCount: z.number().int().positive().optional(),
      maxGroups: z.number().int().positive().optional()
    }
  }, async (input) => jsonContent(await analyzeMusicAssetCoverage(context, input)));

  registerRookResources(server, context);
  registerPersonaPrompts(server);
  return server;
}

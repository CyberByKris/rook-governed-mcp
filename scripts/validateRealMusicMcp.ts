import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

interface JsonToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

const projectRoot = process.cwd();
const nodeBin = path.join(projectRoot, ".runtime", "node-v24.14.0-darwin-arm64", "bin", "node");
const configPath = path.join(projectRoot, "config", "music-archive.phase4b.production.json");
const session = { sessionId: "phase4b-real-music-validation", persona: "music-curator" };

function parseToolJson(result: JsonToolResult): unknown {
  const text = result.content?.find((entry) => entry.type === "text")?.text;
  if (!text) throw new Error("Tool response did not include JSON text");
  return JSON.parse(text) as unknown;
}

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  return parseToolJson(await client.callTool({ name, arguments: args }) as JsonToolResult);
}

async function expectDenied(client: Client, name: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name, arguments: args }) as JsonToolResult;
  const text = result.content?.map((entry) => entry.text ?? "").join("\n") ?? "";
  if (!result.isError) throw new Error(`${name} unexpectedly allowed request`);
  return text;
}

function assertMusicCitation(value: string): void {
  if (!/^rook:\/\/music\/m-[a-f0-9]{24}$/.test(value)) throw new Error(`Invalid music citation: ${value}`);
}

function compactResult(result: Record<string, unknown>) {
  const citation = result.citation as Record<string, unknown>;
  assertMusicCitation(String(citation.resourceId));
  return {
    citation: citation.resourceId,
    fileName: result.fileName,
    relativePath: result.relativePath,
    absolutePath: result.absolutePath,
    modifiedTime: result.modifiedTime,
    collectionName: result.collectionName
  };
}

async function main(): Promise<void> {
  const stderrChunks: string[] = [];
  const transport = new StdioClientTransport({
    command: nodeBin,
    args: [path.join(projectRoot, "dist", "src", "server", "index.js")],
    cwd: projectRoot,
    env: {
      PATH: `${path.dirname(nodeBin)}:${process.env.PATH ?? ""}`,
      ROOK_MCP_CONFIG: configPath
    },
    stderr: "pipe"
  });
  transport.stderr?.on("data", (chunk) => stderrChunks.push(chunk.toString()));
  const client = new Client({ name: "phase4b-real-music-validator", version: "0.1.0" });
  try {
    await client.connect(transport);
    const collections = await callJson(client, "list_music_collections", session) as { collections: Array<{ id: string }> };
    const leavin = await callJson(client, "search_music_archive", { ...session, query: "Leavin Tennessee", maxResults: 25 }) as { results: Array<Record<string, unknown>> };
    const texas = await callJson(client, "search_music_archive", { ...session, query: "Texas", maxResults: 10 }) as { results: Array<Record<string, unknown>> };
    const texasDocument = texas.results.find((result) => result.mediaType === "document");
    if (!texasDocument) throw new Error("Texas document search did not return a document");
    const readTexas = await callJson(client, "read_music_document", { ...session, resourceId: texasDocument.resourceId, maxCharacters: 500 }) as Record<string, unknown>;
    const songGroup = await callJson(client, "list_song_assets", { ...session, normalizedSongTitle: "leavin-memphis" }) as { groups: Array<{ assets: Array<Record<string, unknown>> }> };
    const audioSearch = await callJson(client, "search_music_archive", { ...session, query: "Leavin", category: "Songs", maxResults: 10 }) as { results: Array<Record<string, unknown>> };
    const audio = audioSearch.results.find((result) => result.mediaType === "audio");
    if (!audio) throw new Error("Audio metadata query did not return audio");
    const audioAsset = await callJson(client, "get_music_asset", { ...session, resourceId: audio.resourceId }) as Record<string, unknown>;
    const graphicSearch = await callJson(client, "search_music_archive", { ...session, query: "KrispyMemphis", category: "Graphics", maxResults: 10 }) as { results: Array<Record<string, unknown>> };
    const graphic = graphicSearch.results.find((result) => result.mediaType === "graphics");
    if (!graphic) throw new Error("Graphic metadata query did not return graphics");
    const graphicAsset = await callJson(client, "get_music_asset", { ...session, resourceId: graphic.resourceId }) as Record<string, unknown>;
    const binaryDenied = await expectDenied(client, "read_music_document", { ...session, resourceId: audio.resourceId });
    const outsideDenied = await expectDenied(client, "read_music_document", { ...session, resourceId: "file:///etc/passwd" });

    const report = {
      collections,
      queryResults: {
        leavinTennesseeCount: leavin.results.length,
        leavinTennesseeSamples: leavin.results.slice(0, 8).map(compactResult),
        texasCount: texas.results.length,
        texasRead: compactResult(readTexas),
        groupedSong: {
          normalizedSongTitle: "leavin-memphis",
          groupCount: songGroup.groups.length,
          assetCount: songGroup.groups[0]?.assets.length ?? 0,
          samples: songGroup.groups[0]?.assets.slice(0, 8).map(compactResult) ?? []
        },
        audioAsset: compactResult(audioAsset),
        graphicAsset: compactResult(graphicAsset)
      },
      denials: {
        binaryRead: binaryDenied,
        outsidePath: outsideDenied
      },
      stderr: stderrChunks.join("").trim()
    };
    await client.close();
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});

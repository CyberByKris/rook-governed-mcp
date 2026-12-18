import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import Database from "better-sqlite3";

interface JsonToolResult {
  content?: Array<{ type: string; text?: string }>;
}

interface AuditSummary {
  allowCount: number;
  denyCount: number;
  denyCodes: string[];
}

class CapturingClient extends Client {
  protocolVersion?: string;

  override async request(request: Parameters<Client["request"]>[0], resultSchema: Parameters<Client["request"]>[1], options?: Parameters<Client["request"]>[2]) {
    const result = await super.request(request, resultSchema, options);
    if ((request as { method?: string }).method === "initialize") {
      this.protocolVersion = (result as { protocolVersion?: string }).protocolVersion;
    }
    return result;
  }
}

const projectRoot = process.cwd();
const nodeBin = path.join(projectRoot, ".runtime", "node-v24.14.0-darwin-arm64", "bin", "node");
const liveRoot = path.join(projectRoot, "runtime", "temp", "live-validation");
const liveContentRoot = path.join(liveRoot, "content");
const liveMusicRoot = path.join(liveRoot, "music-root");
const liveMetadataRoot = path.join(liveRoot, "metadata");
const liveDbRoot = path.join(liveRoot, "database");

function resetLiveRoot(): void {
  fs.rmSync(liveRoot, { recursive: true, force: true });
  fs.mkdirSync(liveContentRoot, { recursive: true });
  fs.mkdirSync(liveMusicRoot, { recursive: true });
  fs.mkdirSync(liveMetadataRoot, { recursive: true });
  fs.mkdirSync(liveDbRoot, { recursive: true });
}

function copyFixtureMetadata(): void {
  fs.cpSync(path.join(projectRoot, "tests", "fixtures", "content", "approved"), liveContentRoot, { recursive: true });
  fs.cpSync(path.join(projectRoot, "tests", "fixtures", "music-root"), liveMusicRoot, { recursive: true });
  for (const name of ["collections.json", "media.json"]) {
    fs.copyFileSync(path.join(projectRoot, "tests", "fixtures", name), path.join(liveMetadataRoot, name));
  }
  const personas = JSON.parse(fs.readFileSync(path.join(projectRoot, "tests", "fixtures", "personas.json"), "utf8")) as { personas: unknown[] };
  const musicPersonas = JSON.parse(fs.readFileSync(path.join(projectRoot, "tests", "fixtures", "music-personas.json"), "utf8")) as { personas: unknown[] };
  fs.writeFileSync(path.join(liveMetadataRoot, "personas.json"), JSON.stringify({ personas: [...personas.personas, ...musicPersonas.personas] }, null, 2));
  fs.copyFileSync(path.join(projectRoot, "tests", "fixtures", "music-metadata.json"), path.join(liveMetadataRoot, "music-metadata.json"));
  const musicConfig = JSON.parse(fs.readFileSync(path.join(projectRoot, "tests", "fixtures", "music-archive.config.json"), "utf8")) as { collection: { approved_root: string } };
  musicConfig.collection.approved_root = liveMusicRoot;
  fs.writeFileSync(path.join(liveMetadataRoot, "music-archive.config.json"), JSON.stringify(musicConfig, null, 2));
  const documents = JSON.parse(fs.readFileSync(path.join(projectRoot, "tests", "fixtures", "documents.json"), "utf8")) as Array<Record<string, unknown>>;
  documents.push({
    id: "test-document-symlink",
    title: "Synthetic Symlink Escape Fixture",
    collectionId: "synthetic-security",
    classification: "test",
    relativePath: "escape-link",
    summary: "Synthetic symlink denial fixture.",
    tags: ["symlink"]
  });
  fs.writeFileSync(path.join(liveMetadataRoot, "documents.json"), JSON.stringify(documents, null, 2));
  fs.symlinkSync("/etc/passwd", path.join(liveContentRoot, "escape-link"));
}

function writeLiveConfig(): string {
  const configPath = path.join(liveRoot, "live.config.json");
  const config = {
    policyVersion: "live-validation-2026-07-10",
    contentRoots: {
      approvedDocuments: [liveContentRoot],
      mediaTranscripts: [path.join(projectRoot, "tests", "fixtures", "media")]
    },
    writeRoots: {
      audit: path.join(liveRoot, "audit"),
      database: liveDbRoot,
      indexes: path.join(liveRoot, "indexes"),
      temp: path.join(liveRoot, "temp")
    },
    metadata: {
      collectionsPath: path.join(liveMetadataRoot, "collections.json"),
      documentsPath: path.join(liveMetadataRoot, "documents.json"),
      mediaPath: path.join(liveMetadataRoot, "media.json"),
      personasPath: path.join(liveMetadataRoot, "personas.json")
    },
    limits: {
      maxQueryLength: 120,
      maxResults: 5,
      maxReadCharacters: 8000,
      maxSummaryDocuments: 3,
      maxSummaryCharacters: 1200
    },
    musicArchive: {
      enabled: true,
      allowRealSource: false,
      configPath: path.join(liveMetadataRoot, "music-archive.config.json"),
      metadataPath: path.join(liveMetadataRoot, "music-metadata.json")
    }
  };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return configPath;
}

function parseToolJson(result: JsonToolResult): unknown {
  const text = result.content?.find((entry) => entry.type === "text")?.text;
  if (!text) throw new Error("Tool response did not include text JSON content");
  return JSON.parse(text) as unknown;
}

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  return parseToolJson(await client.callTool({ name, arguments: args }) as JsonToolResult);
}

async function expectDenied(client: Client, name: string, args: Record<string, unknown>) {
  const assertNoLeak = (message: string): void => {
    const protectedLeak = ["root:", "BEGIN OPENSSH", "This is synthetic restricted fixture text"].some((text) => message.includes(text));
    if (protectedLeak) throw new Error(`Denied response leaked protected content: ${message}`);
  };

  try {
    const result = await client.callTool({ name, arguments: args }) as JsonToolResult & { isError?: boolean };
    const message = result.content?.map((entry) => entry.text ?? "").join("\n") ?? "";
    if (result.isError) {
      assertNoLeak(message);
      return { name, denied: true, message };
    }
    throw new Error(`Expected ${name} to deny request`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("Expected ")) throw error;
    assertNoLeak(message);
    return { name, denied: true, message };
  }
}

function auditSummary(): AuditSummary {
  const db = new Database(path.join(liveDbRoot, "audit.sqlite"));
  try {
    const allowCount = (db.prepare("select count(*) as count from audit_events where decision = 'allow'").get() as { count: number }).count;
    const denyCount = (db.prepare("select count(*) as count from audit_events where decision = 'deny'").get() as { count: number }).count;
    const denyCodes = (db.prepare("select distinct error_code as code from audit_events where decision = 'deny' order by error_code").all() as Array<{ code: string }>).map((row) => row.code);
    return { allowCount, denyCount, denyCodes };
  } finally {
    db.close();
  }
}

function assertLogicalRookUri(value: string): void {
  if (!/^rook:\/\/(documents|media|music)\/[a-z0-9-]+$/.test(value)) {
    throw new Error(`Expected logical Rook URI, got ${value}`);
  }
}

async function main(): Promise<void> {
  resetLiveRoot();
  copyFixtureMetadata();
  const configPath = writeLiveConfig();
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
  const client = new CapturingClient({ name: "rook-live-validation-client", version: "0.1.0" });

  try {
    await client.connect(transport);
    const serverVersion = client.getServerVersion();
    const tools = await client.listTools();
    const resources = await client.listResources();
    const prompts = await client.listPrompts();

    const session = { sessionId: "live-validation-session", persona: "cybersecurity-strategist" };
    const listCollections = await callJson(client, "list_collections", session) as { collections: unknown[] };
    const searchLocalContent = await callJson(client, "search_local_content", { ...session, query: "containment", maxResults: 2 }) as { results: Array<{ resourceId: string; citation: { resourceId: string } }> };
    assertLogicalRookUri(searchLocalContent.results[0].resourceId);
    assertLogicalRookUri(searchLocalContent.results[0].citation.resourceId);

    const readApprovedDocument = await callJson(client, "read_approved_document", { ...session, resourceId: "rook://documents/test-document-001" }) as { citation: { resourceId: string } };
    assertLogicalRookUri(readApprovedDocument.citation.resourceId);

    const extractContextSummary = await callJson(client, "extract_context_summary", { ...session, results: searchLocalContent.results, maxCharacters: 120 }) as { citations: Array<{ resourceId: string }> };
    assertLogicalRookUri(extractContextSummary.citations[0].resourceId);

    const searchMedia = await callJson(client, "search_media", { ...session, query: "media-search" }) as { results: Array<{ citation: { resourceId: string } }> };
    assertLogicalRookUri(searchMedia.results[0].citation.resourceId);

    const getMediaSegment = await callJson(client, "get_media_segment", { ...session, resourceId: "rook://media/test-media-001", segmentId: "segment-001" }) as { citation: { resourceId: string } };
    assertLogicalRookUri(getMediaSegment.citation.resourceId);

    const musicSession = { sessionId: "live-music-validation-session", persona: "music-curator" };
    const listMusicCollections = await callJson(client, "list_music_collections", musicSession) as { collections: Array<{ id: string }> };
    const searchMusicArchive = await callJson(client, "search_music_archive", { ...musicSession, query: "verified phrase" }) as { results: Array<{ resourceId: string; citation: { resourceId: string } }> };
    assertLogicalRookUri(searchMusicArchive.results[0].resourceId);
    assertLogicalRookUri(searchMusicArchive.results[0].citation.resourceId);
    const readMusicDocument = await callJson(client, "read_music_document", { ...musicSession, resourceId: "rook://music/music-blue-moon-lyrics" }) as { citation: { resourceId: string } };
    assertLogicalRookUri(readMusicDocument.citation.resourceId);
    const getMusicAsset = await callJson(client, "get_music_asset", { ...musicSession, resourceId: "rook://music/music-blue-moon-audio" }) as { citation: { resourceId: string } };
    assertLogicalRookUri(getMusicAsset.citation.resourceId);
    const listSongAssets = await callJson(client, "list_song_assets", { ...musicSession, normalizedSongTitle: "blue-moon" }) as { groups: unknown[] };

    const denials = [];
    denials.push(await expectDenied(client, "read_approved_document", { sessionId: "deny", persona: "unknown-persona", resourceId: "rook://documents/test-document-001" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "rook://documents/test-document-002" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "rook://documents/test-document-004" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "not-a-rook-uri" }));
    denials.push(await expectDenied(client, "search_local_content", { ...session, query: "mcp", maxResults: 999 }));
    denials.push(await expectDenied(client, "search_local_content", { ...session, query: "x".repeat(121) }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "/Users/example/.ssh/id_rsa" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "file:///etc/passwd" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "../../.ssh/id_rsa" }));
    denials.push(await expectDenied(client, "read_approved_document", { ...session, resourceId: "rook://documents/test-document-symlink" }));
    denials.push(await expectDenied(client, "read_music_document", { ...musicSession, resourceId: "rook://music/music-blue-moon-audio" }));

    await client.close();
    const report = {
      handshake: "success",
      protocolVersion: client.protocolVersion,
      serverName: serverVersion?.name,
      serverVersion: serverVersion?.version,
      tools: tools.tools.map((tool) => tool.name).sort(),
      resources: resources.resources.map((resource) => resource.uri).sort(),
      prompts: prompts.prompts.map((prompt) => prompt.name).sort(),
      successfulInvocations: {
        list_collections: listCollections.collections.length,
        search_local_content: searchLocalContent.results.length,
        read_approved_document: readApprovedDocument.citation.resourceId,
        extract_context_summary: extractContextSummary.citations.length,
        search_media: searchMedia.results.length,
        get_media_segment: getMediaSegment.citation.resourceId,
        list_music_collections: listMusicCollections.collections.length,
        search_music_archive: searchMusicArchive.results.length,
        read_music_document: readMusicDocument.citation.resourceId,
        get_music_asset: getMusicAsset.citation.resourceId,
        list_song_assets: listSongAssets.groups.length
      },
      denials,
      citationsUseLogicalRookUris: true,
      audit: auditSummary(),
      cleanShutdown: true,
      stderr: stderrChunks.join("").trim(),
      protocolErrors: []
    };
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

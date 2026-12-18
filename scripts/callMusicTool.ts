import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

interface JsonToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

const [toolName, rawArgs] = process.argv.slice(2);
if (!toolName || !rawArgs) {
  console.error("Usage: callMusicTool <tool-name> <json-args>");
  process.exit(2);
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const nodeBin = path.join(projectRoot, ".runtime", "node-v24.14.0-darwin-arm64", "bin", "node");
const serverPath = path.join(projectRoot, "dist", "src", "server", "index.js");
const configPath = process.env.ROOK_MCP_CONFIG
  ?? path.join(projectRoot, "config", "music-archive.phase4b.production.json");
const trustedBridgeId = "rook-slm-music-ui";
const trustedPersona = "music-curator";

function parseToolJson(result: JsonToolResult): unknown {
  const text = result.content?.find((entry) => entry.type === "text")?.text;
  if (!text) throw new Error("Tool response did not include JSON text");
  if (result.isError) throw new Error(text);
  return JSON.parse(text) as unknown;
}

async function main(): Promise<void> {
  const callerArgs = JSON.parse(rawArgs) as Record<string, unknown>;
  const args = {
    ...callerArgs,
    sessionId: "bridge-generated",
    persona: trustedPersona
  };
  const transport = new StdioClientTransport({
    command: nodeBin,
    args: [serverPath],
    cwd: projectRoot,
    env: {
      PATH: `${path.dirname(nodeBin)}:${process.env.PATH ?? ""}`,
      ROOK_MCP_CONFIG: configPath,
      ROOK_MCP_TRUSTED_BRIDGE: trustedBridgeId,
      ROOK_MCP_TRUSTED_PERSONA: trustedPersona
    },
    stderr: "pipe"
  });
  const client = new Client({ name: "rook-slm-music-ui-bridge", version: "0.1.0" });
  try {
    await client.connect(transport);
    const result = await client.callTool({ name: toolName, arguments: args }) as JsonToolResult;
    console.log(JSON.stringify(parseToolJson(result)));
    await client.close();
  } catch (error) {
    await client.close().catch(() => undefined);
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});

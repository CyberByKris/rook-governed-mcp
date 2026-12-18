import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createToolContext } from "./createContext.js";
import { createMcpServer } from "./server.js";

async function main(): Promise<void> {
  const context = createToolContext();
  const server = createMcpServer(context);
  const transport = new StdioServerTransport();
  process.stderr.write("rook-knowledge-mcp starting on stdio\n");
  await server.connect(transport);
}

main().catch((error) => {
  process.stderr.write(`rook-knowledge-mcp failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});

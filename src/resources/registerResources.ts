import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolContext } from "../tools/context.js";
import { readApprovedDocument } from "../tools/documentTools.js";

export function registerRookResources(server: McpServer, context: ToolContext): void {
  for (const document of context.repository.documents) {
    server.registerResource(document.id, document.resourceId, {
      title: document.title,
      description: document.summary,
      mimeType: "text/plain"
    }, async () => {
      const result = await readApprovedDocument(context, {
        sessionId: "resource-request",
        persona: context.trustedBridge.persona,
        resourceId: document.resourceId
      });
      return {
        contents: [
          {
            uri: document.resourceId,
            mimeType: "text/plain",
            text: result.content
          }
        ]
      };
    });
  }
}

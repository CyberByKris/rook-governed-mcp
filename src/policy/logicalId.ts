import { z } from "zod";
import { PolicyError } from "./errors.js";

const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{2,80}$/);

export function documentResourceId(id: string): string {
  return `rook://documents/${id}`;
}

export function mediaResourceId(id: string): string {
  return `rook://media/${id}`;
}

export function musicResourceId(id: string): string {
  return `rook://music/${id}`;
}

export function parseLogicalId(resourceId: string): { kind: "documents" | "media" | "music"; id: string } {
  let url: URL;
  try {
    url = new URL(resourceId);
  } catch {
    throw new PolicyError("MALFORMED_LOGICAL_ID", "Resource ID must be a rook:// logical URI");
  }

  if (url.protocol !== "rook:" || !["documents", "media", "music"].includes(url.hostname)) {
    throw new PolicyError("MALFORMED_LOGICAL_ID", "Resource ID must use rook://documents, rook://media, or rook://music");
  }

  const id = url.pathname.replace(/^\//, "");
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    throw new PolicyError("MALFORMED_LOGICAL_ID", "Resource ID contains an invalid logical ID");
  }
  return { kind: url.hostname as "documents" | "media" | "music", id };
}

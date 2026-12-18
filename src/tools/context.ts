import type { AppConfig } from "../config/schema.js";
import type { AuditLogger } from "../audit/auditLogger.js";
import type { Authorizer } from "../policy/authorization.js";
import type { MetadataRepository } from "../indexing/metadata.js";
import type { TrustedBridgePolicy } from "../policy/trustedBridge.js";

export interface ToolContext {
  config: AppConfig;
  audit: AuditLogger;
  authorizer: Authorizer;
  repository: MetadataRepository;
  trustedBridge: TrustedBridgePolicy;
}

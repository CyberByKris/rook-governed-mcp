import { loadConfig } from "../config/loadConfig.js";
import { AuditLogger } from "../audit/auditLogger.js";
import { Authorizer } from "../policy/authorization.js";
import { MetadataRepository } from "../indexing/metadata.js";
import type { ToolContext } from "../tools/context.js";
import {
  trustedBridgePolicyFromEnvironment,
  validateTrustedBridgePolicy,
  type TrustedBridgePolicy
} from "../policy/trustedBridge.js";

export function createToolContext(configPath?: string, trustedBridge?: TrustedBridgePolicy): ToolContext {
  const config = loadConfig(configPath);
  const repository = new MetadataRepository(config);
  const authorizer = new Authorizer(config);
  const policy = trustedBridge
    ? validateTrustedBridgePolicy(trustedBridge)
    : trustedBridgePolicyFromEnvironment();
  authorizer.assertPersona(policy.persona);
  const audit = new AuditLogger(config);
  return { config, repository, authorizer, audit, trustedBridge: policy };
}

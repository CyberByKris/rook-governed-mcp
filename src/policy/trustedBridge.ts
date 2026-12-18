import { PolicyError } from "./errors.js";

export interface TrustedBridgePolicy {
  bridgeId: string;
  persona: string;
}

const trustedValuePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

export function validateTrustedBridgePolicy(policy: TrustedBridgePolicy): TrustedBridgePolicy {
  if (!trustedValuePattern.test(policy.bridgeId) || !trustedValuePattern.test(policy.persona)) {
    throw new PolicyError("TRUSTED_CONTEXT_INVALID", "Trusted bridge authorization context is invalid");
  }
  return Object.freeze({ ...policy });
}

export function trustedBridgePolicyFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): TrustedBridgePolicy {
  const bridgeId = environment.ROOK_MCP_TRUSTED_BRIDGE;
  const persona = environment.ROOK_MCP_TRUSTED_PERSONA;
  if (!bridgeId || !persona) {
    throw new PolicyError("TRUSTED_CONTEXT_MISSING", "Trusted bridge authorization context is missing");
  }
  return validateTrustedBridgePolicy({ bridgeId, persona });
}

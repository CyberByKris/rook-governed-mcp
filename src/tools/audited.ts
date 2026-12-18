import { randomUUID } from "node:crypto";
import { ZodError, type ZodType } from "zod";
import { PolicyError } from "../policy/errors.js";
import type { ToolContext } from "./context.js";

interface SessionLike {
  sessionId: string;
  persona: string;
}

export async function auditedTool<I extends SessionLike, O>(
  context: ToolContext,
  toolName: string,
  schema: ZodType<I>,
  rawInput: unknown,
  handler: (input: I) => Promise<{ output: O; resultCount: number; logicalResourceId?: string }>
): Promise<O> {
  const started = Date.now();
  const correlationId = randomUUID();
  const persona = context.trustedBridge.persona;
  let logicalResourceId: string | undefined;
  try {
    const input = schema.parse(rawInput);
    if (input.persona !== persona) {
      throw new PolicyError("PERSONA_ASSERTION_MISMATCH", "Caller persona does not match trusted bridge policy");
    }
    const trustedInput = {
      ...input,
      sessionId: correlationId,
      persona
    };
    const { output, resultCount, logicalResourceId: resourceId } = await handler(trustedInput);
    context.audit.log({
      sessionId: correlationId,
      correlationId,
      persona,
      trustedRole: persona,
      toolName,
      logicalResourceId: resourceId,
      decision: "allow",
      operationResult: "success",
      resultCount,
      durationMs: Date.now() - started,
      policyVersion: context.config.policyVersion
    });
    return output;
  } catch (error) {
    const code = error instanceof PolicyError
      ? error.code
      : error instanceof ZodError
        ? "VALIDATION_DENIED"
        : "INTERNAL_ERROR";
    context.audit.log({
      sessionId: correlationId,
      correlationId,
      persona,
      trustedRole: persona,
      toolName,
      logicalResourceId,
      decision: "deny",
      operationResult: "denied",
      resultCount: 0,
      durationMs: Date.now() - started,
      errorCode: code,
      policyVersion: context.config.policyVersion
    });
    throw error;
  }
}

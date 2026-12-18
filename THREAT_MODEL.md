# Threat Model

The system-wide MCP security requirements and authorization levels are defined
in [`docs/security/MCP_SECURITY_MODEL.md`](docs/security/MCP_SECURITY_MODEL.md).

## In Scope

- Malformed logical IDs.
- Raw filesystem path attempts.
- Path traversal attempts.
- Symbolic-link escape attempts.
- Unknown personas.
- Unauthorized collections.
- Restricted classifications.
- Missing metadata or policy.
- Duplicate IDs.
- Prompt-injection text inside retrieved fixtures.

## Out Of Scope For Version 1

- Production data lake indexing.
- Network deployment.
- UI integration.
- Model-backed summarization.
- Real media transcription.

## Primary Boundary

The server can read only synthetic fixture content through metadata-controlled relative paths under configured roots. It may write only scoped runtime/audit/database/index/temp artifacts under this project.

## MCP Threat-to-Control Mapping

The current prototype controls are marked **IMPLEMENTED**. All other entries
are **ARCHITECTURAL REQUIREMENT** for future MCP deployments.

| Threat | Security control | Responsible Rook layer |
| --- | --- | --- |
| Malicious or compromised MCP server | Approve server provenance; sandbox process; minimize grants; revoke access | AI / MCP Trust Boundary |
| Excessive tool privileges | Per-tool filesystem, network, credential, API, and OS allowlists | AI / MCP Trust Boundary |
| Command injection | Structured inputs; no shell execution by default; explicit approval for any shell action | Authorized MCP Tool / OS Control |
| Prompt-induced unsafe tool invocation | Treat retrieved content as untrusted; separate reasoning from authorization | Rook Intelligence Layer / Authorization Gate |
| Token theft | Protected storage; short-lived tokens; redaction; rotation and revocation | Identity / Credential Service |
| Session hijacking | Authenticate every request; random, expiring, identity-bound session IDs | MCP Service / Identity Layer |
| SSRF | Scheme and destination validation; private/link-local/localhost denial; redirect revalidation; controlled egress | MCP Client / Network Egress Control |
| Malicious OAuth redirect | HTTPS in production; exact redirect matching; safe-scheme allowlist; state and PKCE | MCP Client / Authorization Service |
| Unauthorized filesystem access | Logical IDs, configured roots, canonical-path checks, traversal and symlink denial (**IMPLEMENTED**) | MCP Tool / Filesystem Policy |
| Unauthorized network access | No listener in the prototype (**IMPLEMENTED**); future destination allowlists and egress policy | MCP Service / Network Control |
| Privilege escalation | Restricted service account or container; no root; OS sandboxing | Service Runtime / Operating System |
| Credential exfiltration | No token passthrough; scoped credentials; secret redaction; egress restriction | MCP Service / Credential and Network Controls |
| Malicious package or dependency installation | Explicit authorization; approved sources; integrity/version review; isolated build/runtime | Authorization Gate / Software Supply Chain |

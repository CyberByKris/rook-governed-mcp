# Security

The detailed future security model is defined in
[`docs/security/MCP_SECURITY_MODEL.md`](docs/security/MCP_SECURITY_MODEL.md).

## Implemented Prototype Controls

**IMPLEMENTED** — Security controls implemented in this prototype:

- Strict Zod validation on configuration and tool inputs.
- Fail-closed configuration and metadata loading.
- No shell execution from tools.
- No write/delete/move/rename tools.
- No HTTP transport or network listener.
- No raw filesystem paths from callers.
- Logical Rook resource IDs only.
- Canonical path resolution through configured roots.
- Path traversal denial.
- Symbolic-link denial.
- Persona authorization by collection and classification, derived from trusted
  bridge policy rather than caller-supplied identity fields.
- Server-generated correlation/session identifiers for every audited tool call.
- Audit events record the trusted role and operation result without request content.
- Retrieved text is treated as untrusted content.
- Audit logging records decisions and metadata, not full document or transcript content.

Production Rook paths are not configured or accessed.

These controls apply to this isolated prototype. They do not establish that
future networked or privileged MCP services satisfy the architectural
requirements in the detailed security model.

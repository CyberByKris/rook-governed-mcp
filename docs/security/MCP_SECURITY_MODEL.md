# Rook MCP Security Model

## Status and Scope

**ARCHITECTURAL REQUIREMENT** — This document defines requirements for future
Rook MCP tools, agents, integrations, and locally executed services. It does not
activate privileged MCP actions or change the running Rook gateway.

The existing gateway baseline and logical trust-boundary diagram remain in
[`ARCHITECTURE.md`](../../ARCHITECTURE.md). Existing prototype controls are
listed in [`SECURITY.md`](../../SECURITY.md).

Status labels used by Rook documentation:

- **IMPLEMENTED** — Existing verified Rook capability.
- **ARCHITECTURAL REQUIREMENT** — Required for future Rook development.
- **PLANNED** — Intended future function that is not currently operational.
- **EXPERIMENTAL** — Prototype or laboratory capability.

## Trust Boundary

**ARCHITECTURAL REQUIREMENT**

```text
User / Rook AI
        |
Rook Intelligence Layer
        |
AI / MCP Trust Boundary
        |
Authorized MCP Tools / Services
        |
Operating System / Network / Security Controls
```

An AI-accessible tool must never automatically inherit the full privileges of
the host running it. MCP services receive only the filesystem, network,
credential, API, and operating-system permissions required for their specific
function.

## Rook Action Authorization Model

Rook follows **Observe -> Analyze -> Recommend -> Act**, with progressively
stronger authorization as potential impact increases.

| Level | Capability | Examples | State and authorization rule |
| --- | --- | --- | --- |
| 1 | Observe | Read logs, network statistics, service health, configuration state, metrics, and DNS/IPS/firewall status | Normally read-only |
| 2 | Analyze | Correlate events, identify anomalies, classify traffic, evaluate policy | Must not modify system state |
| 3 | Recommend | Propose IP/domain blocks, firewall or DNS policy, service remediation, configuration changes | Advisory only; must not automatically modify Rook |
| 4 | Act | Modify firewall, DNS, routing, IPS or authentication; block hosts; restart services; write protected configuration | Privileged; requires explicit, stronger authorization |

**PLANNED / ARCHITECTURAL CONTROL** — A dedicated authorization gate must
evaluate Level 4 requests independently of AI reasoning. Automatic Level 4
actions are not implemented.

## Rook MCP Security Principles

### Principle 1 — Least Privilege

**ARCHITECTURAL REQUIREMENT** — Every MCP server, agent, plugin, or tool receives
only the privileges necessary for its function. Avoid full filesystem access,
unrestricted shell or network access, administrator/root access, and wildcard
API scopes. Prefer narrow, per-tool permissions.

### Principle 2 — No Token Passthrough

**ARCHITECTURAL REQUIREMENT** — Rook MCP components must not blindly accept or
forward tokens issued for another service. Tokens must be issued for the
intended service and validated for audience, scope, expiration, and expected
user or service identity. Downstream API access must use a distinct token issued
for that API, preserving authentication and audit boundaries.

### Principle 3 — Explicit Authorization for Privileged Actions

**ARCHITECTURAL REQUIREMENT** — Firewall, IPS, DNS, routing, authentication and
configuration changes; service restarts; credential access; package
installation; shell execution; and protected-file writes require explicit
authorization. AI-generated reasoning alone is not authorization for a
destructive or security-sensitive action.

### Principle 4 — Sandbox Local MCP Services

**ARCHITECTURAL REQUIREMENT** — Run local services with minimal privileges.
Where practical, use restricted service accounts, filesystem and network
restrictions, process sandboxing, systemd hardening, containers, Unix sockets,
or stdio. Prefer local IPC or stdio and do not expose local MCP services on
network interfaces without a specific requirement and access control.

### Principle 5 — Protect Against SSRF and Uncontrolled Egress

**ARCHITECTURAL REQUIREMENT** — MCP clients and tools must not blindly retrieve
arbitrary URLs. Validate schemes, destinations, DNS results, and every redirect;
protect private RFC1918, localhost, link-local and cloud-metadata destinations;
and account for DNS rebinding. Production OAuth and authorization endpoints use
HTTPS. Reject dangerous authorization schemes including `javascript:`, `data:`,
`file:`, and `vbscript:`.

**PLANNED** — Rook's gateway position may support an outbound MCP egress policy
or proxy. No proxy is implemented by this documentation update.

### Principle 6 — Authenticate Every Request

**ARCHITECTURAL REQUIREMENT** — Session identifiers are not authentication.
Every privileged MCP request must be associated with authenticated identity and
authorization. Session IDs must be cryptographically random, protected from
disclosure, short-lived where appropriate, and bound to the authenticated
identity where practical.

## Security Logging Requirements

**PLANNED / ARCHITECTURAL CONTROL** — Each privileged MCP operation must produce
an attributable security event containing at least:

- timestamp
- authenticated identity
- MCP server and tool
- requested operation and scope
- authorization decision
- target system or resource
- result
- correlation ID

Logs must avoid credentials and unnecessary sensitive content. The correlation
ID must connect the AI request, authorization decision, tool execution, and
result. No new logging stack is implemented by this documentation update.

## Threat Model

The concise threat-to-control-to-layer mapping is maintained in
[`THREAT_MODEL.md`](../../THREAT_MODEL.md). It covers malicious or compromised
servers, excessive privileges, injection, unsafe prompt-induced invocation,
token and session attacks, SSRF, OAuth redirects, unauthorized filesystem or
network access, escalation, credential exfiltration, and malicious dependency
installation.

## External Reference

The [Model Context Protocol Security Best Practices](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices)
document is the external source for MCP-specific guidance on authorization,
confused-deputy attacks, token passthrough, SSRF, session security, local MCP
compromise, OAuth URL validation, stdio proxy security, and scope minimization.
Rook summarizes and adapts those principles here; the external document remains
the authoritative reference and is not reproduced in this repository.

## Next Implementation Gate

The first technical control should be a deny-by-default authorization-policy
interface that classifies every tool as Observe, Analyze, Recommend, or Act and
refuses Level 4 execution unless a separate explicit authorization decision is
present. This is a recommendation only and is not implemented in this task.

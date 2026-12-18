# Architecture

This document is the architecture source of truth for the Rook Knowledge MCP
prototype and its relationship to the existing Rook gateway. Detailed MCP
security requirements are defined in
[`docs/security/MCP_SECURITY_MODEL.md`](docs/security/MCP_SECURITY_MODEL.md).

## Existing Rook Gateway Baseline

**IMPLEMENTED** — The existing Rook gateway architecture remains authoritative
and is not redesigned by this prototype:

- Raspberry Pi 5 is the Rook gateway/router.
- Built-in RJ45 Ethernet is the WAN/Internet interface.
- USB-to-RJ45 Ethernet is the Rook-side LAN connection to an unmanaged switch.
- Rook provides routing and firewall functionality.
- Suricata IPS is part of the gateway security stack.
- Cloudflare DNS filtering is enabled.
- Other Raspberry Pi lab systems are on separate networks and are not
  automatically part of the Rook LAN.
- Prisma testing is a separate project and is not part of Rook architecture.

## Knowledge MCP Prototype

**IMPLEMENTED** — The prototype is split into small layers:

- `src/config`: strict configuration loading and schema validation.
- `src/policy`: logical URI parsing, root validation, canonical path resolution, symlink denial, and persona authorization.
- `src/indexing`: metadata-only repositories for synthetic documents and media transcripts.
- `src/tools`: read-only document tools and extractive summary logic.
- `src/media`: read-only media transcript tools.
- `src/audit`: scoped SQLite audit logging.
- `src/server`: MCP SDK server construction over stdio only.

Callers provide logical IDs such as `rook://documents/test-document-001`; raw filesystem paths are rejected.

Runtime writes are scoped to `runtime/audit`, `runtime/database`, `runtime/indexes`, and `runtime/temp`.

## AI / MCP Trust Boundary

**ARCHITECTURAL REQUIREMENT** — An AI-accessible tool must never automatically
inherit the full privileges of the host running it. Each MCP service receives
only the filesystem, network, credential, API, and operating-system permissions
required for its function.

```text
DATA / OBSERVATION PATH

Internet
   |
   v
Rook Gateway                                             [IMPLEMENTED]
   +-- Routing / Firewall                                [IMPLEMENTED]
   +-- Suricata IPS                                      [IMPLEMENTED]
   +-- Cloudflare DNS Filtering                          [IMPLEMENTED]
   |
   +--[observations]--> Read-Only / Analysis Tools       [PLANNED]
                              |
====================== AI / MCP TRUST BOUNDARY ======================
                              |
                              v
                    Rook Intelligence Layer
                              |
                              v
                       User / Rook AI

CONTROL / ENFORCEMENT PATH

User / Rook AI
   |
   v
Rook Intelligence Layer
   |
====================== AI / MCP TRUST BOUNDARY ======================
   |
   v
Authorization Gate                                      [PLANNED]
   |
   +--[explicit authorization required]--> Controlled MCP Services
                                               [PLANNED]
                                                   |
                                                   v
                           Privileged Actions / OS / Network Controls
                                               [PLANNED]
                                                   |
                                                   v
                                 Rook Gateway Enforcement
                                               [IMPLEMENTED]
```

Data paths provide observations to Rook without changing protected state.
Control paths can affect enforcement and require a separate authorization
decision. Planned items in this diagram are architectural controls, not claims
of operational capability.

Rook capabilities progress through **Observe -> Analyze -> Recommend -> Act**.
Authorization strength must increase with impact; Level 4 actions are not
implemented by this documentation update.

# ROOK Knowledge MCP Public Review Candidate

ROOK Knowledge MCP is a local-only Model Context Protocol server that exposes synthetic knowledge fixtures through explicit collection policy, path containment, schema validation, trusted-bridge identity, and SQLite audit logging.

> Status: clean-history review candidate. Compatible dependency remediation is complete; publication still requires owner approval of licensing and the exact manifest.

## Why this exists

An MCP server extends an agent's reach into data and tools. This project demonstrates a narrow boundary in which the caller cannot select its own effective role, arbitrary filesystem paths are rejected, and every approved operation produces auditable evidence.

## Architecture

```mermaid
flowchart LR
    C[Trusted stdio bridge] --> I[Identity and schema validation]
    I --> P[Collection and path policy]
    P --> T[Read-only MCP tools]
    T --> D[Synthetic documents and media metadata]
    I --> A[SQLite audit log]
    P --> A
    T --> A
```

## Security and trust model

- Stdio transport only; no HTTP listener.
- Trusted bridge context supplied out of band.
- Caller-provided persona is an assertion, not authority.
- Allowlisted collections and roots with traversal and symlink rejection.
- Restricted classifications and arbitrary filesystem access fail closed.
- Generated correlation identifiers and bounded query/result sizes.
- Synthetic fixtures only in this candidate.

## Technology

- TypeScript
- Node.js 24
- Model Context Protocol SDK
- Zod validation
- SQLite audit logging
- Vitest

## Verification

```bash
npm ci
npm run typecheck
npm test
npm run build
npm audit --omit=dev
```

The reviewed source passed type checking, build, and 58 tests under Node.js 24.14.0 after the native SQLite binding was built. Both the full dependency audit and the production-only audit report zero known vulnerabilities for the reviewed lockfile.

## Limitations

- Local single-user prototype.
- The bridge is trusted out of band; there is no network authentication layer.
- SQLite audit data is local and is not independent tamper-evident storage.
- Dependency audit results are point-in-time evidence and must be refreshed after any lockfile change.
- Legacy mapping code is retained for test coverage but uses synthetic paths only.

## Related work

The separation of model reasoning, bridge identity, policy, tools, and audit evidence aligns with the [RADAR Framework](https://github.com/CyberByKris/radar-framework).

## Author

Kris Boehm
CyberByKris

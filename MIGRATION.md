# Migration

No production migration is approved in this phase.

Future migration must require explicit approval and should proceed in this order:

1. Review production paths read-only.
2. Copy a small approved test subset into an isolated content root.
3. Validate metadata and policy against copied content.
4. Run all security tests.
5. Review UI integration plan before modifying any production file.
6. Keep rollback to removing the isolated MCP project until production integration is separately approved.

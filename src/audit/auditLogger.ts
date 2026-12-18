import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { AppConfig } from "../config/schema.js";

export interface AuditEvent {
  sessionId: string;
  correlationId: string;
  persona: string;
  trustedRole: string;
  toolName: string;
  logicalResourceId?: string;
  decision: "allow" | "deny";
  operationResult: "success" | "denied";
  resultCount: number;
  durationMs: number;
  errorCode?: string;
  policyVersion: string;
}

export class AuditLogger {
  private readonly db: Database.Database;

  constructor(config: AppConfig) {
    for (const root of Object.values(config.writeRoots)) {
      fs.mkdirSync(root, { recursive: true });
    }
    const databasePath = path.join(config.writeRoots.database, "audit.sqlite");
    this.db = new Database(databasePath);
    this.db.exec(`
      create table if not exists audit_events (
        id integer primary key autoincrement,
        timestamp text not null,
        session_id text not null,
        persona text not null,
        tool_name text not null,
        logical_resource_id text,
        decision text not null,
        result_count integer not null,
        duration_ms integer not null,
        error_code text,
        policy_version text not null
      )
    `);
    this.ensureColumn("correlation_id", "text");
    this.ensureColumn("trusted_role", "text");
    this.ensureColumn("operation_result", "text");
  }

  private ensureColumn(name: string, type: string): void {
    const columns = this.db.prepare("pragma table_info(audit_events)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === name)) {
      this.db.exec(`alter table audit_events add column ${name} ${type}`);
    }
  }

  log(event: AuditEvent): void {
    this.db.prepare(`
      insert into audit_events (
        timestamp, session_id, correlation_id, persona, trusted_role, tool_name,
        logical_resource_id, decision, operation_result, result_count, duration_ms,
        error_code, policy_version
      ) values (
        @timestamp, @sessionId, @correlationId, @persona, @trustedRole, @toolName,
        @logicalResourceId, @decision, @operationResult, @resultCount, @durationMs,
        @errorCode, @policyVersion
      )
    `).run({
      timestamp: new Date().toISOString(),
      logicalResourceId: event.logicalResourceId ?? null,
      errorCode: event.errorCode ?? null,
      ...event
    });
  }

  count(): number {
    const row = this.db.prepare("select count(*) as count from audit_events").get() as { count: number };
    return row.count;
  }

  close(): void {
    this.db.close();
  }
}

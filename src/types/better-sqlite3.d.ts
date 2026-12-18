declare module "better-sqlite3" {
  namespace Database {
    interface Statement {
      run(params?: unknown): unknown;
      get(params?: unknown): unknown;
      all(params?: unknown): unknown[];
    }

    interface Database {
      exec(sql: string): void;
      prepare(sql: string): Statement;
      close(): void;
    }
  }

  interface DatabaseConstructor {
    new(path: string): Database.Database;
  }

  const Database: DatabaseConstructor;
  export default Database;
}

import { DatabaseSync } from "node:sqlite";

export function createDatabase(path) {
  const db = new DatabaseSync(path);

  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  class D1Statement {
    constructor(sql) {
      this.sql = sql;
      this.params = [];
    }

    bind(...params) {
      this.params = params;
      return this;
    }

    async first() {
      return db.prepare(this.sql).get(...this.params) ?? null;
    }

    async all() {
      return {
        results: db.prepare(this.sql).all(...this.params),
        success: true
      };
    }

    async run() {
      const result = db.prepare(this.sql).run(...this.params);
      return {
        success: true,
        meta: {
          changes: Number(result.changes),
          last_row_id: Number(result.lastInsertRowid)
        }
      };
    }
  }

  return {
    prepare(sql) {
      return new D1Statement(sql);
    },

    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map(statement => {
          const result = db.prepare(statement.sql).run(...statement.params);
          return {
            success: true,
            meta: {
              changes: Number(result.changes),
              last_row_id: Number(result.lastInsertRowid)
            }
          };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    close() {
      db.close();
    }
  };
}

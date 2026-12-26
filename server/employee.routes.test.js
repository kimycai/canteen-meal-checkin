import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { createDatabase } from "./db.js";
import { hashPasscode } from "../src/index.js";

async function withServer(app, run) {
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function fixture() {
  const DB = createDatabase(":memory:");
  DB._unused = undefined;
  const schema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
  // Initialize the in-memory database using the same schema as production.
  const { DatabaseSync } = await import("node:sqlite");
  // createDatabase intentionally exposes only the D1-compatible interface;
  // initialize schema through a temporary native connection is not possible
  // for :memory:, so use the test database adapter below instead.
  DB.close();

  const native = new DatabaseSync(":memory:");
  native.exec(schema);
  const salt = Buffer.from("employee-test-salt").toString("base64url");
  const passcodeHash = await hashPasscode("1234", salt);
  native.prepare("INSERT INTO employees(name,passcode_salt,passcode_hash) VALUES(?,?,?)")
    .run("测试员工", salt, passcodeHash);

  class Statement {
    constructor(sql) { this.sql = sql; this.params = []; }
    bind(...params) { this.params = params; return this; }
    async first() { return native.prepare(this.sql).get(...this.params) ?? null; }
    async all() { return { results: native.prepare(this.sql).all(...this.params) }; }
    async run() {
      const result = native.prepare(this.sql).run(...this.params);
      return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    }
  }
  const db = {
    prepare(sql) { return new Statement(sql); },
    async batch(statements) {
      native.exec("BEGIN");
      try {
        const results = statements.map(statement => {
          const result = native.prepare(statement.sql).run(...statement.params);
          return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
        });
        native.exec("COMMIT");
        return results;
      } catch (error) {
        native.exec("ROLLBACK");
        throw error;
      }
    },
    close() { native.close(); }
  };
  return { db, close: () => native.close() };
}

test("Express employee APIs preserve login, session, check-in and lunch absence rules", async () => {
  const { db, close } = await fixture();
  const env = {
    DB: db,
    SESSION_SECRET: "test-session-secret",
    SESSION_DAYS: "90",
    APP_TIMEZONE: "Asia/Shanghai"
  };
  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });

  try {
    await withServer(app, async base => {
      const unauthorized = await fetch(base + "/api/me");
      assert.equal(unauthorized.status, 401);

      const login = await fetch(base + "/api/employee/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "测试员工", passcode: "1234" })
      });
      assert.equal(login.status, 200);
      assert.match(login.headers.get("set-cookie") || "", /meal_session=.*HttpOnly/);
      const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
      assert.deepEqual(await login.json(), {
        ok: true,
        employee: { id: 1, name: "测试员工" }
      });

      const me = await fetch(base + "/api/me", { headers: { cookie } });
      assert.equal(me.status, 200);
      assert.deepEqual((await me.json()).attendedMeals, []);

      const checkin = await fetch(base + "/api/checkin", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ meal: "breakfast" })
      });
      assert.equal(checkin.status, 200);
      assert.equal((await checkin.json()).meal, "breakfast");

      const duplicate = await fetch(base + "/api/checkin", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ meal: "breakfast" })
      });
      assert.equal(duplicate.status, 409);

      const absence = await fetch(base + "/api/absence", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ meal: "lunch" })
      });
      assert.equal(absence.status, 200);
      assert.equal((await absence.json()).meal, "lunch");

      const absenceAgain = await fetch(base + "/api/absence", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ meal: "lunch" })
      });
      assert.equal(absenceAgain.status, 409);

      const meAfter = await fetch(base + "/api/me", { headers: { cookie } });
      const state = await meAfter.json();
      assert.deepEqual(state.attendedMeals, ["breakfast"]);
      assert.deepEqual(state.absenceMeals, ["lunch"]);

      const logout = await fetch(base + "/api/logout", { method: "POST" });
      assert.match(logout.headers.get("set-cookie") || "", /Max-Age=0/);
    });
  } finally {
    close();
  }
});

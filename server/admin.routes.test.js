import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { cookie, createSession, shiftDate, todayInZone } from "../src/index.js";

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
  const { DatabaseSync } = await import("node:sqlite");
  const native = new DatabaseSync(":memory:");
  native.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const add = native.prepare("INSERT INTO employees(name,passcode_salt,passcode_hash,active) VALUES(?,?,?,?)");
  add.run("甲员工", "salt", "hash", 1);
  add.run("乙员工", "salt", "hash", 1);
  add.run("停用员工", "salt", "hash", 0);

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
    }
  };
  return { db, native, close: () => native.close() };
}

test("admin login, session protection and reporting APIs preserve existing behavior", async () => {
  const { db, native, close } = await fixture();
  const env = {
    DB: db,
    SESSION_SECRET: "test-session-secret",
    SESSION_DAYS: "90",
    ADMIN_SECRET: "test-admin-secret",
    ADMIN_PASSWORD: "correct-admin-password",
    APP_TIMEZONE: "Asia/Shanghai"
  };
  const zone = env.APP_TIMEZONE;
  const today = todayInZone(zone);
  const tomorrow = shiftDate(today, 1);

  native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
    .run(1, today, "breakfast", new Date().toISOString(), "employee");
  native.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,?,?)")
    .run(2, tomorrow, "lunch", new Date().toISOString(), "active", "employee");
  native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
    .run(3, "2026-05-04", "dinner", "2026-05-04T03:00:00.000Z", "admin");

  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });

  try {
    await withServer(app, async base => {
      const noSession = await fetch(base + "/api/admin/overview");
      assert.equal(noSession.status, 401);

      const wrongPassword = await fetch(base + "/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "wrong-password" })
      });
      assert.equal(wrongPassword.status, 401);

      const login = await fetch(base + "/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD })
      });
      assert.equal(login.status, 200);
      assert.deepEqual(await login.json(), { ok: true });
      assert.match(login.headers.get("set-cookie") || "", /meal_session=.*HttpOnly/);
      const sessionCookie = (login.headers.get("set-cookie") || "").split(";")[0];

      const overviewResponse = await fetch(base + "/api/admin/overview", { headers: { cookie: sessionCookie } });
      assert.equal(overviewResponse.status, 200);
      const overview = await overviewResponse.json();
      assert.equal(overview.today, today);
      assert.equal(overview.tomorrow, tomorrow);
      assert.equal(overview.activeCount, 2);
      assert.deepEqual(overview.meals.breakfast.attendances.map(x => x.name), ["甲员工"]);
      assert.deepEqual(overview.meals.lunch.absences.map(x => x.name), ["乙员工"]);
      assert.equal(overview.meals.lunch.expectedCount, 1);

      const summaryResponse = await fetch(base + "/api/admin/monthly-summary?month=2026-05", { headers: { cookie: sessionCookie } });
      assert.equal(summaryResponse.status, 200);
      const summary = await summaryResponse.json();
      const inactive = summary.employees.find(x => x.name === "停用员工");
      assert.equal(inactive.dinnerCount, 1);

      const detailsResponse = await fetch(base + "/api/admin/monthly-details?month=2026-05&employeeId=3", { headers: { cookie: sessionCookie } });
      assert.equal(detailsResponse.status, 200);
      const details = await detailsResponse.json();
      assert.equal(details.employees[0].active, 0);
      assert.equal(details.attendance.length, 1);
      assert.equal(details.attendance[0].source, "admin");

      const invalidMonth = await fetch(base + "/api/admin/monthly-summary?month=2026-13", { headers: { cookie: sessionCookie } });
      assert.equal(invalidMonth.status, 400);

      const employeeSession = await createSession(env, { role: "employee", id: 1, name: "甲员工" });
      const employeeDenied = await fetch(base + "/api/admin/overview", { headers: { cookie: cookie(employeeSession, 3600).split(";")[0] } });
      assert.equal(employeeDenied.status, 401);
    });
  } finally {
    close();
  }
});

test("admin login reports missing server-side credentials", async () => {
  const { db, close } = await fixture();
  const env = { DB: db, SESSION_SECRET: "session-only", APP_TIMEZONE: "Asia/Shanghai" };
  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });
  try {
    await withServer(app, async base => {
      const response = await fetch(base + "/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "anything" })
      });
      assert.equal(response.status, 503);
    });
  } finally {
    close();
  }
});


test("admin employee management routes enforce admin access and preserve account rules", async () => {
  const { db, native, close } = await fixture();
  const env = {
    DB: db,
    SESSION_SECRET: "test-session-secret",
    SESSION_DAYS: "90",
    ADMIN_SECRET: "test-admin-secret",
    ADMIN_PASSWORD: "correct-admin-password",
    APP_TIMEZONE: "Asia/Shanghai"
  };
  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });
  const adminToken = await createSession(env, { role: "admin" });
  const adminCookie = cookie(adminToken, 3600).split(";")[0];
  const employeeToken = await createSession(env, { role: "employee", id: 1, name: "甲员工" });
  const employeeCookie = cookie(employeeToken, 3600).split(";")[0];

  async function post(base, path, body, session = adminCookie) {
    return fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(session ? { cookie: session } : {}) },
      body: JSON.stringify(body)
    });
  }

  try {
    await withServer(app, async base => {
      const denied = await fetch(base + "/api/admin/employees/manage");
      assert.equal(denied.status, 401);
      const employeeDenied = await fetch(base + "/api/admin/employees/manage", { headers: { cookie: employeeCookie } });
      assert.equal(employeeDenied.status, 401);
      const deniedCreate = await post(base, "/api/admin/employees", { name: "无权限员工", passcode: "1234" }, employeeCookie);
      assert.equal(deniedCreate.status, 401);

      const managed = await fetch(base + "/api/admin/employees/manage", { headers: { cookie: adminCookie } });
      assert.equal(managed.status, 200);
      const allEmployees = await managed.json();
      assert.deepEqual(allEmployees.employees.map(item => item.name), ["乙员工", "甲员工", "停用员工"]);

      const active = await fetch(base + "/api/admin/employees/list", { headers: { cookie: adminCookie } });
      assert.deepEqual((await active.json()).employees.map(item => item.name), ["乙员工", "甲员工"].sort());

      const invalid = await post(base, "/api/admin/employees", { name: "新员工", passcode: "123" });
      assert.equal(invalid.status, 400);
      const created = await post(base, "/api/admin/employees", { name: "新员工", passcode: "1234" });
      assert.equal(created.status, 200);
      const createdData = await created.json();
      assert.ok(Number.isInteger(createdData.id));
      const stored = native.prepare("SELECT name,passcode_salt,passcode_hash FROM employees WHERE id=?").get(createdData.id);
      assert.equal(stored.name, "新员工");
      assert.ok(stored.passcode_salt);
      assert.ok(stored.passcode_hash);
      assert.notEqual(stored.passcode_hash, "1234");

      const duplicate = await post(base, "/api/admin/employees", { name: "新员工", passcode: "5678" });
      assert.equal(duplicate.status, 409);

      const stopped = await post(base, "/api/admin/employees/status", { employeeId: 1, active: 0 });
      assert.equal(stopped.status, 200);
      assert.equal((await stopped.json()).active, 0);
      const restored = await post(base, "/api/admin/employees/status", { employeeId: 3, active: 1 });
      assert.equal(restored.status, 200);
      const invalidStatus = await post(base, "/api/admin/employees/status", { employeeId: 1, active: true });
      assert.equal(invalidStatus.status, 400);
      const missingStatus = await post(base, "/api/admin/employees/status", { employeeId: 999, active: 1 });
      assert.equal(missingStatus.status, 404);

      native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
        .run(1, "2026-06-01", "breakfast", "2026-06-01T01:00:00.000Z", "employee");
      const historyBlocked = await post(base, "/api/admin/employees/delete", { employeeId: 1 });
      assert.equal(historyBlocked.status, 409);
      const noHistoryDelete = await post(base, "/api/admin/employees/delete", { employeeId: createdData.id });
      assert.equal(noHistoryDelete.status, 200);
      assert.equal(native.prepare("SELECT id FROM employees WHERE id=?").get(createdData.id), undefined);
      const missingDelete = await post(base, "/api/admin/employees/delete", { employeeId: 999 });
      assert.equal(missingDelete.status, 404);
    });
  } finally {
    close();
  }
});


test("admin manual attendance, lunch absence cancellation and operation logs enforce admin rules", async () => {
  const { db, native, close } = await fixture();
  const env = {
    DB: db,
    SESSION_SECRET: "test-session-secret",
    SESSION_DAYS: "90",
    ADMIN_SECRET: "test-admin-secret",
    ADMIN_PASSWORD: "correct-admin-password",
    APP_TIMEZONE: "Asia/Shanghai"
  };
  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });
  const adminToken = await createSession(env, { role: "admin" });
  const adminCookie = cookie(adminToken, 3600).split(";")[0];
  const employeeToken = await createSession(env, { role: "employee", id: 1, name: "甲员工" });
  const employeeCookie = cookie(employeeToken, 3600).split(";")[0];

  async function post(base, path, body, session = adminCookie) {
    return fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(session ? { cookie: session } : {}) },
      body: JSON.stringify(body)
    });
  }

  try {
    await withServer(app, async base => {
      const noAuth = await post(base, "/api/admin/attendance", {
        employeeId: 1, date: "2026-06-02", meal: "breakfast"
      }, null);
      assert.equal(noAuth.status, 401);
      const employeeDenied = await post(base, "/api/admin/absence", {
        employeeId: 1, date: "2026-06-03", meal: "lunch"
      }, employeeCookie);
      assert.equal(employeeDenied.status, 401);
      const logsDenied = await fetch(base + "/api/admin/operation-logs");
      assert.equal(logsDenied.status, 401);

      native.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,?,?)")
        .run(1, "2026-06-02", "breakfast", "2026-06-01T10:00:00.000Z", "active", "admin");
      const attendance = await post(base, "/api/admin/attendance", {
        employeeId: 1, date: "2026-06-02", meal: "breakfast"
      });
      assert.equal(attendance.status, 200);
      const attendanceRow = native.prepare("SELECT source FROM meal_attendance WHERE employee_id=1 AND meal_date='2026-06-02' AND meal_type='breakfast'").get();
      assert.equal(attendanceRow.source, "admin");
      assert.equal(native.prepare("SELECT status FROM meal_absences WHERE employee_id=1 AND meal_date='2026-06-02'").get().status, "overridden");
      const duplicateAttendance = await post(base, "/api/admin/attendance", {
        employeeId: 1, date: "2026-06-02", meal: "breakfast"
      });
      assert.equal(duplicateAttendance.status, 409);

      const invalidMeal = await post(base, "/api/admin/absence", {
        employeeId: 2, date: "2026-06-03", meal: "dinner"
      });
      assert.equal(invalidMeal.status, 400);
      const invalidDate = await post(base, "/api/admin/attendance", {
        employeeId: 2, date: "2026-02-30", meal: "lunch"
      });
      assert.equal(invalidDate.status, 400);

      native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
        .run(2, "2026-06-04", "lunch", "2026-06-04T04:00:00.000Z", "employee");
      const attendanceConflict = await post(base, "/api/admin/absence", {
        employeeId: 2, date: "2026-06-04", meal: "lunch"
      });
      assert.equal(attendanceConflict.status, 400);

      const absence = await post(base, "/api/admin/absence", {
        employeeId: 2, date: "2026-06-03", meal: "lunch"
      });
      assert.equal(absence.status, 200);
      const activeAbsences = await fetch(base + "/api/admin/absences?date=2026-06-03", { headers: { cookie: adminCookie } });
      assert.equal(activeAbsences.status, 200);
      const absenceData = await activeAbsences.json();
      assert.equal(absenceData.absences.length, 1);
      assert.equal(absenceData.absences[0].name, "乙员工");
      const absenceId = absenceData.absences[0].id;

      const cancelled = await post(base, "/api/admin/absence/cancel", { id: absenceId });
      assert.equal(cancelled.status, 200);
      assert.equal(native.prepare("SELECT status FROM meal_absences WHERE id=?").get(absenceId).status, "cancelled");
      const cancelAgain = await post(base, "/api/admin/absence/cancel", { id: absenceId });
      assert.equal(cancelAgain.status, 404);

      const remaining = await fetch(base + "/api/admin/absences?date=2026-06-03", { headers: { cookie: adminCookie } });
      assert.deepEqual((await remaining.json()).absences, []);

      const logsResponse = await fetch(base + "/api/admin/operation-logs", { headers: { cookie: adminCookie } });
      assert.equal(logsResponse.status, 200);
      const logs = (await logsResponse.json()).logs;
      assert.deepEqual(logs.map(item => item.action_type).sort(), ["补录签到", "补录午餐报备", "取消午餐报备"].sort());
      assert.ok(logs.every(item => item.created_at && item.employee_name));
    });
  } finally {
    close();
  }
});


test("admin cleanup and clear-all routes enforce admin access and preserve employee accounts", async () => {
  const { db, native, close } = await fixture();
  const env = {
    DB: db,
    SESSION_SECRET: "test-session-secret",
    SESSION_DAYS: "90",
    ADMIN_SECRET: "test-admin-secret",
    ADMIN_PASSWORD: "correct-admin-password",
    APP_TIMEZONE: "Asia/Shanghai"
  };
  const worker = { async fetch() { return Response.json({ ok: false, error: "not found" }, { status: 404 }); } };
  const app = createApp({ worker, env });
  const adminToken = await createSession(env, { role: "admin" });
  const adminCookie = cookie(adminToken, 3600).split(";")[0];
  const employeeToken = await createSession(env, { role: "employee", id: 1, name: "甲员工" });
  const employeeCookie = cookie(employeeToken, 3600).split(";")[0];
  const today = todayInZone(env.APP_TIMEZONE);
  const [year, month] = today.split("-").map(Number);
  const cutoff = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
  const beforeCutoff = new Date(new Date(cutoff + "T00:00:00Z").getTime() - 86400000).toISOString().slice(0, 10);

  function post(base, path, session = adminCookie) {
    return fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(session ? { cookie: session } : {}) },
      body: "{}"
    });
  }

  try {
    native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
      .run(1, beforeCutoff, "breakfast", beforeCutoff + "T01:00:00.000Z", "employee");
    native.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,?)")
      .run(1, cutoff, "lunch", cutoff + "T04:00:00.000Z", "admin");
    native.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,?,?)")
      .run(2, beforeCutoff, "lunch", beforeCutoff + "T02:00:00.000Z", "active", "employee");
    native.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,?,?)")
      .run(2, cutoff, "lunch", cutoff + "T02:00:00.000Z", "active", "employee");
    native.exec("CREATE TABLE admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)");
    native.prepare("INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES(?,?,?,?,?,?)")
      .run("旧操作", 1, "甲员工", beforeCutoff, "breakfast", beforeCutoff + "T03:00:00.000Z");
    native.prepare("INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES(?,?,?,?,?,?)")
      .run("保留操作", 1, "甲员工", cutoff, "lunch", cutoff + "T03:00:00.000Z");

    await withServer(app, async base => {
      const noAuth = await fetch(base + "/api/admin/cleanup/preview");
      assert.equal(noAuth.status, 401);
      const employeeDenied = await post(base, "/api/admin/cleanup/execute", employeeCookie);
      assert.equal(employeeDenied.status, 401);
      const clearDenied = await post(base, "/api/admin/attendance/clear", null);
      assert.equal(clearDenied.status, 401);

      const previewResponse = await fetch(base + "/api/admin/cleanup/preview", { headers: { cookie: adminCookie } });
      assert.equal(previewResponse.status, 200);
      const preview = await previewResponse.json();
      assert.equal(preview.cutoffDate, cutoff);
      assert.equal(preview.attendanceCount, 1);
      assert.equal(preview.absenceCount, 1);
      assert.equal(preview.operationLogCount, 1);

      const cleanupResponse = await post(base, "/api/admin/cleanup/execute");
      assert.equal(cleanupResponse.status, 200);
      const cleanup = await cleanupResponse.json();
      assert.equal(cleanup.cutoffDate, cutoff);
      assert.equal(cleanup.attendanceDeleted, 1);
      assert.equal(cleanup.absenceDeleted, 1);
      assert.equal(cleanup.operationLogsDeleted, 1);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM meal_attendance").get().n, 1);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM meal_absences").get().n, 1);
      assert.equal(native.prepare("SELECT action_type FROM admin_operation_logs").get().action_type, "保留操作");

      const clearPreviewResponse = await fetch(base + "/api/admin/attendance/clear-preview", { headers: { cookie: adminCookie } });
      const clearPreview = await clearPreviewResponse.json();
      assert.equal(clearPreview.attendanceCount, 1);
      assert.equal(clearPreview.absenceCount, 1);

      const clearResponse = await post(base, "/api/admin/attendance/clear");
      assert.equal(clearResponse.status, 200);
      const cleared = await clearResponse.json();
      assert.equal(cleared.attendanceDeleted, 1);
      assert.equal(cleared.absenceDeleted, 1);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM meal_attendance").get().n, 0);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM meal_absences").get().n, 0);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM admin_operation_logs").get().n, 1);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM employees").get().n, 3);
      assert.equal(native.prepare("SELECT COUNT(*) AS n FROM employees WHERE id=1 AND name='甲员工'").get().n, 1);
    });
  } finally {
    close();
  }
});

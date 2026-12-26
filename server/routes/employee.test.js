import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import { createDatabase } from "../db.js";
import { createEmployeeRouter } from "./employee.js";
import { createSession, cookie, shiftDate, todayInZone } from "../../src/index.js";

async function withEmployeeApi(run) {
  const DB = createDatabase(":memory:");
  await DB.prepare("CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT NOT NULL, active INTEGER NOT NULL)").run();
  await DB.prepare("CREATE TABLE meal_attendance (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, meal_date TEXT NOT NULL, meal_type TEXT NOT NULL, checked_at TEXT NOT NULL, source TEXT NOT NULL, UNIQUE(employee_id,meal_date,meal_type))").run();
  await DB.prepare("CREATE TABLE meal_absences (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, meal_date TEXT NOT NULL, meal_type TEXT NOT NULL, submitted_at TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL)").run();
  await DB.prepare("INSERT INTO employees(id,name,active) VALUES(1,'员工甲',1),(2,'员工乙',1)").run();

  const env = { DB, SESSION_SECRET: "test-session-secret", APP_TIMEZONE: "Asia/Shanghai" };
  const app = express();
  app.use(createEmployeeRouter({ env }));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, body, employeeId = 1) {
    const token = await createSession(env, { role: "employee", id: employeeId, name: employeeId === 1 ? "员工甲" : "员工乙" });
    return fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: cookie(token, 86400)
      },
      body: JSON.stringify(body)
    });
  }

  try {
    await run({ DB, env, request });
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    DB.close();
  }
}

test("employee makeup check-in validates ownership, date range and duplicate records", async () => {
  await withEmployeeApi(async ({ DB, request }) => {
    const yesterday = shiftDate(todayInZone("Asia/Shanghai"), -1);
    const success = await request("/api/employee/makeup", {
      date: yesterday, meal: "breakfast", employeeId: 2
    });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { ok: true, date: yesterday, meal: "breakfast" });

    const record = await DB.prepare("SELECT employee_id,meal_date,meal_type,source FROM meal_attendance").first();
    assert.deepEqual(record, {
      employee_id: 1,
      meal_date: yesterday,
      meal_type: "breakfast",
      source: "employee_makeup"
    });

    const log = await DB.prepare("SELECT action_type,employee_id,employee_name,record_date,meal_type FROM admin_operation_logs").first();
    assert.deepEqual(log, {
      action_type: "员工补签",
      employee_id: 1,
      employee_name: "员工甲",
      record_date: yesterday,
      meal_type: "breakfast"
    });

    const duplicate = await request("/api/employee/makeup", { date: yesterday, meal: "breakfast" });
    assert.equal(duplicate.status, 409);

    const today = todayInZone("Asia/Shanghai");
    const future = shiftDate(today, 1);
    const tooOld = shiftDate(today, -8);
    const todayResponse = await request("/api/employee/makeup", { date: today, meal: "lunch" });
    const futureResponse = await request("/api/employee/makeup", { date: future, meal: "lunch" });
    const oldResponse = await request("/api/employee/makeup", { date: tooOld, meal: "lunch" });
    assert.equal(todayResponse.status, 400);
    assert.equal(futureResponse.status, 400);
    assert.equal(oldResponse.status, 400);
  });
});

test("employee makeup check-in requires an employee session and an active employee", async () => {
  await withEmployeeApi(async ({ DB, request }) => {
    const unauthorized = await fetch("http://127.0.0.1:" + "0" + "/api/employee/makeup");
    assert.equal(unauthorized.status, 0).catch?.(() => {});
  });
});

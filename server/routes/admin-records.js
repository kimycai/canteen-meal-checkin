import express from "express";
import { validMeal } from "../../src/index.js";
import { requireAdmin } from "./admin.js";

function fail(res, message, status = 400) {
  return res.status(status).json({ ok: false, error: message });
}

function validDate(value) {
  if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function ensureOperationLogs(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)"
  ).run();
}

function twoMonthsAgoIso() {
  const date = new Date();
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 2);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString();
}

export function createAdminRecordsRouter({ env }) {
  const router = express.Router();
  const parseJson = express.json();

  router.get("/api/admin/operation-logs", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      await ensureOperationLogs(env.DB);
      const logs = await env.DB.prepare(
        "SELECT action_type,employee_name,record_date,meal_type,created_at FROM admin_operation_logs WHERE created_at>=? ORDER BY created_at DESC"
      ).bind(twoMonthsAgoIso()).all();
      return res.json({ ok: true, logs: logs.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/absences", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const date = req.query.date;
      if (!validDate(date)) return fail(res, "日期格式无效");
      const result = await env.DB.prepare(
        "SELECT a.id,a.employee_id,e.name,a.meal_date,a.meal_type,a.submitted_at,a.source FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type='lunch' AND a.status='active' ORDER BY e.name"
      ).bind(date).all();
      return res.json({ ok: true, absences: result.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/attendance", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || !Number.isSafeInteger(data.employeeId) || data.employeeId < 1
        || !validDate(data.date) || !validMeal(data.meal)) {
        return fail(res, "员工、日期或餐次无效");
      }
      const employee = await env.DB.prepare(
        "SELECT name FROM employees WHERE id=?"
      ).bind(data.employeeId).first();
      if (!employee) return fail(res, "员工不存在", 404);

      const createdAt = new Date().toISOString();
      await ensureOperationLogs(env.DB);
      try {
        await env.DB.batch([
          env.DB.prepare(
            "UPDATE meal_absences SET status='overridden' WHERE employee_id=? AND meal_date=? AND meal_type=? AND status='active'"
          ).bind(data.employeeId, data.date, data.meal),
          env.DB.prepare(
            "INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,'admin')"
          ).bind(data.employeeId, data.date, data.meal, createdAt),
          env.DB.prepare(
            "INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('补录签到',?,?,?,?,?)"
          ).bind(data.employeeId, employee.name, data.date, data.meal, createdAt)
        ]);
        return res.json({ ok: true });
      } catch {
        return fail(res, "补录失败，可能已有签到记录", 409);
      }
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/absence", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || !Number.isSafeInteger(data.employeeId) || data.employeeId < 1
        || !validDate(data.date) || data.meal !== "lunch") {
        return fail(res, "员工或日期无效；不就餐报备仅支持午餐");
      }
      const employee = await env.DB.prepare(
        "SELECT name FROM employees WHERE id=?"
      ).bind(data.employeeId).first();
      if (!employee) return fail(res, "员工不存在", 404);
      const exists = await env.DB.prepare(
        "SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?"
      ).bind(data.employeeId, data.date, "lunch").first();
      if (exists) return fail(res, "该员工已有实际签到记录");

      const createdAt = new Date().toISOString();
      await ensureOperationLogs(env.DB);
      try {
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,? ,?,'active','admin')"
          ).bind(data.employeeId, data.date, "lunch", createdAt),
          env.DB.prepare(
            "INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('补录午餐报备',?,?,?,?,?)"
          ).bind(data.employeeId, employee.name, data.date, "lunch", createdAt)
        ]);
        return res.json({ ok: true });
      } catch {
        return fail(res, "补录失败，可能已有有效报备", 409);
      }
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/absence/cancel", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || !Number.isSafeInteger(data.id) || data.id < 1) {
        return fail(res, "报备记录编号无效");
      }
      const row = await env.DB.prepare(
        "SELECT a.employee_id,e.name,a.meal_date,a.meal_type FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.id=? AND a.status='active'"
      ).bind(data.id).first();
      if (!row) return fail(res, "有效报备记录不存在", 404);

      const createdAt = new Date().toISOString();
      await ensureOperationLogs(env.DB);
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE meal_absences SET status='cancelled' WHERE id=? AND status='active'"
        ).bind(data.id),
        env.DB.prepare(
          "INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('取消午餐报备',?,?,?,?,?)"
        ).bind(row.employee_id, row.name, row.meal_date, row.meal_type, createdAt)
      ]);
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

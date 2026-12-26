import express from "express";
import { todayInZone } from "../../src/index.js";
import { requireAdmin } from "./admin.js";

function ensureDateCutoff(env) {
  const today = todayInZone(env.APP_TIMEZONE || "Asia/Shanghai");
  const [year, month] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
}

async function ensureOperationLogs(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)"
  ).run();
}

function fail(res, message, status = 400) {
  return res.status(status).json({ ok: false, error: message });
}

export function createAdminMaintenanceRouter({ env }) {
  const router = express.Router();
  const parseJson = express.json();

  router.get("/api/admin/cleanup/preview", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      await ensureOperationLogs(env.DB);
      const cutoffDate = ensureDateCutoff(env);
      const [attendance, absence, logs] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance WHERE meal_date<?").bind(cutoffDate).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences WHERE meal_date<?").bind(cutoffDate).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM admin_operation_logs WHERE record_date<?").bind(cutoffDate).first()
      ]);
      return res.json({
        ok: true,
        cutoffDate,
        attendanceCount: attendance?.n || 0,
        absenceCount: absence?.n || 0,
        operationLogCount: logs?.n || 0
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/cleanup/execute", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      await ensureOperationLogs(env.DB);
      const cutoffDate = ensureDateCutoff(env);
      const results = await env.DB.batch([
        env.DB.prepare("DELETE FROM meal_attendance WHERE meal_date<?").bind(cutoffDate),
        env.DB.prepare("DELETE FROM meal_absences WHERE meal_date<?").bind(cutoffDate),
        env.DB.prepare("DELETE FROM admin_operation_logs WHERE record_date<?").bind(cutoffDate)
      ]);
      return res.json({
        ok: true,
        cutoffDate,
        attendanceDeleted: results[0].meta.changes,
        absenceDeleted: results[1].meta.changes,
        operationLogsDeleted: results[2].meta.changes
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/attendance/clear-preview", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const [attendance, absence] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences").first()
      ]);
      return res.json({
        ok: true,
        attendanceCount: attendance?.n || 0,
        absenceCount: absence?.n || 0
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/attendance/clear", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const results = await env.DB.batch([
        env.DB.prepare("DELETE FROM meal_attendance"),
        env.DB.prepare("DELETE FROM meal_absences")
      ]);
      return res.json({
        ok: true,
        attendanceDeleted: results[0].meta.changes,
        absenceDeleted: results[1].meta.changes
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

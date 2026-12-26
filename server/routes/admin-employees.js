import express from "express";
import { randomBytes } from "node:crypto";
import { hashPasscode } from "../../src/index.js";
import { requireAdmin } from "./admin.js";

function fail(res, message, status = 400) {
  return res.status(status).json({ ok: false, error: message });
}

export function createAdminEmployeesRouter({ env }) {
  const router = express.Router();
  const parseJson = express.json();

  router.get("/api/admin/employees/manage", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const result = await env.DB.prepare(
        "SELECT id,name,active FROM employees ORDER BY active DESC,name"
      ).all();
      return res.json({ ok: true, employees: result.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/employees/list", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const result = await env.DB.prepare(
        "SELECT id,name FROM employees WHERE active=1 ORDER BY name"
      ).all();
      return res.json({ ok: true, employees: result.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/employees", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || typeof data.name !== "string" || !data.name.trim()
        || typeof data.passcode !== "string" || data.passcode.length < 4 || data.passcode.length > 64) {
        return fail(res, "姓名不能为空，签到码长度须为4至64位");
      }
      const salt = randomBytes(16).toString("base64url");
      const hash = await hashPasscode(data.passcode, salt);
      try {
        const result = await env.DB.prepare(
          "INSERT INTO employees(name,passcode_salt,passcode_hash) VALUES(?,?,?)"
        ).bind(data.name.trim(), salt, hash).run();
        return res.json({ ok: true, id: result.meta.last_row_id });
      } catch {
        return fail(res, "员工姓名已存在", 409);
      }
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/employees/status", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || !Number.isInteger(data.employeeId) || ![0, 1].includes(data.active)) {
        return fail(res, "员工编号或状态无效");
      }
      const result = await env.DB.prepare(
        "UPDATE employees SET active=? WHERE id=?"
      ).bind(data.active, data.employeeId).run();
      if (!result.meta.changes) return fail(res, "员工不存在", 404);
      return res.json({ ok: true, active: data.active });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/admin/employees/delete", parseJson, async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const data = req.body;
      if (!data || !Number.isInteger(data.employeeId)) return fail(res, "员工编号无效");
      const employee = await env.DB.prepare(
        "SELECT id FROM employees WHERE id=?"
      ).bind(data.employeeId).first();
      if (!employee) return fail(res, "员工不存在", 404);

      const [attendance, absence] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance WHERE employee_id=?")
          .bind(data.employeeId).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences WHERE employee_id=?")
          .bind(data.employeeId).first()
      ]);
      if ((attendance?.n || 0) + (absence?.n || 0) > 0) {
        return fail(res, "该员工已有签到或报备历史，不能永久删除。建议停用账号，历史记录会继续保留。", 409);
      }
      await env.DB.prepare("DELETE FROM employees WHERE id=?").bind(data.employeeId).run();
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

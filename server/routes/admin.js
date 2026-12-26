import express from "express";
import {
  cookie,
  createSession,
  readSession,
  shiftDate,
  todayInZone,
  verifyAdminPassword
} from "../../src/index.js";

const MEALS = ["breakfast", "lunch", "dinner"];

function fail(res, message, status = 400) {
  return res.status(status).json({ ok: false, error: message });
}

function sessionRequest(req) {
  const protocol = req.protocol || "http";
  const host = req.get("host") || "localhost";
  return new Request(new URL(req.originalUrl || req.url, protocol + "://" + host), {
    method: "GET",
    headers: req.headers
  });
}

export async function requireAdmin(req, res, env) {
  const session = await readSession(sessionRequest(req), env);
  if (!session || session.role !== "admin") {
    fail(res, "请先以管理员身份登录", 401);
    return null;
  }
  return session;
}

function validMonth(value) {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function monthRange(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return {
    start: month + "-01",
    end: new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10)
  };
}

export function createAdminRouter({ env }) {
  const router = express.Router();
  const parseJson = express.json();

  router.post("/api/admin/login", parseJson, async (req, res, next) => {
    try {
      if (!env.ADMIN_PASSWORD || !env.ADMIN_SECRET || !env.SESSION_SECRET) {
        return fail(res, "管理员密钥尚未配置", 503);
      }
      if (!req.body || typeof req.body.password !== "string") {
        return fail(res, "请输入管理员密码");
      }
      if (!await verifyAdminPassword(env, req.body.password)) {
        return fail(res, "管理员密码错误", 401);
      }
      const token = await createSession(env, { role: "admin" });
      res.setHeader("Set-Cookie", cookie(token, Number(env.SESSION_DAYS || 90) * 86400));
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/overview", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const zone = env.APP_TIMEZONE || "Asia/Shanghai";
      const today = todayInZone(zone);
      const tomorrow = shiftDate(today, 1);
      const [active, ...mealRows] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM employees WHERE active=1").first(),
        ...MEALS.flatMap(meal => [
          env.DB.prepare(
            "SELECT e.id,e.name FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? ORDER BY e.name"
          ).bind(today, meal).all(),
          env.DB.prepare(
            "SELECT e.id,e.name FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? AND a.status='active' AND e.active=1 ORDER BY e.name"
          ).bind(tomorrow, meal).all()
        ])
      ]);
      const activeCount = active?.n || 0;
      const meals = {};
      MEALS.forEach((meal, index) => {
        const attendances = mealRows[index * 2].results || [];
        const absences = mealRows[index * 2 + 1].results || [];
        meals[meal] = {
          attendanceCount: attendances.length,
          attendances,
          absenceCount: absences.length,
          absences,
          expectedCount: Math.max(0, activeCount - absences.length)
        };
      });
      return res.json({ ok: true, today, tomorrow, activeCount, meals });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/monthly-summary", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const month = req.query.month || todayInZone(env.APP_TIMEZONE || "Asia/Shanghai").slice(0, 7);
      if (!validMonth(month)) return fail(res, "月份格式无效，请使用YYYY-MM");
      const { start, end } = monthRange(month);
      const result = await env.DB.prepare(
        "SELECT e.id,e.name,SUM(CASE WHEN a.meal_type='breakfast' THEN 1 ELSE 0 END) AS breakfastCount,SUM(CASE WHEN a.meal_type='lunch' THEN 1 ELSE 0 END) AS lunchCount,SUM(CASE WHEN a.meal_type='dinner' THEN 1 ELSE 0 END) AS dinnerCount,COUNT(a.id) AS totalCount FROM employees e LEFT JOIN meal_attendance a ON a.employee_id=e.id AND a.meal_date>=? AND a.meal_date<? GROUP BY e.id,e.name ORDER BY e.name"
      ).bind(start, end).all();
      return res.json({ ok: true, month, employees: result.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/admin/monthly-details", async (req, res, next) => {
    try {
      if (!await requireAdmin(req, res, env)) return;
      const month = req.query.month || todayInZone(env.APP_TIMEZONE || "Asia/Shanghai").slice(0, 7);
      if (!validMonth(month)) return fail(res, "月份格式无效，请使用YYYY-MM");
      const rawId = req.query.employeeId;
      const id = rawId === undefined || rawId === "" ? null : Number(rawId);
      if (id !== null && (!Number.isSafeInteger(id) || id < 1)) return fail(res, "员工编号无效");
      const { start, end } = monthRange(month);
      const [employees, attendance, absences] = await Promise.all([
        env.DB.prepare("SELECT id,name,active FROM employees WHERE (? IS NULL OR id=?) ORDER BY name").bind(id, id).all(),
        env.DB.prepare(
          "SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.checked_at,a.source FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date>=? AND a.meal_date<? AND (? IS NULL OR a.employee_id=?) ORDER BY a.meal_date,a.meal_type,e.name"
        ).bind(start, end, id, id).all(),
        env.DB.prepare(
          "SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.submitted_at,a.source FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date>=? AND a.meal_date<? AND a.status='active' AND (? IS NULL OR a.employee_id=?) AND NOT EXISTS (SELECT 1 FROM meal_attendance x WHERE x.employee_id=a.employee_id AND x.meal_date=a.meal_date AND x.meal_type=a.meal_type) ORDER BY a.meal_date,a.meal_type,e.name"
        ).bind(start, end, id, id).all()
      ]);
      return res.json({
        ok: true,
        month,
        employees: employees.results || [],
        attendance: attendance.results || [],
        absences: absences.results || []
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

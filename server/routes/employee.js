import express from "express";
import {
  cookie,
  createSession,
  hashPasscode,
  readSession,
  safeEqual,
  shiftDate,
  todayInZone,
  validMeal
} from "../../src/index.js";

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

export function createEmployeeRouter({ env }) {
  const router = express.Router();
  const parseJson = express.json();

  router.post("/api/employee/login", parseJson, async (req, res, next) => {
    try {
      const d = req.body;
      if (!d || typeof d.name !== "string" || typeof d.passcode !== "string") {
        return fail(res, "请填写姓名和签到码");
      }
      const employee = await env.DB.prepare(
        "SELECT id,name,passcode_salt,passcode_hash,active FROM employees WHERE name=?"
      ).bind(d.name.trim()).first();

      if (!employee || !employee.active) return fail(res, "员工不存在或账号已停用", 401);
      const hash = await hashPasscode(d.passcode, employee.passcode_salt);
      if (!safeEqual(new TextEncoder().encode(hash), new TextEncoder().encode(employee.passcode_hash))) {
        return fail(res, "姓名或签到码不正确", 401);
      }

      const token = await createSession(env, {
        role: "employee",
        id: employee.id,
        name: employee.name
      });
      res.setHeader("Set-Cookie", cookie(token, Number(env.SESSION_DAYS || 90) * 86400));
      return res.json({ ok: true, employee: { id: employee.id, name: employee.name } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/logout", (req, res) => {
    res.setHeader("Set-Cookie", cookie("", 0));
    return res.json({ ok: true });
  });

  router.get("/api/me", async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);

      const zone = env.APP_TIMEZONE || "Asia/Shanghai";
      const today = todayInZone(zone);
      const tomorrow = shiftDate(today, 1);
      const [attendance, absences] = await Promise.all([
        env.DB.prepare("SELECT meal_type FROM meal_attendance WHERE employee_id=? AND meal_date=?")
          .bind(session.id, today).all(),
        env.DB.prepare("SELECT meal_type FROM meal_absences WHERE employee_id=? AND meal_date=? AND status='active'")
          .bind(session.id, tomorrow).all()
      ]);

      return res.json({
        ok: true,
        employee: { id: session.id, name: session.name },
        attendedMeals: (attendance.results || []).map(row => row.meal_type),
        absenceMeals: (absences.results || []).map(row => row.meal_type)
      });
    } catch (error) {
      next(error);
    }
  });


  router.get("/api/employee/records", async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);
      const result = await env.DB.prepare(
        "SELECT meal_date,meal_type,'attendance' AS record_kind,source,'completed' AS status,checked_at AS created_at FROM meal_attendance WHERE employee_id=? AND meal_date>=date('now','-2 months') UNION ALL SELECT meal_date,meal_type,'absence' AS record_kind,source,status,submitted_at AS created_at FROM meal_absences WHERE employee_id=? AND meal_date>=date('now','-2 months') ORDER BY meal_date DESC,created_at DESC"
      ).bind(session.id, session.id).all();
      return res.json({ ok: true, records: result.results || [] });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/checkin", parseJson, async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);
      const d = req.body;
      if (!d || !validMeal(d.meal)) return fail(res, "餐次无效");

      const today = todayInZone(env.APP_TIMEZONE || "Asia/Shanghai");
      const old = await env.DB.prepare(
        "SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?"
      ).bind(session.id, today, d.meal).first();
      if (old) return fail(res, "这餐已经签到过了", 409);

      try {
        await env.DB.batch([
          env.DB.prepare("UPDATE meal_absences SET status='overridden' WHERE employee_id=? AND meal_date=? AND meal_type=? AND status='active'")
            .bind(session.id, today, d.meal),
          env.DB.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,'employee')")
            .bind(session.id, today, d.meal, new Date().toISOString())
        ]);
      } catch {
        return fail(res, "签到未成功，可能已经签到过，请刷新后查看", 409);
      }
      return res.json({ ok: true, date: today, meal: d.meal });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/employee/makeup", parseJson, async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);
      const data = req.body;
      if (!data || !validMeal(data.meal)) return fail(res, "餐次无效");

      const date = data.date;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return fail(res, "补签日期格式无效");
      }
      const parsed = new Date(date + "T00:00:00Z");
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        return fail(res, "补签日期无效");
      }

      const today = todayInZone(env.APP_TIMEZONE || "Asia/Shanghai");
      const earliest = shiftDate(today, -7);
      const latest = shiftDate(today, -1);
      if (date < earliest || date > latest) {
        return fail(res, "只能补签最近7天内（不含今天）的就餐记录");
      }

      const employee = await env.DB.prepare(
        "SELECT name,active FROM employees WHERE id=?"
      ).bind(session.id).first();
      if (!employee || !employee.active) return fail(res, "员工账号不存在或已停用", 403);

      const createdAt = new Date().toISOString();
      await env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)"
      ).run();

      try {
        await env.DB.batch([
          env.DB.prepare(
            "UPDATE meal_absences SET status='overridden' WHERE employee_id=? AND meal_date=? AND meal_type=? AND status='active'"
          ).bind(session.id, date, data.meal),
          env.DB.prepare(
            "INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,'employee_makeup')"
          ).bind(session.id, date, data.meal, createdAt),
          env.DB.prepare(
            "INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('员工补签',?,?,?,?,?)"
          ).bind(session.id, employee.name, date, data.meal, createdAt)
        ]);
      } catch {
        return fail(res, "补签失败，该日期该餐次可能已经有签到记录", 409);
      }
      return res.json({ ok: true, date, meal: data.meal });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/absence/bulk", parseJson, async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);

      const dates = req.body?.dates;
      if (!Array.isArray(dates) || dates.length < 1 || dates.length > 366) {
        return fail(res, "请选择1至366个报备日期");
      }

      const uniqueDates = new Set();
      for (const date of dates) {
        if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return fail(res, "报备日期格式无效");
        }
        const parsed = new Date(date + "T00:00:00Z");
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
          return fail(res, "报备日期无效：" + date);
        }
        if (uniqueDates.has(date)) return fail(res, "报备日期不能重复");
        uniqueDates.add(date);
      }

      const today = todayInZone(env.APP_TIMEZONE || "Asia/Shanghai");
      const earliest = shiftDate(today, 1);
      if (dates.some(date => date < earliest)) {
        return fail(res, "只能报备明天及以后的午餐");
      }

      const employee = await env.DB.prepare(
        "SELECT name,active FROM employees WHERE id=?"
      ).bind(session.id).first();
      if (!employee || !employee.active) return fail(res, "员工账号不存在或已停用", 403);

      const created = [];
      const skipped = [];
      const submittedAt = new Date().toISOString();

      for (const date of dates) {
        const attended = await env.DB.prepare(
          "SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type='lunch'"
        ).bind(session.id, date).first();
        if (attended) {
          skipped.push({ date, reason: "已有午餐签到记录" });
          continue;
        }

        const activeAbsence = await env.DB.prepare(
          "SELECT id FROM meal_absences WHERE employee_id=? AND meal_date=? AND meal_type='lunch' AND status='active'"
        ).bind(session.id, date).first();
        if (activeAbsence) {
          skipped.push({ date, reason: "已有有效报备" });
          continue;
        }

        try {
          await env.DB.prepare(
            "INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,'lunch',?,'active','employee')"
          ).bind(session.id, date, submittedAt).run();
          created.push(date);
        } catch {
          skipped.push({ date, reason: "该日期已有有效报备" });
        }
      }

      return res.json({ ok: true, meal: "lunch", created, skipped });
    } catch (error) {
      next(error);
    }
  });

  router.post("/api/absence", parseJson, async (req, res, next) => {
    try {
      const session = await readSession(sessionRequest(req), env);
      if (!session || session.role !== "employee") return fail(res, "请先登录", 401);
      const d = req.body;
      if (!d || d.meal !== "lunch") return fail(res, "不就餐报备仅支持午餐");

      const tomorrow = shiftDate(todayInZone(env.APP_TIMEZONE || "Asia/Shanghai"), 1);
      const attended = await env.DB.prepare(
        "SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?"
      ).bind(session.id, tomorrow, d.meal).first();
      if (attended) return fail(res, "该餐已有签到记录，不能报备不就餐");

      try {
        await env.DB.prepare(
          "INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,'active','employee')"
        ).bind(session.id, tomorrow, d.meal, new Date().toISOString()).run();
      } catch {
        return fail(res, "明日该餐已经报备过了", 409);
      }
      return res.json({ ok: true, date: tomorrow, meal: d.meal });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

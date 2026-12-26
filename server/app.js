import express from "express";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEmployeeRouter } from "./routes/employee.js";
import { createPublicRouter } from "./routes/public.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAdminEmployeesRouter } from "./routes/admin-employees.js";
import { createAdminRecordsRouter } from "./routes/admin-records.js";
import { createAdminMaintenanceRouter } from "./routes/admin-maintenance.js";

/**
 * Express HTTP adapter for the existing business handler.
 *
 * The Worker-compatible fetch handler remains the single source of business
 * rules during this migration. Express owns the Node.js HTTP lifecycle and
 * forwards requests/responses without parsing or rewriting request bodies.
 */
const DEFAULT_FRONTEND_DIST = resolve(dirname(fileURLToPath(import.meta.url)), "../frontend/dist");

export function createApp({ worker, env, frontendDist = DEFAULT_FRONTEND_DIST }) {
  if (!worker || typeof worker.fetch !== "function") {
    throw new TypeError("createApp requires a fetch-compatible worker");
  }
  if (!env?.DB) {
    throw new TypeError("createApp requires a database adapter");
  }

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  if (frontendDist && existsSync(frontendDist)) {
    app.use(express.static(frontendDist, {
      index: false,
      fallthrough: true,
      setHeaders(response, filePath) {
        if (filePath.endsWith("index.html")) response.setHeader("Cache-Control", "no-cache");
      }
    }));
  }

  app.use(createEmployeeRouter({ env }));
  app.use(createPublicRouter({ env }));
  app.use(createAdminRouter({ env }));
  app.use(createAdminEmployeesRouter({ env }));
  app.use(createAdminRecordsRouter({ env }));
  app.use(createAdminMaintenanceRouter({ env }));

  if (frontendDist && existsSync(frontendDist)) {
    app.get(["/", "/view", "/admin"], (req, res, next) => {
      res.sendFile(resolve(frontendDist, "index.html"), error => {
        if (error) next(error);
      });
    });
  }

  app.use(async (req, res) => {
    try {
      const protocol = req.protocol || "http";
      const host = req.get("host") || "localhost";
      const requestUrl = new URL(req.originalUrl || req.url, protocol + "://" + host);

      const request = new Request(requestUrl, {
        method: req.method,
        headers: req.headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : req,
        duplex: "half"
      });

      const response = await worker.fetch(request, env);
      res.status(response.status);

      for (const [name, value] of response.headers) {
        if (name.toLowerCase() !== "set-cookie") {
          res.setHeader(name, value);
        }
      }

      const cookies = response.headers.getSetCookie?.() || [];
      if (cookies.length) {
        res.setHeader("Set-Cookie", cookies);
      }

      if (req.method === "HEAD" || response.status === 204 || response.status === 304) {
        return res.end();
      }

      return res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error("请求处理失败：", error);
      if (res.headersSent) return res.end();
      return res.status(500).json({ ok: false, error: "服务器内部错误" });
    }
  });

  return app;
}

import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import worker from "../src/index.js";
import { createDatabase } from "./db.js";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
const DB_PATH = resolve(process.env.DB_PATH || "./data/canteen.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

const env = {
  DB: createDatabase(DB_PATH),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "",
  ADMIN_SECRET: process.env.ADMIN_SECRET || "",
  SESSION_SECRET: process.env.SESSION_SECRET || "",
  APP_TIMEZONE: process.env.APP_TIMEZONE || "Asia/Shanghai",
  SESSION_DAYS: process.env.SESSION_DAYS || "90"
};

const server = createServer(async (req, res) => {
  try {
    const protocol = req.headers["x-forwarded-proto"] || "http";
    const host = req.headers.host || "localhost";
    const url = `${protocol}://${host}${req.url}`;

    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : req,
      duplex: "half"
    });

    const response = await worker.fetch(request, env);

    res.statusCode = response.status;

    for (const [name, value] of response.headers) {
      if (name.toLowerCase() !== "set-cookie") {
        res.setHeader(name, value);
      }
    }

    const cookies = response.headers.getSetCookie?.() || [];
    if (cookies.length) {
      res.setHeader("Set-Cookie", cookies);
    }

    if (req.method === "HEAD" || response.status === 204) {
      res.end();
    } else {
      res.end(Buffer.from(await response.arrayBuffer()));
    }
  } catch (error) {
    console.error("请求处理失败：", error);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
    }
    res.end(JSON.stringify({ ok: false, error: "服务器内部错误" }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`食堂签到系统已启动：http://${HOST}:${PORT}`);
  console.log(`SQLite 数据库：${DB_PATH}`);
});

function shutdown() {
  server.close(() => {
    env.DB.close();
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

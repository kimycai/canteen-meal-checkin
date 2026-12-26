import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import worker from "../src/index.js";
import { createApp } from "./app.js";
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

const app = createApp({ worker, env });
const server = app.listen(PORT, HOST, () => {
  console.log(`食堂签到系统（Express）已启动：http://${HOST}:${PORT}`);
  console.log(`SQLite 数据库：${DB_PATH}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`收到 ${signal}，正在关闭服务…`);
  server.close(() => {
    env.DB.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

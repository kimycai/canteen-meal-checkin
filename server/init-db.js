import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const dbPath = resolve(process.env.DB_PATH || "./data/canteen.db");
const schemaPath = new URL("../schema.sql", import.meta.url);

mkdirSync(dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);

try {
  db.exec(readFileSync(schemaPath, "utf8"));
  console.log("SQLite 数据库结构初始化完成：", dbPath);
} finally {
  db.close();
}

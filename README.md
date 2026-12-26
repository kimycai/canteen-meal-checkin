# 企业食堂三餐签到系统

**版本说明：** 本代码对应前后端分离改造之前的版本，也是 Oracle 正式环境曾实际部署运行的版本。该版本采用 Node.js + SQLite，员工端和管理端页面由后端提供，前端使用原生 HTML/CSS/JavaScript，尚未采用后续的 Vue 前端与 Express API 分离架构。

本版本的历史正式部署代码提交为 `e9ad99350f7e08e83d89c25bee62489d4884549a`。该提交可用于查阅和恢复这一时期的代码。README 后续文档更新不会改变该历史提交本身。

基于 Node.js 22 + SQLite + 原生 HTML/CSS/JavaScript 的扫码网页应用。本版本使用本地 SQLite，不依赖 Cloudflare Workers 或 D1。

## 功能

- 员工使用姓名和个人签到码登录。
- 早餐、午餐、晚餐现场签到。
- 仅支持提前提交次日午餐不就餐报备。
- 管理端查看今日签到和次日午餐备餐统计。
- 管理员创建、停用、恢复员工账号。
- 管理员补录实际签到和午餐不就餐报备。
- 按指定月份查看每位员工的实际就餐次数。
- 按月份和员工查看每日三餐明细，区分员工签到、管理员补录、午餐不就餐报备。
- 查看管理员操作记录及预览、执行历史数据清理。
- 健康检查：`/health`。

月度就餐次数只统计实际签到（员工签到和管理员补录）；午餐不就餐报备不计为就餐。员工账号停用不影响其历史记录。

## 运行要求

- Node.js 22.24 或兼容的 Node.js 22 版本，需支持内置 `node:sqlite`。
- Linux、Windows 或 macOS。
- 本项目没有运行时第三方 npm 依赖。

## 环境变量

通过系统环境或 systemd 的 `EnvironmentFile` 配置以下变量。不要把真实密钥写入 Git：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `HOST` | 监听地址 | `127.0.0.1` |
| `PORT` | 监听端口 | `3000` |
| `DB_PATH` | SQLite 数据库绝对路径或相对路径 | `./data/canteen.db` |
| `ADMIN_PASSWORD` | 管理员登录密码 | 无，必须配置 |
| `ADMIN_SECRET` | 管理员密码校验用独立随机密钥 | 无，必须配置 |
| `SESSION_SECRET` | 登录会话签名用独立随机密钥 | 无，必须配置 |
| `APP_TIMEZONE` | 业务时区 | `Asia/Shanghai` |
| `SESSION_DAYS` | 登录会话有效天数 | `90` |

`ADMIN_SECRET` 和 `SESSION_SECRET` 应分别使用独立的高强度随机值。不要复用生产环境的管理员密码或密钥。

## 初始化 SQLite 数据库

在项目根目录执行：

```bash
DB_PATH=/绝对路径/preview-data/canteen.db npm run db:init
```

初始化脚本读取项目根目录的 `schema.sql`，自动创建数据库目录和表结构。表均使用 `IF NOT EXISTS`，不会删除已有数据。

**注意：** 重新部署或测试时，应使用独立的数据库路径。不要对已有正式数据库执行初始化、覆盖或清理操作；部署前先备份数据库。

## 启动服务

```bash
npm start
```

如需指定预览端口和数据库路径：

```bash
HOST=127.0.0.1 PORT=3001 DB_PATH=/绝对路径/preview-data/canteen-preview.db npm start
```

生产部署建议使用 systemd 管理进程，并通过权限为仅 root 可读的环境变量文件提供密码和密钥。不要将 Node 服务端口直接暴露到公网；应由 Nginx 反向代理。

## 代码检查

```bash
npm run check
```

## Oracle 部署说明

本版本曾在 Oracle Ubuntu 服务器上作为正式环境运行。历史部署使用 Node.js 22、SQLite、systemd 和 Nginx 反向代理。重新部署时仍需按目标服务器实际情况配置 Node.js、环境变量、数据库路径、systemd 服务和 Nginx。

如果只是恢复或测试本历史版本，建议使用独立目录、独立端口和独立 SQLite 数据库；不要覆盖当前运行中的新版本，也不要直接复用当前生产环境的数据库或密钥。

## 项目结构

- `src/index.js`：业务 API、员工页面和管理页面。
- `server/server.js`：Node.js HTTP 服务入口及 SQLite 连接。
- `server/db.js`：SQLite 到 D1 风格查询接口的适配层。
- `server/init-db.js`：本地 SQLite 数据库初始化脚本。
- `schema.sql`：数据库表结构。
- `package.json`：Node.js 启动、初始化和检查命令。

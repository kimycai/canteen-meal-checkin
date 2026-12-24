# 企业食堂三餐签到系统

基于 Cloudflare Workers + D1 + 原生 HTML/CSS/JavaScript 的微信扫码网页应用。

## 业务规则

- 员工扫描固定二维码进入系统，首次使用时通过姓名和个人签到码验证身份。
- 现场就餐签到：当天选择早餐、午餐或晚餐；每人每餐每天最多一条有效签到。
- 不就餐报备：只能在目标日期前一天提交，员工当天不能新增、修改或取消报备。
- 已报备不就餐的员工第二天仍可现场签到；签到成功后将对应报备标记为 `overridden`，保留审计记录。
- 管理统计：在职人数、有效不就餐报备人数、预计备餐人数、实际签到人数及名单。
- 默认时区：Asia/Shanghai。

## 数据安全

本项目使用独立测试 D1 数据库。不要连接旧项目的生产 D1，也不要在测试完成前替换旧二维码。

## 项目结构

- `src/index.js`：Worker API 与页面入口
- `schema.sql`：数据库结构
- `wrangler.toml`：Worker 与 D1 绑定配置
- `package.json`：本地开发脚本

## 初始化

1. 创建独立 D1 数据库。
2. 将数据库 ID 写入 `wrangler.toml`。
3. 执行 `npm run db:init`。
4. 配置 Worker Secrets：`ADMIN_PASSWORD`、`ADMIN_SECRET`、`SESSION_SECRET`。
5. 部署并完成员工、签到、报备和管理员统计测试。

不要将任何 Secret 写入 Git。

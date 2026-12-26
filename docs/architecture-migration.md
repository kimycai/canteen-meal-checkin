# 前后端分离改造方案

## 目标架构

- 前端：Vue 3 + Vue Router + Vite，负责页面和交互。
- 后端：Node.js + Express，统一提供 JSON API；迁移期间由 Express 承接 Node HTTP 生命周期，并将尚未拆分的旧业务请求转发给 Worker 兼容 fetch 处理器。
- 后续目标：逐项把业务接口迁移到 Express Router 和 service 模块，最终移除 Node 运行路径对 Worker 兼容处理器的依赖。
- 数据库：继续使用现有 SQLite，保留表结构和数据。
- 部署：同一台 Oracle 服务器、同一域名；Nginx 将页面资源交给前端静态构建产物，将 /api 和 /health 转发给 Node 服务。

## 迁移原则

1. 在独立分支进行，不直接修改 main。
2. 采用渐进迁移，不一次性重写所有业务接口。
3. 页面按员工端、公开查看端、管理员端逐个迁移。
4. 每迁移一个页面，核对对应 API、登录会话、权限、移动端显示和数据库读写。
5. 不复制、不重建、不清空生产数据库；不修改现有业务规则。
6. 前端与后端未完成独立测试前，不切换正式 Nginx 路由和 systemd 服务。

## 已完成

- 建立 Vue 3 + Vue Router + Vite 前端工程。
- 员工端、公开查看端、管理员后台均已迁移为 Vue 页面。
- 增加 Express 5 依赖和 `server/app.js`，由 Express 接管 Node HTTP 请求生命周期。
- `server/server.js` 已切换为 Express 启动入口。
- Express 适配层保留原始请求流、查询参数、响应状态、响应头及 HttpOnly session Cookie，不在适配层解析或改写业务请求体。
- 添加 Express 适配层自动化测试，并在 GitHub Actions 中加入后端语法检查、测试和前端构建。
- SQLite 适配器和现有数据库表结构继续保留，不迁移或重建生产数据。
- 员工登录、会话查询、三餐签到、次日午餐不就餐报备及退出接口已迁移到 `server/routes/employee.js`。
- `/view` 使用的今日签到、明日备餐、月度统计及每日明细接口已迁移到 `server/routes/public.js`，保持无需登录的只读访问。
- 员工路由复用旧系统的密码哈希、签名会话、时区日期计算和业务规则，其他尚未迁移的 API 继续由兼容 fetch 处理器接管。
- 增加基于内存 SQLite 的员工 API 集成测试，覆盖登录、会话、签到、重复提交和报备状态查询。
- 增加公开查看 API 的 SQLite 集成测试，覆盖今日/明日统计、月度实际签到统计、停用员工历史明细、报备与签到去重及参数校验。

## 当前边界与风险

当前属于渐进迁移阶段：Express 已成为 Node 服务入口，员工端 API 已由 Express Router 直接处理；管理员 API 仍暂时由 `src/index.js` 中的兼容 fetch 处理器执行。这是有意保留的过渡层，不应误认为所有 API 已经迁移完成。员工端已有内存 SQLite 集成测试，但尚未完成公开查看、管理员 API 和生产数据的完整回归测试。

## 下一阶段

1. 将公开查看 API 迁移到 Express Router/service。
2. 将管理员 API 分组迁移，并重点测试管理员 session 和权限边界。
3. 为管理员 API 增加 SQLite 集成测试。
4. 核对 Vue 页面与全部 API 的真实响应结构和异常处理。
5. 前端静态资源托管与独立预览环境回归测试。
6. 完成验收后再安排正式服务器切换。

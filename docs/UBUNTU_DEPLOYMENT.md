# Ubuntu 部署版使用与维护说明

> 项目：食堂三餐签到系统（canteen-meal-checkin）  
> 部署平台：Oracle Cloud Ubuntu 22.04 LTS  
> 项目目录：`/home/ubuntu/canteen-meal-checkin`  
> 当前访问方式：公网 IP + HTTP（尚未配置 HTTPS）  
>
> 本文区分现有服务器已验证的配置与尚未在新机器实测的一键安装脚本。请勿把“安装脚本已提交”理解为“全新服务器部署已验证”。

## 1. 系统组成

系统由以下部分组成：

- **Node.js 22**：运行应用服务，监听本机 `127.0.0.1:3000`。
- **SQLite**：保存员工、签到、午餐不就餐报备及管理员操作记录。
- **Nginx**：监听公网 TCP 80，将请求反向代理到 Node.js。
- **systemd**：管理应用进程，并在服务器重启后自动启动。
- **Python 3**：执行 SQLite 在线备份。
- **cron**：每天定时运行备份任务。

应用服务不直接向公网开放 3000 端口。Hysteria 使用的 **UDP 443** 属于另一项服务，部署或维护签到系统时不要修改、占用或清理它的配置。

## 2. 已有生产环境信息

| 项目 | 当前配置 |
|---|---|
| 操作系统 | Ubuntu 22.04.5 LTS |
| 架构 | x86_64 |
| CPU / 内存 | 2 vCPU / 约 956 MB RAM |
| Swap | 约 1 GB |
| Node.js | v22.24.0 |
| npm | 10.9.9 |
| Nginx | 1.18.0 |
| 项目目录 | `/home/ubuntu/canteen-meal-checkin` |
| 应用监听 | `127.0.0.1:3000` |
| 公网入口 | TCP 80 |
| 数据库 | `data/canteen.db`（以实际配置为准） |
| 备份目录 | `backups/` |
| 环境变量 | `/etc/canteen-meal-checkin.env` |

当前生产访问地址（如公网 IP 未变）：

- 员工签到：`http://152.70.4.189/`
- 管理后台：`http://152.70.4.189/admin`

没有配置域名和 HTTPS。公网 IP、云安全组及防火墙规则变化时，二维码中的网址也需要同步更新。

## 3. 项目文件结构

主要文件如下：

```text
canteen-meal-checkin/
├── schema.sql
├── package.json
├── src/
│   └── index.js
├── server/
│   ├── server.js
│   ├── db.js
│   └── backup.py
├── data/       # SQLite 数据库，勿提交到 Git
├── backups/    # 数据库备份，勿提交到 Git
├── install.sh  # Ubuntu 首次安装脚本
└── .gitignore
```

实际文件可能随版本调整，操作前应以服务器上的目录为准。

## 4. 首次部署到一台全新的 Ubuntu 服务器

### 4.1 前置条件

1. 准备一台 Ubuntu 22.04 或 24.04 x86_64 服务器。
2. 使用普通 sudo 用户登录，不要直接以 root 用户运行安装脚本。
3. 确认服务器可以访问 GitHub 私有仓库 `kimycai/canteen-meal-checkin`。
4. 在云平台安全组中按需放行 TCP 22 和 TCP 80。
5. 不要开放公网 TCP 3000。
6. 如果服务器还运行 Hysteria 或其他服务，先核对端口和 Nginx 配置，避免冲突。

### 4.2 获取项目

安装 Git（若系统尚未安装）：

```bash
sudo apt update
sudo apt install -y git
```

克隆私有仓库需要先配置好 GitHub 访问权限。不要把访问令牌写进命令历史、文档或公开仓库。

```bash
git clone https://github.com/kimycai/canteen-meal-checkin.git
cd canteen-meal-checkin
```

### 4.3 运行安装脚本

**注意：一键安装脚本已提交仓库，但尚未在全新 Ubuntu 机器上完成实机验证。首次使用前应先阅读脚本内容，并优先在测试服务器执行。不要在现有生产服务器上试跑。**

```bash
bash install.sh
```

脚本设计目标包括安装 Node.js、Nginx、SQLite 和 Python 依赖，初始化数据库，创建环境变量文件和 systemd 服务，配置 Nginx 反向代理及定时备份。

安装过程中按提示设置管理员密码。脚本生成的密钥和密码只保存在服务器环境变量文件中，不要复制到 GitHub 或聊天记录。

### 4.4 云防火墙

在 Oracle Cloud 控制台检查实例的网络安全列表/网络安全组：

- TCP 22：SSH 管理。
- TCP 80：员工和管理员网页访问。
- TCP 3000：不应对公网开放。
- UDP 443：如由 Hysteria 使用，保持其现有规则，不要误改。

Ubuntu 本机若启用了 UFW，也要核对相应规则。

## 5. 日常管理命令

以下命令在现有生产环境中使用。执行前确认项目目录和服务名称。

### 查看服务状态

```bash
sudo systemctl status canteen-meal-checkin --no-pager
sudo systemctl status nginx --no-pager
```

### 重启应用

```bash
sudo systemctl restart canteen-meal-checkin
```

### 查看应用日志

```bash
sudo journalctl -u canteen-meal-checkin -n 100 --no-pager
```

实时查看：

```bash
sudo journalctl -u canteen-meal-checkin -f
```

### 检查 Nginx 配置并重载

```bash
sudo nginx -t
sudo systemctl reload nginx
```

### 检查健康状态

```bash
curl http://127.0.0.1/health
```

正常时应返回类似：

```json
{"ok":true,"service":"canteen-meal-checkin","status":"ready"}
```

## 6. 数据库与备份

### 6.1 数据保存位置

数据库位于项目的 `data/` 目录，备份位于 `backups/`。请先通过实际配置确认数据库文件名，不要凭文档猜测后直接操作。

`data/` 和 `backups/` 都属于运行数据，不应提交到 GitHub。

### 6.2 自动备份

现有生产环境配置为每天北京时间凌晨 02:00 运行备份。服务器时区为 UTC，因此 cron 时间为 UTC 18:00：

```cron
0 18 * * * /usr/bin/python3 /home/ubuntu/canteen-meal-checkin/server/backup.py >> /home/ubuntu/canteen-meal-checkin/backups/backup.log 2>&1
```

备份脚本使用 SQLite backup API，并执行完整性检查；备份文件权限应限制为仅服务器用户可读写。脚本保留最近 14 份备份。

检查备份文件：

```bash
ls -lah /home/ubuntu/canteen-meal-checkin/backups/
```

查看备份日志：

```bash
tail -n 100 /home/ubuntu/canteen-meal-checkin/backups/backup.log
```

### 6.3 恢复注意事项

恢复数据库前：

1. 暂停应用服务，避免恢复期间继续写入。
2. 先复制一份当前数据库作为应急备份。
3. 确认目标备份文件完整且来源可信。
4. 恢复后检查数据库完整性和关键表记录。
5. 启动服务并检查员工登录、签到、后台统计等功能。

不要在没有确认数据库路径和备份文件的情况下执行覆盖操作。建议先在测试目录验证恢复流程。

## 7. 业务规则与管理功能

### 7.1 三餐签到

- 支持早餐、午餐、晚餐签到。
- 员工通过二维码进入网页，使用姓名和个人签到码登录。
- 午餐支持提前报备不就餐；早餐和晚餐不需要报备。
- 员工自行签到和管理员补录均计入实际签到统计。

### 7.2 月度统计

- 按指定月份统计每位员工早餐、午餐、晚餐和总次数。
- 员工自行签到和管理员补录均计入。
- 午餐不就餐报备不计为实际就餐次数。
- 已停用员工的历史签到仍可纳入对应月份统计。
- 页面按员工展示，不额外显示全体合计行。

### 7.3 员工停用与历史数据

停用员工用于阻止其继续登录或签到，同时保留员工资料和历史记录。员工账号资料与业务记录应分开管理。

**永久删除员工资料、同时保留其历史签到和报备记录**属于需要特别谨慎实现的管理操作：删除前必须二次确认；历史记录必须保留可识别的员工姓名快照，不能因员工资料删除而级联删除业务记录。若当前代码版本尚未实现该功能，不要通过直接执行 SQL 删除员工。

### 7.4 历史数据清理

当前规则为管理员每月手动清理，保留当月和上个月；清理上上个月及以前的签到、午餐报备和管理员操作记录。员工账号资料不属于这些业务记录，不随历史清理删除。

**重要：月度统计依赖签到明细。清理某个月的签到记录后，将无法再从系统中统计该月的完整签到次数。** 清理前应先确认统计和留存需求，并确保已有可用备份。

## 8. 更新代码的注意事项

当前生产服务器已有运行中的项目文件和数据。不要直接在生产机执行未经检查的 `git pull`，也不要在生产服务器运行首次安装脚本。

建议更新流程：

1. 先备份数据库和当前项目文件。
2. 在测试服务器或独立目录获取新版本。
3. 检查代码差异、依赖变化、数据库 schema 变化和安装脚本。
4. 在测试环境验证员工签到、管理员登录、补录、报备、月度统计和备份恢复。
5. 制定回滚方案后，再安排生产更新。
6. 更新后检查服务状态、健康接口和关键业务功能。

不要覆盖 `/etc/canteen-meal-checkin.env`，不要删除 `data/` 或 `backups/`。

## 9. 常见故障排查

| 现象 | 优先检查 |
|---|---|
| 网页无法打开 | Oracle 安全组 TCP 80、UFW、Nginx 状态 |
| Nginx 返回 502 | Node 服务状态、应用日志、127.0.0.1:3000 监听 |
| 健康检查失败 | `systemctl status` 和 `journalctl` |
| 管理员无法登录 | 环境变量文件是否存在、服务是否加载了最新配置；不要公开密码 |
| 数据或统计异常 | 数据库路径、备份时间、业务记录是否被清理 |
| 备份未生成 | cron 配置、Python 脚本执行结果、备份日志和磁盘空间 |

常用检查：

```bash
df -h
sudo systemctl is-active canteen-meal-checkin
sudo systemctl is-enabled canteen-meal-checkin
sudo systemctl is-active nginx
sudo nginx -t
```

## 10. 安全提醒

- 不要公开管理员密码、签到码、SESSION_SECRET、ADMIN_SECRET 或 GitHub 访问令牌。
- 不要把 `.env`、数据库、备份文件提交到 Git。
- 不要向公网开放 Node.js 的 3000 端口。
- 不要为了部署签到系统而修改 Hysteria 的 UDP 443 配置。
- 定期检查系统更新、磁盘空间、备份结果和恢复可用性。
- 当前 HTTP 访问没有传输加密；如以后配置 HTTPS，应先准备域名并评估与现有服务的端口及 Nginx 配置关系。

---

## 版本状态说明

- 现有 Oracle Ubuntu 生产环境的 Node.js、Nginx、systemd、健康检查和备份流程曾完成实际检查。
- 数据库备份与恢复流程曾进行过测试。
- 全新服务器的一键安装脚本已进入 GitHub 仓库，但尚未完成新机器实测。
- 本文中的新机器安装流程是脚本设计说明，不代表已通过完整验收。

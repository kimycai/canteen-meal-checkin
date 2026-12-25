#!/usr/bin/env bash
# 企业食堂三餐签到系统：Ubuntu 22.04/24.04 一键部署
# 在已克隆的项目根目录，以普通 ubuntu 用户运行：bash install.sh
set -Eeuo pipefail

APP_NAME="canteen-meal-checkin"
APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
APP_USER="$(id -un)"
ENV_FILE="/etc/${APP_NAME}.env"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
NGINX_FILE="/etc/nginx/sites-available/${APP_NAME}"
LOG_FILE="/var/log/${APP_NAME}-install.log"

log() { printf '\n[安装] %s\n' "$*"; }
die() { printf '\n[错误] %s\n' "$*" >&2; exit 1; }
trap 'rc=$?; echo "[失败] 安装中断，退出码：$rc。请保留现场，不要删除 data/ 或 backups/。" >&2; exit "$rc"' ERR

[[ "$APP_USER" != "root" ]] || die "请使用普通用户运行，不要直接以 root 运行。"
command -v sudo >/dev/null 2>&1 || die "系统未安装 sudo。"
sudo -v
[[ -f "$APP_DIR/src/index.js" && -f "$APP_DIR/schema.sql" ]] || die "请在项目根目录运行本脚本。"
[[ -f "$APP_DIR/server/server.js" && -f "$APP_DIR/server/db.js" && -f "$APP_DIR/server/backup.py" ]] || die "缺少 server 运行文件，请先同步完整仓库。"
[[ -f "$APP_DIR/package.json" ]] || die "缺少 package.json。"

. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || die "本脚本仅支持 Ubuntu。"
[[ "${VERSION_ID:-}" == "22.04" || "${VERSION_ID:-}" == "24.04" ]] || die "支持 Ubuntu 22.04/24.04，当前为 ${VERSION_ID:-未知}。"
[[ "$(uname -m)" == "x86_64" || "$(uname -m)" == "aarch64" ]] || die "当前 CPU 架构暂不支持：$(uname -m)。"

if [[ -e "$ENV_FILE" ]]; then
  die "$ENV_FILE 已存在。为防止覆盖现有密钥，安装中止；请先确认是否为本系统配置。"
fi
if [[ -e "$SERVICE_FILE" || -e "$NGINX_FILE" ]]; then
  die "检测到同名 systemd/Nginx 配置，拒绝覆盖。"
fi

if [[ -f "$APP_DIR/data/canteen.db" ]]; then
  die "检测到已有数据库 data/canteen.db。为防止误操作，首次安装脚本不接管已有数据库。"
fi

if command -v ss >/dev/null 2>&1 && sudo ss -ltn '( sport = :80 or sport = :3000 )' | grep -q LISTEN; then
  if sudo ss -ltnp '( sport = :3000 )' | grep -q LISTEN; then
    die "TCP 3000 已被占用，请先查明服务，脚本不会停止其他服务。"
  fi
fi

sudo install -d -m 0755 /var/log
sudo touch "$LOG_FILE"
sudo chmod 0600 "$LOG_FILE"

log "更新软件包索引并安装系统依赖"
sudo apt-get update
sudo apt-get install -y ca-certificates curl git nginx sqlite3 python3

if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  log "安装 Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || die "Node.js 22 或更高版本安装失败。"

log "准备应用目录和数据库"
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"
chmod 0700 "$APP_DIR/data" "$APP_DIR/backups"
if [[ ! -e "$APP_DIR/data/canteen.db" ]]; then
  sqlite3 "$APP_DIR/data/canteen.db" < "$APP_DIR/schema.sql"
  chmod 0600 "$APP_DIR/data/canteen.db"
fi
sqlite3 "$APP_DIR/data/canteen.db" 'PRAGMA integrity_check;' | grep -qx 'ok' || die "SQLite 数据库完整性检查失败。"

log "设置管理员密码和会话密钥"
read -r -s -p "请设置管理员登录密码（输入不显示）：" ADMIN_PASSWORD
printf '\n'
[[ "${#ADMIN_PASSWORD}" -ge 12 ]] || die "管理员密码至少需要 12 个字符。"
ADMIN_SECRET="$(openssl rand -hex 32)"
SESSION_SECRET="$(openssl rand -hex 32)"
sudo install -m 0600 /dev/null "$ENV_FILE"
{
  printf 'ADMIN_PASSWORD=%s\n' "$ADMIN_PASSWORD"
  printf 'ADMIN_SECRET=%s\n' "$ADMIN_SECRET"
  printf 'SESSION_SECRET=%s\n' "$SESSION_SECRET"
  printf 'APP_TIMEZONE=Asia/Shanghai\n'
  printf 'SESSION_DAYS=90\n'
  printf 'HOST=127.0.0.1\n'
  printf 'PORT=3000\n'
} | sudo tee "$ENV_FILE" >/dev/null
unset ADMIN_PASSWORD ADMIN_SECRET SESSION_SECRET

log "创建 systemd 服务"
sudo tee "$SERVICE_FILE" >/dev/null <<EOF
[Unit]
Description=Canteen Meal Check-in
After=network.target

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node $APP_DIR/server/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=$APP_DIR/data $APP_DIR/backups

[Install]
WantedBy=multi-user.target
EOF

log "配置 Nginx 反向代理（仅使用 TCP 80，不修改 UDP 443）"
sudo tee "$NGINX_FILE" >/dev/null <<'EOF'
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

# Ubuntu 默认站点会与本项目的 default_server 冲突；仅移除默认站点启用链接，不删除其配置文件。
if [[ -L /etc/nginx/sites-enabled/default ]]; then
  sudo rm /etc/nginx/sites-enabled/default
fi
sudo ln -s "$NGINX_FILE" "/etc/nginx/sites-enabled/$APP_NAME"
sudo nginx -t

log "配置每日北京时间 02:00 数据库备份（保留最近 14 份）"
CRON_LINE="0 18 * * * /usr/bin/python3 $APP_DIR/server/backup.py >> $APP_DIR/backups/backup.log 2>&1"
( crontab -l 2>/dev/null | grep -Fv "$APP_DIR/server/backup.py" || true; printf '%s\n' "$CRON_LINE" ) | crontab -

log "启动服务"
sudo systemctl daemon-reload
sudo systemctl enable --now "$APP_NAME"
sudo systemctl reload nginx

log "检查健康状态"
sleep 2
if ! curl -fsS http://127.0.0.1/health; then
  sudo systemctl --no-pager --full status "$APP_NAME" || true
  die "健康检查失败，请检查：sudo journalctl -u $APP_NAME -n 100 --no-pager"
fi

log "部署完成"
PUBLIC_IP="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
echo "员工签到地址：http://${PUBLIC_IP:-服务器公网IP}/"
echo "管理后台地址：http://${PUBLIC_IP:-服务器公网IP}/admin"
echo "环境配置：$ENV_FILE（权限 600）"
echo "数据库：$APP_DIR/data/canteen.db"
echo "备份目录：$APP_DIR/backups（每日北京时间 02:00，保留 14 份）"
echo "请在云服务商安全规则中放行 TCP 80、TCP 22；不要向公网开放 TCP 3000。"
echo "如需查看服务：sudo systemctl status $APP_NAME"
echo "如需查看日志：sudo journalctl -u $APP_NAME -f"

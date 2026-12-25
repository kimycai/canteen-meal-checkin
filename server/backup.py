import os
import sqlite3
from datetime import datetime
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
SOURCE = BASE / "data" / "canteen.db"
BACKUP_DIR = BASE / "backups"

if not SOURCE.is_file():
    raise FileNotFoundError(f"数据库文件不存在：{SOURCE}")

BACKUP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
os.chmod(BACKUP_DIR, 0o700)

target = BACKUP_DIR / ("canteen-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".db")

src = sqlite3.connect(str(SOURCE), timeout=30)
dst = sqlite3.connect(str(target))

try:
    src.backup(dst)
    result = dst.execute("PRAGMA integrity_check").fetchone()[0]
    if result != "ok":
        raise RuntimeError("备份完整性检查失败：" + result)
finally:
    dst.close()
    src.close()

os.chmod(target, 0o600)

files = sorted(BACKUP_DIR.glob("canteen-*.db"), key=lambda f: f.stat().st_mtime, reverse=True)
for old in files[14:]:
    old.unlink()

print(f"备份成功：{target}")
print(f"文件大小：{target.stat().st_size} 字节")
print(f"完整性检查：{result}")
print(f"当前保留备份：{min(len(files), 14)} 份")

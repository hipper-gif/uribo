"""Xserver MySQL（twinklemark_app）のパスワードを Mneme credentials から読んで標準出力に1行だけ出す。

tkcImportCli.ts が URIBO_DB_PASS の無いときに呼ぶ（古いパスワードを既定値に持たない＝2026-12-07 ERROR 1045）。
人が画面で見るための道具ではない。
"""
from __future__ import annotations

import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass
from env_token import token

base = os.environ.get("MNEME_API_URL", "https://twinklemark.xsrv.jp/mneme-api/index.php")
q = urllib.parse.urlencode({"service_name": "eq.phpmyadmin-sv16114.xserver.jp",
                            "username": "eq.twinklemark_app", "select": "password"})
req = urllib.request.Request(f"{base.rstrip('/')}/credentials?{q}",
                             headers={"Authorization": f"Bearer {token('MNEME_API_TOKEN')}"})
with urllib.request.urlopen(req, timeout=30) as r:
    rows = json.loads(r.read().decode("utf-8"))
if len(rows) != 1 or not rows[0].get("password"):
    sys.exit(f"Mneme credentials に twinklemark_app のパスワードが1件ありません（{len(rows)}件）")
print(rows[0]["password"])

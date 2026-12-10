"""API の鍵を読む 1 か所（古い鍵を既定値に持たない＝2026-12-07 旧 Nicolio 鍵で 401）。

読む順: 環境変数（scripts/.env を load_dotenv した分を含む）→ clio/.env（朝の token_refresh が今の値に合わせる）
→ どちらにも無ければ止まる（黙って古い値で動かない）。

Usage:
    from env_token import token
    API_TOKEN = token("NICOLIO_API_TOKEN")
"""
from __future__ import annotations

import os
from pathlib import Path

_REPO = Path(__file__).resolve().parent.parent


def _clio_env_candidates() -> list[Path]:
    c = []
    if os.environ.get("CLIO_DIR"):
        c.append(Path(os.environ["CLIO_DIR"]) / ".env")
    c.append(_REPO.parent / "clio" / ".env")          # フラット配置（C:\dev\clio 等）
    c.append(_REPO.parent.parent / "clio" / ".env")   # projects\ の一つ上に clio（DESKTOP-A510H29 等）
    c.append(Path.home() / "clio" / ".env")
    return c


def _read_env(p: Path, name: str) -> str:
    for ln in p.read_text(encoding="utf-8").splitlines():
        if ln.startswith(name + "="):
            return ln.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def token(name: str) -> str:
    v = os.environ.get(name, "").strip()
    if v:
        return v
    for p in _clio_env_candidates():
        if p.exists():
            v = _read_env(p, name)
            if v:
                os.environ[name] = v
                return v
    raise RuntimeError(f"{name} が無い（uribo/scripts/.env か clio/.env に入れる。clio で python scripts/token_refresh.py）")

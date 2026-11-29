"""Ghép src/ thành scripts/<id>.user.js và ghi index.json.

Chạy ở thư mục gốc repo:  python tools/build.py
Kiểm file sinh ra đã khớp src/ chưa (không ghi gì):  python tools/build.py --check

- Thứ tự ghép: core.js rồi các module theo "modules" trong src/meta.json.
- Cài đặt (settings/<id>.json) được nhúng vào script (WN_SETTINGS) và vào index.json.
- sha256 trong index.json tính trên đúng từng byte của file script (UTF-8, xuống dòng LF).
"""

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = "CozyCode890/webnovel-scripts"
BRANCH = "main"
RAW = f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/"
INDEX_SCHEMA = 1


def read_text(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    if text.startswith("﻿"):
        text = text[1:]
    return text.replace("\r\n", "\n").replace("\r", "\n")


def header(meta: dict, path: str) -> str:
    url = RAW + path
    rows = [
        ("name", meta["name"]),
        ("namespace", meta["namespace"]),
        ("version", meta["version"]),
        ("description", meta["description"]),
        ("homepageURL", f"https://github.com/{REPO}"),
        ("supportURL", f"https://github.com/{REPO}/issues"),
        ("updateURL", url),
        ("downloadURL", url),
        ("match", "https://webnovel.vn/*"),
        ("run-at", "document-end"),
        ("grant", "none"),
        ("inject-into", "page"),
        ("noframes", None),
    ]
    width = max(len(k) for k, _ in rows) + 2
    lines = ["// ==UserScript=="]
    for key, value in rows:
        tag = "@" + key
        lines.append(f"// {tag}" if value is None else f"// {tag.ljust(width)}{value}")
    lines.append("// ==/UserScript==")
    return "\n".join(lines) + "\n"


def indent(text: str) -> str:
    return "\n".join(("  " + line) if line.strip() else "" for line in text.rstrip("\n").split("\n"))


def build() -> dict:
    meta = json.loads(read_text(ROOT / "src" / "meta.json"))
    settings = json.loads(read_text(ROOT / "settings" / f"{meta['id']}.json"))
    keys = [item["key"] for item in settings["items"]]
    if len(keys) != len(set(keys)):
        raise SystemExit("settings: trùng khoá")

    script_path = f"scripts/{meta['id']}.user.js"
    meta_js = {"id": meta["id"], "version": meta["version"], "minApp": meta["minApp"]}
    parts = [
        header(meta, script_path),
        "/* File sinh ra bằng tools/build.py từ src/. Sửa ở src/ rồi build lại, đừng sửa file này. */",
        "(function () {",
        "  'use strict';",
        "",
        "  var WN_META = " + json.dumps(meta_js, ensure_ascii=False) + ";",
        "  var WN_SETTINGS = " + json.dumps(settings, ensure_ascii=False) + ";",
        "",
    ]
    for name in ["core.js"] + meta["modules"]:
        src = ROOT / "src" / name
        if not src.exists():
            raise SystemExit(f"thiếu src/{name}")
        parts.append(f"  /* ---------- src/{name} ---------- */")
        parts.append(indent(read_text(src)))
        parts.append("")
    parts.append("  WN.start();")
    parts.append("})();")
    script = ("\n".join(parts) + "\n").encode("utf-8")

    index = {
        "schema": INDEX_SCHEMA,
        "repo": REPO,
        "branch": BRANCH,
        "scripts": [
            {
                "id": meta["id"],
                "name": meta["name"],
                "version": meta["version"],
                "description": meta["description"],
                "path": script_path,
                "url": RAW + script_path,
                "sha256": hashlib.sha256(script).hexdigest(),
                "size": len(script),
                "minApp": meta["minApp"],
                "settings": settings,
            }
        ],
    }
    index_bytes = (json.dumps(index, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return {ROOT / script_path: script, ROOT / "index.json": index_bytes}


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    outputs = build()
    if "--check" in sys.argv[1:]:
        stale = [p for p, data in outputs.items() if not p.exists() or p.read_bytes() != data]
        for p in stale:
            print(f"cần build lại: {p.relative_to(ROOT).as_posix()}")
        return 1 if stale else 0
    for path, data in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        print(f"đã ghi {path.relative_to(ROOT).as_posix()} ({len(data)} byte)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Theo dõi thay đổi HTML và các file JS của trang chương webnovel.vn.

Chạy từ bất kỳ đâu (đường dẫn --state mặc định tính từ thư mục gốc repo):
  python tools/watch_site.py
  python tools/watch_site.py --report report.md --github-output
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_URL = "https://webnovel.vn/luan-hoi-nhac-vien/chuong-1/"
DEFAULT_STATE = "watch/state.json"

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
REQUEST_TIMEOUT = 30
RETRY_DELAYS = (5, 15)  # 3 lần thử: chờ 5 s sau lần 1, 15 s sau lần 2
ALLOWED_HOSTS = ("cdn.webnovel.vn", "webnovel.vn")
SCHEMA_VERSION = 1

CHAPTER_ID_RE = re.compile(r"""\bid\s*=\s*(['"])chapter-c\1""")

SIGNATURE_PATTERNS: dict[str, re.Pattern[str]] = {
    "chapter-c": CHAPTER_ID_RE,
    "reader__chapter": re.compile(
        r"""\bclass\s*=\s*(['"])(?:[^'"]*\s)?reader__chapter(?:\s[^'"]*)?\1"""
    ),
    "breadcrumb": re.compile(
        r"""<nav\b[^>]*\bclass\s*=\s*(['"])(?:[^'"]*\s)?breadcrumb(?:\s[^'"]*)?\1""",
        re.IGNORECASE,
    ),
    "word-count-container": re.compile(
        r"""\bclass\s*=\s*(['"])(?:[^'"]*\s)?word-count-container(?:\s[^'"]*)?\1"""
    ),
    "reader__actions": re.compile(
        r"""\bclass\s*=\s*(['"])(?:[^'"]*\s)?reader__actions(?:\s[^'"]*)?\1"""
    ),
    "rel-next": re.compile(r"""\brel\s*=\s*(['"])next\1"""),
    "rel-prev": re.compile(r"""\brel\s*=\s*(['"])prev\1"""),
    "var-chap_id": re.compile(r"""\bchap_id\s*="""),
    "var-story_id": re.compile(r"""\bstory_id\s*="""),
    "var-cnumber": re.compile(r"""\bcnumber\s*="""),
    "var-sname": re.compile(r"""\bsname\s*="""),
    "var-slug": re.compile(r"""\bslug\s*="""),
    "og-image": re.compile(r"""\bproperty\s*=\s*(['"])og:image\1"""),
    "tts-js": re.compile(
        r"""<script\b[^>]*\bsrc\s*=\s*(['"])[^'"]*\btts\.js(?:\?[^'"]*)?\1""",
        re.IGNORECASE,
    ),
}


class FetchError(Exception):
    """Lỗi khi tải URL sau khi đã thử lại."""

    def __init__(self, message: str, status: int | None = None, body: bytes = b"") -> None:
        super().__init__(message)
        self.status = status
        self.body = body


class ScriptSrcParser(HTMLParser):
    """Lấy thuộc tính src từ các thẻ <script> thật (bỏ qua chú thích và chuỗi inline)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.srcs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._collect(tag, attrs)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._collect(tag, attrs)

    def _collect(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "script":
            return
        for name, value in attrs:
            if name.lower() == "src" and value:
                src = value.strip()
                if src:
                    self.srcs.append(src)
                break


def decode_body(raw: bytes, content_encoding: str | None) -> bytes:
    """Giải nén gzip/deflate nếu server trả về."""
    enc = (content_encoding or "").strip().lower()
    if enc == "gzip":
        return gzip.decompress(raw)
    if enc == "deflate":
        return zlib.decompress(raw)
    return raw


def fetch_bytes(url: str) -> tuple[int, str, bytes]:
    """Tải URL với User-Agent Chrome Linux, timeout 30s, thử lại 3 lần (chờ 5s, 15s)."""
    headers = {
        "User-Agent": USER_AGENT,
        "Accept-Language": "vi,en;q=0.8",
    }
    last_err: FetchError | None = None
    total_attempts = len(RETRY_DELAYS) + 1

    for attempt in range(total_attempts):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
                status = getattr(resp, "status", None) or resp.getcode() or 0
                final_url = resp.geturl() or url
                raw = decode_body(resp.read(), resp.headers.get("Content-Encoding"))
                if status != 200:
                    raise FetchError(f"HTTP {status}", status=status, body=raw)
                return status, final_url, raw
        except urllib.error.HTTPError as err:
            body = b""
            try:
                body = decode_body(err.read(), err.headers.get("Content-Encoding") if err.headers else None)
            except Exception:
                pass
            last_err = FetchError(f"HTTP {err.code}: {err.reason}", status=err.code, body=body)
        except (urllib.error.URLError, TimeoutError, OSError, zlib.error) as err:
            last_err = FetchError(str(err))

        if attempt < len(RETRY_DELAYS):
            time.sleep(RETRY_DELAYS[attempt])

    assert last_err is not None
    raise last_err


def extract_js_urls(html: str, base_url: str) -> list[tuple[str, str, str]]:
    """Trả danh sách (key_url_no_query, full_url, query) đã lọc và khử trùng lặp."""
    parser = ScriptSrcParser()
    parser.feed(html)
    parser.close()

    seen: set[str] = set()
    results: list[tuple[str, str, str]] = []
    for src in parser.srcs:
        full_url = urllib.parse.urljoin(base_url, src)
        parts = urllib.parse.urlsplit(full_url)
        scheme = parts.scheme.lower()
        host = (parts.hostname or "").lower()
        if scheme not in ("http", "https"):
            continue
        if host not in ALLOWED_HOSTS:
            continue
        if not parts.path.endswith(".js") or parts.path.startswith("/cdn-cgi/"):
            continue
        key = urllib.parse.urlunsplit((scheme, parts.netloc.lower(), parts.path, "", ""))
        if key in seen:
            continue
        seen.add(key)
        results.append((key, full_url, parts.query))
    return results


def compute_signature(html: str) -> dict[str, bool]:
    """Kiểm tra các dấu hiệu cấu trúc trang chương."""
    return {name: bool(pattern.search(html)) for name, pattern in SIGNATURE_PATTERNS.items()}


def url_filename(url: str) -> str:
    """Lấy tên file cuối đường dẫn URL."""
    path = urllib.parse.urlsplit(url).path
    name = Path(path).name
    return name or url


def format_size(size: int | None) -> str:
    if size is None:
        return "—"
    return f"{size:,} byte"


def short_sha(sha: str | None) -> str:
    if not sha:
        return "—"
    return f"`{sha[:12]}`"


def build_title(file_changes: list[dict]) -> str:
    """Tạo tiêu đề issue theo quy ước trong spec."""
    if not file_changes:
        return "webnovel.vn đổi cấu trúc trang chương"
    names = [url_filename(item["url"]) for item in file_changes]
    if len(names) <= 5:
        return "webnovel.vn đổi code: " + ", ".join(names)
    rest = len(names) - 5
    return "webnovel.vn đổi code: " + ", ".join(names[:5]) + f" và {rest} file khác"


def compare_states(old_state: dict, new_state: dict) -> tuple[list[dict], list[dict]]:
    """So sánh state cũ và mới, trả về (file_changes, sig_changes)."""
    old_files = old_state.get("files") or {}
    new_files = new_state["files"]
    file_changes: list[dict] = []

    for url in sorted(set(old_files) | set(new_files)):
        old_info = old_files.get(url)
        new_info = new_files.get(url)
        if old_info is None and new_info is not None:
            file_changes.append(
                {
                    "url": url,
                    "kind": "mới",
                    "old_sha": None,
                    "new_sha": new_info["sha256"],
                    "old_size": None,
                    "new_size": new_info["size"],
                }
            )
        elif old_info is not None and new_info is None:
            file_changes.append(
                {
                    "url": url,
                    "kind": "bị bỏ",
                    "old_sha": old_info.get("sha256"),
                    "new_sha": None,
                    "old_size": old_info.get("size"),
                    "new_size": None,
                }
            )
        elif old_info is not None and new_info is not None:
            # Chỉ đổi query mà sha256 giữ nguyên thì không tính là thay đổi.
            if old_info.get("sha256") != new_info["sha256"]:
                file_changes.append(
                    {
                        "url": url,
                        "kind": "đổi",
                        "old_sha": old_info.get("sha256"),
                        "new_sha": new_info["sha256"],
                        "old_size": old_info.get("size"),
                        "new_size": new_info["size"],
                    }
                )

    old_sig = old_state.get("signature") or {}
    new_sig = new_state["signature"]
    sig_changes: list[dict] = []
    for key in sorted(set(old_sig) | set(new_sig)):
        has_old = key in old_sig
        has_new = key in new_sig
        if not has_old or not has_new or old_sig[key] != new_sig[key]:
            sig_changes.append(
                {
                    "key": key,
                    "old": old_sig.get(key) if has_old else None,
                    "new": new_sig.get(key) if has_new else None,
                }
            )

    return file_changes, sig_changes


def format_bool(val: bool | None) -> str:
    if val is None:
        return "không có"
    return "true" if val else "false"


def build_report(url: str, file_changes: list[dict], sig_changes: list[dict]) -> str:
    """Tạo báo cáo Markdown tiếng Việt."""
    lines = [
        f"URL đã kiểm: {url}",
        "",
    ]

    if file_changes:
        lines.extend(
            [
                "### File JS thay đổi",
                "",
                "| File | Trạng thái | SHA-256 cũ | SHA-256 mới | Kích thước cũ → mới |",
                "|---|---|---|---|---|",
            ]
        )
        for item in file_changes:
            name = url_filename(item["url"])
            size_text = f"{format_size(item['old_size'])} → {format_size(item['new_size'])}"
            lines.append(
                f"| `{name}` | {item['kind']} | {short_sha(item['old_sha'])} | "
                f"{short_sha(item['new_sha'])} | {size_text} |"
            )
        lines.append("")
    else:
        lines.extend(["### File JS thay đổi", "", "Không có file JS nào đổi.", ""])

    lines.append("### Dấu hiệu cấu trúc trang thay đổi")
    lines.append("")
    if sig_changes:
        for item in sig_changes:
            lines.append(
                f"- `{item['key']}`: `{format_bool(item['old'])}` → `{format_bool(item['new'])}`"
            )
    else:
        lines.append("Không có dấu hiệu cấu trúc nào đổi.")
    lines.append("")

    lines.append(
        "Việc cần làm: nhờ Claude so file cũ và mới (nhất là `tts.js`) rồi sửa script trong `src/` "
        "nếu cần. Script có thể vẫn chạy được; thử nghe một chương để chắc."
    )
    return "\n".join(lines) + "\n"


def write_state(path: Path, state: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(state, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    path.write_bytes(text.encode("utf-8"))  # LF cả trên Windows


def write_github_output(changed: bool, title: str) -> None:
    out_file = os.environ.get("GITHUB_OUTPUT", "").strip()
    if not out_file:
        print("cảnh báo: đã bật --github-output nhưng chưa đặt GITHUB_OUTPUT", file=sys.stderr)
        return
    clean_title = title.replace("\r", " ").replace("\n", " ")
    with open(out_file, "a", encoding="utf-8") as f:
        f.write(f"changed={'true' if changed else 'false'}\n")
        f.write(f"title={clean_title}\n")


def resolve_state_path(raw: str) -> Path:
    p = Path(raw)
    return p if p.is_absolute() else ROOT / p


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Theo dõi HTML và JS của webnovel.vn")
    parser.add_argument("--url", default=DEFAULT_URL, help="URL trang chương cần kiểm tra")
    parser.add_argument(
        "--state",
        default=DEFAULT_STATE,
        help="Đường dẫn state.json (tính từ gốc repo nếu là đường dẫn tương đối)",
    )
    parser.add_argument("--report", help="File Markdown xuất báo cáo khi có thay đổi")
    parser.add_argument(
        "--github-output",
        action="store_true",
        help="Ghi changed và title vào file GITHUB_OUTPUT",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    try:
        sys.stderr.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

    args = parse_args(sys.argv[1:] if argv is None else argv)
    state_path = resolve_state_path(args.state)

    try:
        _, final_url, page_bytes = fetch_bytes(args.url)
    except FetchError as err:
        if err.body:
            preview = err.body.decode("utf-8", errors="replace")[:300]
            print(f"không lấy được trang chương (có thể bị Cloudflare chặn): {err}", file=sys.stderr)
            print(preview, file=sys.stderr)
        else:
            print(f"lỗi tải trang chương ({args.url}): {err}", file=sys.stderr)
        return 2

    html = page_bytes.decode("utf-8", errors="replace")
    if not CHAPTER_ID_RE.search(html):
        print("không lấy được trang chương (có thể bị Cloudflare chặn)", file=sys.stderr)
        print(html[:300], file=sys.stderr)
        return 2

    js_entries = extract_js_urls(html, final_url)
    files_state: dict[str, dict] = {}
    for key_url, full_url, query in js_entries:
        try:
            _, _, js_bytes = fetch_bytes(full_url)
        except FetchError as err:
            print(f"lỗi tải file JS ({full_url}): {err}", file=sys.stderr)
            return 2
        files_state[key_url] = {
            "sha256": hashlib.sha256(js_bytes).hexdigest(),
            "size": len(js_bytes),
            "query": query,
        }

    new_state = {
        "schema": SCHEMA_VERSION,
        "url": args.url,
        "signature": compute_signature(html),
        "files": files_state,
    }

    old_raw = ""
    if state_path.exists():
        old_raw = state_path.read_text(encoding="utf-8").strip()

    if not old_raw:
        write_state(state_path, new_state)
        if args.github_output:
            write_github_output(False, "")
        print(f"lần đầu: đã ghi {state_path} ({len(files_state)} file JS)")
        return 0

    try:
        old_state = json.loads(old_raw)
    except json.JSONDecodeError as err:
        print(f"lỗi đọc state cũ ({state_path}): {err}", file=sys.stderr)
        return 2

    file_changes, sig_changes = compare_states(old_state, new_state)
    if not file_changes and not sig_changes:
        if args.github_output:
            write_github_output(False, "")
        print("không đổi")
        return 0

    write_state(state_path, new_state)
    title = build_title(file_changes)
    report = build_report(args.url, file_changes, sig_changes)

    if args.report:
        report_path = Path(args.report)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(report, encoding="utf-8")

    if args.github_output:
        write_github_output(True, title)

    print(title)
    if file_changes:
        summary_files = ", ".join(f"{url_filename(c['url'])} ({c['kind']})" for c in file_changes)
        print(f"file đổi: {summary_files}")
    if sig_changes:
        summary_sigs = ", ".join(c["key"] for c in sig_changes)
        print(f"dấu hiệu đổi: {summary_sigs}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

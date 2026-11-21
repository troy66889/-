#!/usr/bin/env python3
"""
每日抓取財經新聞 RSS，整理成 docs/news.json。

- 只保存標題、連結、來源與發布時間，不保存內文。
- 只使用 Python 標準函式庫，不需要安裝任何套件。
- 單一來源失敗不會中斷整個流程，狀態會寫進 news.json 供網頁顯示。
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "sources.json"
OUTPUT_PATH = ROOT / "docs" / "news.json"

TW = timezone(timedelta(hours=8))  # 台灣時間
USER_AGENT = "Mozilla/5.0 (compatible; FinanceNewsDigest/1.0; personal RSS reader)"
TIMEOUT = 20
RETRIES = 3
TRACKING_PARAMS = {"from", "fbclid", "gclid", "ocid", "ref"}


def log(message: str) -> None:
    print(message, flush=True)


def warn(message: str) -> None:
    # 在 GitHub Actions 會顯示為警告標註；在本機就是一般文字
    print(f"::warning::{message}", flush=True)


# ---------- 網路與解析 ----------

def fetch(url: str) -> bytes:
    last_error: Exception | None = None
    for attempt in range(1, RETRIES + 1):
        try:
            request = urllib.request.Request(
                url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
                },
            )
            with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
                return response.read()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            if attempt < RETRIES:
                time.sleep(2 * attempt)
    raise RuntimeError(f"連線失敗：{last_error}")


def local(tag: object) -> str:
    """去掉 XML 命名空間，例如 {http://...}link -> link"""
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def text_of(element: ET.Element, *names: str) -> str:
    for child in element:
        if local(child.tag) in names:
            value = "".join(child.itertext()).strip()
            if value:
                return value
    return ""


def link_of(element: ET.Element) -> str:
    # feedburner 會把原始連結放在 origLink，優先使用
    original = text_of(element, "origLink")
    if original:
        return original
    fallback = ""
    for child in element:
        if local(child.tag) != "link":
            continue
        href = child.get("href")
        if href:  # Atom 格式
            if child.get("rel") in (None, "alternate"):
                return href.strip()
            fallback = fallback or href.strip()
        elif (child.text or "").strip():  # RSS 格式
            return child.text.strip()
    if fallback:
        return fallback
    guid = text_of(element, "guid")
    return guid if guid.startswith(("http://", "https://")) else ""


def clean(value: str) -> str:
    value = html.unescape(value)
    value = re.sub(r"<[^>]+>", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def parse_date(value: str) -> datetime | None:
    if not value:
        return None
    value = value.strip()
    parsed = None
    try:
        parsed = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        pass
    if parsed is None:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=TW)  # 沒有時區資訊時，視為台灣時間
    return parsed.astimezone(TW)


def parse_feed(data: bytes) -> list[dict]:
    root = ET.fromstring(data.lstrip())
    elements = [el for el in root.iter() if local(el.tag) in ("item", "entry")]
    if not elements:
        raise ValueError("找不到任何文章，可能不是有效的 RSS 或 Atom 格式")
    entries = []
    for el in elements:
        title = clean(text_of(el, "title"))
        link = link_of(el)
        if not title or not link.startswith(("http://", "https://")):
            continue
        entries.append(
            {
                "title": title,
                "link": link,
                "published": parse_date(text_of(el, "pubDate", "published", "updated", "date")),
                "summary": clean(text_of(el, "description", "summary", "encoded", "content"))[:600],
            }
        )
    return entries


def normalize_link(link: str) -> str:
    parts = urlsplit(link.strip())
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in TRACKING_PARAMS
    ]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), ""))


# ---------- 關鍵字比對 ----------

def make_matcher(keywords: list[str]):
    """英文關鍵字要求前後不是英數字（避免 AI 比對到 Taiwan），中文直接比對子字串。"""
    patterns = []
    for keyword in keywords:
        keyword = keyword.strip()
        if not keyword:
            continue
        escaped = re.escape(keyword)
        if keyword.isascii():
            patterns.append(rf"(?<![A-Za-z0-9]){escaped}(?![A-Za-z0-9])")
        else:
            patterns.append(escaped)
    if not patterns:
        return lambda text: False
    compiled = re.compile("|".join(patterns), re.IGNORECASE)
    return lambda text: bool(compiled.search(text))


# ---------- 主流程 ----------

def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def main() -> int:
    if not CONFIG_PATH.exists():
        print(f"找不到設定檔：{CONFIG_PATH}", file=sys.stderr)
        return 2
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))

    settings = config.get("settings", {})
    keep_days = int(settings.get("keep_days", 14))
    max_items = int(settings.get("max_items_per_source", 60))

    topic_matchers = {name: make_matcher(words) for name, words in config.get("topics", {}).items()}
    topic_words = [w for words in config.get("topics", {}).values() for w in words]
    finance_match = make_matcher(topic_words + config.get("finance_keywords", []))

    previous = load_json(OUTPUT_PATH, {})
    previous_status = previous.get("status", {})
    items = {item["id"]: item for item in previous.get("items", []) if "id" in item}

    now = datetime.now(TW)
    cutoff = now - timedelta(days=keep_days)
    status: dict[str, dict] = {}
    enabled_ids: set[str] = set()

    for source in config["sources"]:
        sid = source["id"]
        if not source.get("enabled") or not source.get("url"):
            status[sid] = {"state": "disabled", "note": source.get("note", "")}
            continue

        enabled_ids.add(sid)
        try:
            entries = parse_feed(fetch(source["url"]))
            entries.sort(key=lambda e: e["published"] or now, reverse=True)

            kept = skipped = 0
            for entry in entries[:max_items]:
                published = entry["published"] or now
                if published > now + timedelta(hours=1):
                    published = now
                if published < cutoff:
                    continue
                if source.get("filter") == "finance" and not finance_match(entry["title"] + " " + entry["summary"]):
                    skipped += 1
                    continue

                link = normalize_link(entry["link"])
                item_id = hashlib.sha1(link.encode("utf-8")).hexdigest()[:12]
                items[item_id] = {
                    "id": item_id,
                    "title": entry["title"],
                    "link": link,
                    "source": sid,
                    "market": source.get("market", "tw"),
                    "published": published.isoformat(timespec="seconds"),
                    "tags": [name for name, match in topic_matchers.items() if match(entry["title"])][:3],
                }
                kept += 1

            stamp = now.isoformat(timespec="seconds")
            status[sid] = {"state": "ok", "count": kept, "skipped": skipped, "fetched_at": stamp, "last_success": stamp}
            log(f"[成功] {source['name']}：保留 {kept} 則，略過非財經 {skipped} 則")
        except Exception as exc:  # noqa: BLE001
            message = str(exc)[:200]
            status[sid] = {
                "state": "error",
                "error": message,
                "fetched_at": now.isoformat(timespec="seconds"),
                "last_success": previous_status.get(sid, {}).get("last_success"),
            }
            warn(f"{source['name']} 抓取失敗：{message}")

    # 只保留目前啟用來源的文章，並清掉過期資料
    final_items = [
        item
        for item in items.values()
        if item.get("source") in enabled_ids and (parse_date(item.get("published", "")) or now) >= cutoff
    ]
    final_items.sort(key=lambda item: item["published"], reverse=True)

    output = {
        "generated_at": now.isoformat(timespec="seconds"),
        "keep_days": keep_days,
        "sources": [
            {
                "id": s["id"],
                "name": s["name"],
                "market": s.get("market", "tw"),
                "color": s.get("color", "#888888"),
                "enabled": bool(s.get("enabled") and s.get("url")),
                "note": s.get("note", ""),
            }
            for s in config["sources"]
        ],
        "status": status,
        "items": final_items,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    ok = sum(1 for s in status.values() if s["state"] == "ok")
    failed = sum(1 for s in status.values() if s["state"] == "error")
    log(f"完成：共 {len(final_items)} 則新聞；來源成功 {ok}、失敗 {failed}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

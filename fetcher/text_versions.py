"""Keep plain text of bill versions and publish the two latest for the "What changed" view.

Only bills with two or more official text versions are downloaded. Extracted text is cached by PDF URL
in site/data/bill-text-cache.json.gz, which the hourly workflow restores from gh-pages.
A failed PDF is skipped and retried on the next run. The hourly update continues if this step fails.
"""
import gzip
import json
import os
import re

from .http import get, pmap

CACHE_NAME = "bill-text-cache.json.gz"
OUT_NAME = "text-versions.json"
MAX_CHARS = 180000


def pdf_text(data):
    import pymupdf
    doc = pymupdf.open(stream=data, filetype="pdf")
    return "\n".join(page.get_text() for page in doc)


def clean(text):
    text = text or ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"\[?Deleted text start:\s*(.*?)\s*:\s*end deleted text\]?", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"Added text start:\s*(.*?)\s*:\s*end added text", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"A\s*d\s*d\s*e\s*d\s*t\s*e\s*x\s*t\s*start:.*?end added text", " ", text, flags=re.I | re.S)
    text = re.sub(r"\[Deleted Text,\s*(.*?),\s*deleted end,?\s*\]", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"Added Text,\s*(.*?),\s*added end,?", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"Added Label:\s*", "", text, flags=re.I)
    lines = []
    for line in text.split("\n"):
        s = re.sub(r"[ \t]+", " ", line).strip()
        if not s or re.fullmatch(r"\d{1,3}", s):
            continue
        if s.startswith("EXPLANATION") or s.startswith("Matter enclosed in bold-faced brackets"):
            continue
        if s.startswith("intended to be omitted from the law"):
            continue
        if lines and lines[-1] == s:
            continue
        lines.append(s)
    out = "\n".join(lines).strip()
    if len(out) > MAX_CHARS:
        out = out[:MAX_CHARS] + "\n[Text shortened for this site.]"
    return out


def version_list(bill):
    txs = [t for t in (bill.get("texts") or []) if t.get("url")]
    def key(t):
        try:
            return int(t.get("sort") or 0)
        except ValueError:
            return 0
    # House sort numbers increase with later versions. Senate list order is the published order.
    return sorted(txs, key=key)


def load_cache(path):
    try:
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_cache(path, cache):
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as fh:
        json.dump(cache, fh, separators=(",", ":"))
    os.replace(tmp, path)


def build(bills, data_dir, log, workers=4):
    cache_path = os.path.join(data_dir, CACHE_NAME)
    cache = load_cache(cache_path)
    wanted = []
    multi = []
    for b in bills:
        vers = version_list(b)
        if len(vers) < 2:
            continue
        multi.append((b, vers))
        for v in vers:
            if v["url"] not in cache or not cache[v["url"]]:
                wanted.append(v["url"])
    wanted = sorted(set(wanted))

    def fetch_one(url):
        try:
            raw = get(url, binary=True)
            if not raw or raw[:4] != b"%PDF":
                return url, None, "not a PDF"
            text = clean(pdf_text(raw))
            if len(text) < 40:
                return url, None, "no text extracted"
            return url, text, ""
        except Exception as e:
            return url, None, str(e)

    failed = 0
    if wanted:
        for url, text, err in pmap(fetch_one, wanted, workers):
            if text:
                cache[url] = text
            else:
                failed += 1

    out = {}
    kept_urls = set()
    incomplete = 0
    for b, vers in multi:
        rows = []
        for v in vers:
            text = cache.get(v["url"]) or ""
            if text:
                kept_urls.add(v["url"])
            rows.append({"name": v.get("name") or "Version", "url": v["url"], "text": text})
        if sum(1 for r in rows if r["text"]) < 2:
            incomplete += 1
            continue
        out[b["id"]] = rows

    cache = {u: t for u, t in cache.items() if u in kept_urls}
    save_cache(cache_path, cache)
    with open(os.path.join(data_dir, OUT_NAME), "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
    size = os.path.getsize(os.path.join(data_dir, OUT_NAME))
    log("bill_text_versions", failed == 0, f"{len(out)} bills with 2+ readable versions, {len(wanted)} new downloads, {failed} failed, {incomplete} incomplete, {size} bytes")
    return out

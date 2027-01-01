"""Per-bill changes from the previous hourly data, for future email alerts.

Writes site/data/changes.json. Nothing is emailed from this file.
"""
import json
import os


def _hearing_key(h):
    return (h.get("chamber") or "", h.get("committee") or "", h.get("date") or "", h.get("time") or "", h.get("room") or "", h.get("status") or "")


def _texts(b):
    return [(t.get("name") or "", t.get("url") or "") for t in (b.get("texts") or [])]


def diff_bill(old, new):
    kinds = []
    details = []
    if old is None:
        return None
    if (old.get("last_action") or {}) != (new.get("last_action") or {}):
        kinds.append("action")
        la = new.get("last_action") or {}
        details.append("New action: " + (la.get("text") or "updated") + ((" (" + la["date"] + ")") if la.get("date") else ""))
    old_h = [_hearing_key(h) for h in (old.get("hearings") or [])]
    new_h = [_hearing_key(h) for h in (new.get("hearings") or [])]
    if old_h != new_h:
        kinds.append("hearing")
        if new_h and not old_h:
            details.append("Hearing scheduled")
        elif not new_h and old_h:
            details.append("Hearing no longer listed")
        else:
            details.append("Hearing updated")
    if _texts(old) != _texts(new) or (old.get("text_version") or "") != (new.get("text_version") or ""):
        kinds.append("text")
        details.append("New text version: " + (new.get("text_version") or "updated"))
    if (old.get("status") or "") != (new.get("status") or "") and "action" not in kinds:
        kinds.append("status")
        details.append("Status changed to " + (new.get("status") or "updated"))
    if not kinds:
        return None
    return {
        "id": new["id"],
        "label": new.get("label") or new["id"],
        "title": new.get("title") or "",
        "url": new.get("url") or "",
        "kinds": kinds,
        "details": details,
        "status": new.get("status") or "",
        "last_action": new.get("last_action") or {},
    }


def build(prev, bills, generated, path, log):
    prev_bills = {b["id"]: b for b in (prev or {}).get("bills", [])}
    changes = []
    if prev_bills:
        for b in bills:
            old = prev_bills.get(b["id"])
            if old is None:
                changes.append({
                    "id": b["id"],
                    "label": b.get("label") or b["id"],
                    "title": b.get("title") or "",
                    "url": b.get("url") or "",
                    "kinds": ["new_bill"],
                    "details": ["New bill"],
                    "status": b.get("status") or "",
                    "last_action": b.get("last_action") or {},
                })
                continue
            item = diff_bill(old, b)
            if item:
                changes.append(item)
    payload = {
        "generated": generated,
        "previous_generated": (prev or {}).get("generated") or "",
        "baseline": bool(prev_bills),
        "changes": changes,
    }
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"), ensure_ascii=False)
    log("changes", True, f"{len(changes)} bills changed since the previous update" if prev_bills else "no previous data; change feed is empty")
    return payload

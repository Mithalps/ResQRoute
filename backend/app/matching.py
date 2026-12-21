"""Hospital ranking. Mirrors `rankHospitals` / `nextCandidate` in lib/dispatch/matching.ts."""

import math

WEIGHTS = {"capability": 40, "travel": 30, "capacity": 20, "status": 10}


def js_round(value: float) -> int:
    """JavaScript Math.round semantics (half rounds up), so scores match the frontend."""
    return math.floor(value + 0.5)


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return min(high, max(low, value))


def travel_minutes(ax: float, ay: float, bx: float, by: float) -> int:
    return max(2, js_round(2 + math.hypot(ax - bx, ay - by) * 0.32))


def rank_hospitals(pos_x: float, pos_y: float, required: list[str], hospitals: list[dict]) -> list[dict]:
    scored = []
    for hospital in hospitals:
        caps = hospital["capabilities"]
        matched = [c for c in required if c in caps]
        missing = [c for c in required if c not in caps]
        coverage = 1 if not required else len(matched) / len(required)
        minutes = travel_minutes(pos_x, pos_y, hospital["pos_x"], hospital["pos_y"])
        needs_icu = "icu" in required
        ed_ratio = 0 if hospital["ed_total"] == 0 else hospital["ed_available"] / hospital["ed_total"]
        capacity_factor = clamp(ed_ratio * 2.5) * 0.6 + (0.4 if hospital["icu_available"] > 0 else 0)

        breakdown = {
            "capability": js_round(coverage * WEIGHTS["capability"]),
            "travel": js_round(clamp(1 - (minutes - 3) / 30) * WEIGHTS["travel"]),
            "capacity": js_round(capacity_factor * WEIGHTS["capacity"]),
            "status": 10 if hospital["status"] == "open" else 5 if hospital["status"] == "limited" else 0,
        }

        reason = None
        if hospital["status"] == "diversion":
            reason = "On diversion"
        elif missing:
            reason = f"Missing {len(missing)} required capabilit{'y' if len(missing) == 1 else 'ies'}"
        elif hospital["ed_available"] == 0:
            reason = "No ED capacity"
        elif needs_icu and hospital["icu_available"] == 0:
            reason = "No ICU bed"

        scored.append({
            "hospital": hospital,
            "eligible": reason is None,
            "ineligible_reason": reason,
            "travel_minutes": minutes,
            "total": sum(breakdown.values()),
            "rank": None,
        })

    scored.sort(key=lambda e: (not e["eligible"], -e["total"], e["travel_minutes"]))
    rank = 0
    for entry in scored:
        if entry["eligible"]:
            rank += 1
            entry["rank"] = rank
    return scored


def next_candidate(pos_x: float, pos_y: float, required: list[str], hospitals: list[dict], offered: set[str]) -> dict | None:
    for entry in rank_hospitals(pos_x, pos_y, required, hospitals):
        if entry["eligible"] and entry["hospital"]["id"] not in offered:
            return entry
    return None

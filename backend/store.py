from datetime import datetime, timezone
from typing import Any

REVIEWS_DB: dict[str, dict[str, Any]] = {}
DECISIONS_LOG: list[dict[str, Any]] = []

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

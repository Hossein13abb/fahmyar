"""خدمتِ نرخِ زندهٔ دلار به تومان (از سایتِ TGJU).

نرخِ دلارِ ریالی از ``https://www.tgju.org/profile/price_dollar_rl`` خوانده
می‌شود و به تومان (تقسیم بر ۱۰) تبدیل می‌گردد. برای جلوگیری از درخواست‌های
مکرر، نرخ به‌مدت ۳۰ دقیقه در حافظه کش می‌شود. در صورتِ قطع دسترسی یا محدودیت
نرخ، آخرین نرخِ کش‌شده و در غیاب آن مقدارِ پیش‌فرض (۹۵٬۰۰۰ تومان) برگردانده
می‌شود.
"""
from __future__ import annotations

import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Optional

TGJU_URL = "https://www.tgju.org/profile/price_dollar_rl"
CACHE_TTL_SECONDS = 30 * 60  # ۳۰ دقیقه
DEFAULT_USD_TOMAN = 95_000
REQUEST_TIMEOUT = 3.0  # ثانیه

# چند الگوی پشتیبان برای استخراجِ قیمتِ ریالی از DOM.
_PRICE_PATTERNS = (
    re.compile(r'data-price="(\d+(?:\.\d+)?)"', re.IGNORECASE),
    re.compile(r'class="[^"]*price[^"]*"[^>]*>\s*([\d.,]+)\s*<', re.IGNORECASE),
    re.compile(r'<span[^>]*class="[^"]*value[^"]*"[^>]*>\s*([\d.,]+)\s*<', re.IGNORECASE),
    re.compile(r'(\d{6,8}(?:\.\d+)?)'),
)

_cache: dict[str, Optional[object]] = {"toman": None, "updated_at": None}


def _parse_rial(html: str) -> Optional[int]:
    """سعی می‌کند قیمتِ ریالی دلار را از HTML استخراج کند."""
    for pattern in _PRICE_PATTERNS:
        for match in pattern.findall(html):
            raw = str(match).replace(",", "").strip()
            try:
                value = float(raw)
            except ValueError:
                continue
            # قیمتِ ریالیِ دلار معمولاً بین ۵۰۰٬۰۰۰ تا ۲۰٬۰۰۰٬۰۰۰ ریال است.
            if 500_000 <= value <= 20_000_000:
                return int(round(value))
    return None


def _fetch_rial() -> Optional[int]:
    """درخواست به TGJU و استخراجِ قیمتِ ریالی؛ در خطا None برمی‌گرداند."""
    request = urllib.request.Request(
        TGJU_URL,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as resp:
            if resp.status != 200:
                return None
            charset = resp.headers.get_content_charset() or "utf-8"
            html = resp.read().decode(charset, errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError):
        return None
    return _parse_rial(html)


def get_live_usd_rate_toman() -> int:
    """نرخِ زندهٔ دلار به تومان را برمی‌گرداند (با کش و fallback)."""
    now = time.time()
    cached_toman = _cache["toman"]
    updated_at = _cache["updated_at"]

    if cached_toman is not None and updated_at is not None:
        if now - float(updated_at) < CACHE_TTL_SECONDS:
            return int(cached_toman)

    rial = _fetch_rial()
    if rial is not None:
        toman = int(round(rial / 10))
        _cache["toman"] = toman
        _cache["updated_at"] = now
        return toman

    # fallback: آخرین نرخِ کش‌شده یا مقدارِ پیش‌فرض.
    if cached_toman is not None:
        return int(cached_toman)
    return DEFAULT_USD_TOMAN


def get_rate_updated_at() -> str:
    """زمانِ به‌روزرسانیِ نرخ (ISO) یا رشتهٔ خالی."""
    updated_at = _cache["updated_at"]
    if updated_at is None:
        return ""
    return datetime.fromtimestamp(float(updated_at), tz=timezone.utc).isoformat()

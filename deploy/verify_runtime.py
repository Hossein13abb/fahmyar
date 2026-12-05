# -*- coding: utf-8 -*-
"""نصب‌پذیری تصویر را در زمان build تأیید می‌کند.

اجرای این اسکریپت در Dockerfile دو چیز را ثابت می‌کند:

1. باندل فرانت‌اند ساخته شده و اپ در آن هست.
2. فونت Vazirmatn همراه باندل است، پس رندر فارسی به فونت سیستم وابسته نیست.

برگهٔ امتحانی با چاپِ استانداردِ مرورگر (window.print) ساخته می‌شود؛ هیچ
موتور PDF سمت سرور (Playwright/Chromium) لازم نیست.
"""
from __future__ import annotations

import sys
from pathlib import Path


def fail(message: str) -> None:
    print(f"  ✗ {message}", file=sys.stderr)
    raise SystemExit(1)


def main() -> None:
    print("── verify_runtime ─────────────────────────────────────────────")

    # ۱. باندل فرانت‌اند
    dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
    index_entry = dist / "index.html"
    if not index_entry.is_file():
        fail(f"ورودی اپ پیدا نشد: {index_entry} — مرحلهٔ frontend-build اجرا نشده؟")
    assets = list((dist / "assets").glob("*.js"))
    if not assets:
        fail(f"هیچ فایل جاوااسکریپتی در {dist / 'assets'} نیست")
    print(f"  ✓ باندل فرانت‌اند: {len(assets)} فایل js، index.html موجود")

    fonts = list(dist.rglob("Vazirmatn-*.ttf"))
    if not fonts:
        fail("فونت Vazirmatn در باندل نیست — رندر فارسی بی‌سرویس می‌ماند")
    print(f"  ✓ فونت‌ها: {', '.join(sorted(f.name for f in fonts))}")

    # ۲. فونت فارسی در همان مسیرهایی که CSS انتظار دارد
    css_font = dist / "print-fonts"
    if not css_font.is_dir() or not list(css_font.glob("*.ttf")):
        fail("پوشهٔ print-fonts در باندل نیست")

    print("── همهٔ بررسی‌ها موفق ─────────────────────────────────────────")


if __name__ == "__main__":
    main()

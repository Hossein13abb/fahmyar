# ─────────────────────────────────────────────────────────────────────────────
# فهم‌یار — Fahmyar
#
# دو مرحله:
#   frontend-build : باندل Vite را می‌سازد (اپ React)
#   runtime        : Python + باندل فرانت‌اند
#
# برگهٔ امتحانی با چاپِ استانداردِ مرورگر (window.print) ساخته می‌شود؛ سمت سرور
# هیچ موتور PDF (Playwright/Chromium) لازم نیست.
# ─────────────────────────────────────────────────────────────────────────────

# ═══ مرحلهٔ ۱ — ساخت باندل فرانت‌اند ═══════════════════════════════════════════
FROM node:20-bookworm-slim AS frontend-build

WORKDIR /build

# ابتدا فقط فایل‌های وابستگی: تا وقتی package.json تغییر نکند، لایهٔ npm ci از
# کش می‌آید و build سریع می‌ماند.
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci --no-audit --no-fund

# سپس بقیهٔ کد فرانت‌اند
COPY frontend/ ./
RUN npm run build

# خروجی: /build/dist


# ═══ مرحلهٔ ۲ — تصویر نهایی ═══════════════════════════════════════════════════
FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    APP_HOME=/app

# فقط ابزار تشخیصی برای HEALTHCHECK و عیب‌یابی
RUN apt-get update && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# وابستگی‌های پایتون
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# کد بک‌اند
COPY . /app

# باندل فرانت‌اند از مرحلهٔ ۱
COPY --from=frontend-build /build/dist /app/frontend/dist

# ریشهٔ فرانت‌اند نباید کد منبع یا node_modules با خود ببرد؛ فقط خروجی build
# لازم است. (اگر .dockerignore چیزی جا گذاشت، این خط آن را پاک می‌کند.)
RUN rm -rf /app/frontend/node_modules /app/frontend/src /app/frontend/public

# کاربر غیر‌ریشه
RUN useradd --create-home --uid 10001 --shell /bin/bash fahmyar \
 && mkdir -p /app/.cache \
 && chown -R fahmyar:fahmyar /app/.cache /app

ENV HOME=/home/fahmyar \
    XDG_CACHE_HOME=/app/.cache

USER fahmyar

# تأیید سلامت: باندل فرانت‌اند و فونت‌ها سرجایشان هستند.
RUN python /app/deploy/verify_runtime.py

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

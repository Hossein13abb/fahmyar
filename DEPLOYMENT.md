# استقرار — فهم‌یار

## اجرای مستقیم روی سیستم خودتان (بدون Docker)

برگهٔ امتحانی با **چاپِ استانداردِ مرورگر** (`window.print`) ساخته می‌شود؛ سمت
سرور هیچ موتور PDF (Playwright/Chromium) لازم نیست. فقط دو پیش‌نیاز دارد:

```bash
# ۱) باندل فرانت‌اند
cd frontend
npm install
npm run build

# ۲) اجرای سرور
uvicorn main:app --host 0.0.0.0 --port 8000
```

> **ویندوز:** اگر `npm` شناخته نشد، Node.js را از
> <https://nodejs.org> نصب کنید و پنجرهٔ ترمینال را دوباره باز کنید.

---

## ساخت و اجرا با Docker

```bash
docker build -t fahmyar:latest .
docker run -d -p 8000:8000 --name fahmyar fahmyar:latest
```

سپس: `http://localhost:8000/docs`

### متغیرهای محیطی

از `docker run -e` یا `--env-file .env` بدهید. متغیرهای مؤثر:

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `AI_PROVIDER` | از `.env` | `mock` برای اجرای آفلاین، `gemini_free` برای تولید واقعی |
| `GEMINI_API_KEY` | — | فقط با `gemini_free` لازم است |
| `JWT_SECRET` | `fahmyar-dev-secret-change-me` | **در استقرار تغییر دهید** |

`.env` عمداً در `.dockerignore` است و هرگز داخل تصویر نمی‌رود.

---

## چرا Dockerfile دو مرحله دارد

```
frontend-build   node:20   →  /build/dist   (باندل Vite)
runtime          python    →  کد + باندل، بدون npm و node_modules
```

باندل فرانت‌اند بخشی از زمان اجراست: کاربر برگهٔ امتحانی را در همان اپ
React می‌بیند و با دیالوگ چاپِ مرورگر (Save as PDF) فایل نهایی را می‌گیرد.
لهذا در تصویر نهایی وجود دارد و در زمان build ساخته می‌شود.

### گام تأیید سلامت در build

`deploy/verify_runtime.py` در انتهای build اجرا می‌شود و دو چیز را می‌سنجد:

1. باندل فرانت‌اند موجود است
2. فونت Vazirmatn همراه باندل است

اگر تصویر معیوب باشد، build همان‌جا شکست می‌خورد — نه اولین درخواست کاربر.

---

## عیب‌یابی

| نشانه | علت | درمان |
|---|---|---|
| صفحهٔ چاپ فونت سیستم دارد | Vazirmatn در باندل نیست | `frontend/public/print-fonts/*.ttf` را بررسی کنید |
| فرمول‌های ریاضی رندر نمی‌شوند | KaTeX بارگذاری نشده | اتصال شبکه/CDN را بررسی کنید |
| دکمهٔ چاپ کاری نمی‌کند | پنجرهٔ چاپ مسدود شده | popup blocker را برای دامنهٔ سایت غیرفعال کنید |

---

## آزمون‌ها

```bash
# آزمون‌های واحد پایتون
docker run --rm fahmyar:latest python -m pytest tests/ -q

# تأیید سلامت باندل در همان تصویر
docker run --rm fahmyar:latest python /app/deploy/verify_runtime.py
```

---

## نکته‌های چاپ

- قطع کاغذ: **A4 عمودی** با حاشیهٔ `12mm` (`@page` در `print.css`).
- کلید و پاسخ‌نامهٔ تشریحی با `break-before: page` در صفحه‌های مجزای انتهایی
  چاپ می‌شوند تا از برگهٔ دانش‌آموز جدا بمانند.
- کیفیت فایل PDF نهایی به موتور چاپ مرورگر وابسته است؛ «Save as PDF» در
  Chrome/Edge نتیجهٔ یکسان با پیش‌نمایش چاپ می‌دهد.

#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# آزمون دودِ تصویر نهایی — روی کانتینر تازه، بدون هیچ نصب دستی.
#
# برگهٔ امتحانی با چاپِ استانداردِ مرورگر (window.print) ساخته می‌شود؛ سمت سرور
# فقط بانک سؤال را ثبت می‌کند. این اسکریپت همان چیزی را می‌سنجد که در تحویل
# ادعا شده: باندل فرانت‌اند بارگذاری می‌شود و اندپوینتِ ثبت سؤال کار می‌کند.
#
#   ./deploy/smoke_container.sh [image] [port]
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

IMAGE="${1:-fahmyar:latest}"
PORT="${2:-8055}"
NAME="fahmyar-smoke-$$"
PASSWORD="smoke-pass-123"
USER_NAME="smoke_teacher"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "── ۱. اجرای تصویر ─────────────────────────────────────────────"
docker run -d --name "$NAME" --network host -e AI_PROVIDER=mock \
  "$IMAGE" uvicorn main:app --host 127.0.0.1 --port "$PORT" >/dev/null

for _ in $(seq 1 40); do
  if curl -fsS -m 2 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" >/dev/null
echo "  ✓ سرویس پاسخ می‌دهد"

echo "── ۲. تأیید سلامت باندل فرانت‌اند داخل کانتینر ────────────────"
docker exec "$NAME" python /app/deploy/verify_runtime.py | sed 's/^/  /'

echo "── ۳. ثبت سؤال از اندپوینت واقعی ──────────────────────────────"
python3 - "$PORT" "$USER_NAME" "$PASSWORD" <<'PY'
import sys
import httpx

port, user, password = sys.argv[1], sys.argv[2], sys.argv[3]
base = f"http://127.0.0.1:{port}"

with httpx.Client(timeout=180) as client:
    r = client.post(f"{base}/api/auth/register",
                    json={"username": user, "password": password, "role": "teacher"})
    if r.status_code not in (200, 201):
        r = client.post(f"{base}/api/auth/login",
                        json={"username": user, "password": password})
    data = r.json()
    token = data.get("access_token") or data.get("token")
    if not token:
        raise SystemExit(f"ورود ناموفق: {r.status_code} {r.text[:200]}")

    q = {
        "text": r"اگر $A=\begin{bmatrix}۱ & ۲ \\ ۳ & ۴\end{bmatrix}$ باشد، "
                r"حاصل $\frac{\sqrt{۱۴}}{۷}$ کدام است؟",
        "options": ["$۱$", "$۲$", "$۳$", "$۴$"],
        "correct_answer": 1,
        "explanation": r"با $\sqrt{۱۴}$ ساده می‌شود.",
        "difficulty": "متوسط",
        "subject": "ریاضی",
        "diagram_svg": None,
    }
    body = {
        "grade": "12",
        "major": "ریاضی",
        "questions": [q],
    }
    r = client.post(f"{base}/api/teacher/save-exam-questions", json=body,
                    headers={"Authorization": f"Bearer {token}"})

if r.status_code != 200:
    raise SystemExit(f"خطا {r.status_code}: {r.text[:400]}")

saved = r.json().get("saved")
print(f"  ✓ HTTP 200 · {saved} سؤال در بانک ثبت شد")
PY

echo "── نتیجه: تصویر سالم است ──────────────────────────────────────"

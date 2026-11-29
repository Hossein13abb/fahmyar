"""فاز ۴۰ — گاردِ رگرسیونِ کارنامهٔ معلم.

باگِ واقعی: `ExamReport` به `EXAM_TYPE_TITLES` ارجاع می‌داد که در فایل
تعریف نشده بود؛ React با `ReferenceError` کلِ صفحه را سفید می‌کرد، پس
«مشاهدهٔ کارنامه» در پنل معلم هرگز رندر نمی‌شد (بک‌اند ۲۰۰ می‌داد).
این تست جلوی حذفِ دوبارهٔ نگاشت را می‌گیرد.
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORT_VIEW = ROOT / "frontend" / "src" / "pages" / "ReportView.jsx"
APP = ROOT / "frontend" / "src" / "App.jsx"
STAFF_DASH = ROOT / "frontend" / "src" / "pages" / "SchoolStaffDashboard.jsx"


def test_report_view_defines_exam_type_titles():
    src = REPORT_VIEW.read_text(encoding="utf-8")
    assert "const EXAM_TYPE_TITLES" in src, "نگاشت exam_type تعریف نشده — کارنامه صفحهٔ سفید می‌شود"
    assert "EXAM_TYPE_TITLES[raw]" in src
    for key in ("philosophy", "mask_mcq", "perturbation", "debugging", "feynman_synthesis"):
        assert f"{key}:" in src, f"برچسب «{key}» در نقشه نیست"


def test_teacher_report_route_uses_teacher_mode():
    src = APP.read_text(encoding="utf-8")
    assert "function StaffReport" in src
    assert 'mode="teacher"' in src
    assert 'path="/staff/report/:studentId/:sessionId"' in src


def test_staff_dashboard_links_to_teacher_report_with_session_id():
    src = STAFF_DASH.read_text(encoding="utf-8")
    assert "/staff/report/${row.student.id}/${row.last_session_id}" in src


def test_teacher_report_endpoint_exists_in_backend():
    src = (ROOT / "api" / "routes_admin.py").read_text(encoding="utf-8")
    assert '"/students/{student_id}/reports/{session_id}"' in src
    assert "build_exam_report" in src, "کارنامهٔ معلم باید همان گزارش ۱۰ سؤالیِ آزمون جامع را بسازد"

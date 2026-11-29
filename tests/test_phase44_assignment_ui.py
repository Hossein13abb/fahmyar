"""فاز ۴۴ — UI یکپارچهٔ تکلیفِ دبیر (دانش‌آموز + معلم).

گاردِ متنی: اگر کسی بنر/مودال/مسیرها را حذف کند، تست قرمز می‌شود.
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "frontend" / "src"
STUDENT = (ROOT / "pages" / "StudentDashboard.jsx").read_text(encoding="utf-8")
EXAM = (ROOT / "pages" / "ExamRoom.jsx").read_text(encoding="utf-8")
STAFF = (ROOT / "pages" / "SchoolStaffDashboard.jsx").read_text(encoding="utf-8")
FA = (ROOT / "utils" / "faNumbers.js").read_text(encoding="utf-8")
BACKEND = (ROOT.parent.parent / "api" / "routes_assignments.py").read_text(encoding="utf-8")


def test_student_banner_and_instant_start():
    assert "فهم‌سنجی‌های ارجاع‌شده توسط دبیر" in STUDENT
    assert "/api/student/assigned-diagnostics" in STUDENT
    assert "/start" in STUDENT and "شروع فوری فهم‌سنجی" in STUDENT
    assert "navigate(`/exam/${data.session_id}`" in STUDENT


def test_history_marks_teacher_assigned_sessions():
    assert "ارجاع دبیر" in STUDENT
    assert "assignedBySession" in STUDENT


def test_exam_room_finalizes_assignment():
    assert "finalizeAssignment" in EXAM
    assert "/complete" in EXAM
    assert "mastery_status" in EXAM


def test_teacher_assignment_tab_and_modals():
    assert "فهم‌سنجی‌های کلاسی و تجویزشده" in STAFF
    assert "تجویز فهم‌سنجی مفهومی جدید" in STAFF
    assert "/api/teacher/diagnostics/generate-and-assign" in STAFF
    assert "تولید هوشمند و ارسال سراسری" in STAFF
    assert "مشاهده نتایج و تحلیل بدفهمی کلاسی" in STAFF
    assert "مشاهده کارنامه تحلیلی" in STAFF
    assert "توزیع سطحِ فهمِ کلاس" in STAFF


def test_subject_options_are_official_and_translated():
    for slug in ("math", "calculus", "geometry", "discrete", "statistics", "physics", "chemistry", "biology"):
        assert f"value: '{slug}'" in FA
    assert "SUBJECT_OPTIONS" in STAFF


def test_backend_start_endpoint_exists_without_generation():
    assert '"/student/assigned-diagnostics/{assignment_id}/start"' in BACKEND
    assert "_question_rows_from_payload" in BACKEND

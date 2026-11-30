"""فاز ۴۵ — گاردِ UI آزمون تستی (معلم + دانش‌آموز)."""
from __future__ import annotations

from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "frontend" / "src"
STAFF = (SRC / "pages" / "SchoolStaffDashboard.jsx").read_text(encoding="utf-8")
STUDENT = (SRC / "pages" / "StudentDashboard.jsx").read_text(encoding="utf-8")
PLAYER = (SRC / "pages" / "ExamPlayer.jsx").read_text(encoding="utf-8")
APP = (SRC / "App.jsx").read_text(encoding="utf-8")


def test_teacher_exam_tab_and_actions():
    assert "آزمون‌های تستی و آنلاین" in STAFF
    assert "ساخت آزمون تستی جدید" in STAFF
    assert "/api/teacher/exams/generate-ai-draft" in STAFF
    assert "/api/teacher/exams`" in STAFF or "/api/teacher/exams'" in STAFF
    assert "تولید هوشمند سوالات بر اساس دام‌های مفهومی" in STAFF
    assert "مشاهده کارنامه و تجویز هوشمند" in STAFF
    assert "تحلیل ریشه‌ای دام‌های تستی و تجویز جبرانی" in STAFF
    assert "/apply-prescription" in STAFF


def test_student_exam_list_and_runner_route():
    assert "آزمون‌های تستی آنلاین" in STUDENT
    assert "ورود به آزمون" in STUDENT
    assert 'path="/quiz/:examId"' in APP
    assert "ExamPlayer" in APP


def test_runner_has_timer_navigation_and_submit():
    assert "duration_minutes" in PLAYER
    assert "ناوبریِ سؤال‌ها" in PLAYER
    assert "/submit" in PLAYER
    assert "ثبت نهایی و ارسال پاسخ‌نامه" in PLAYER
    assert "correct_option_index" not in PLAYER

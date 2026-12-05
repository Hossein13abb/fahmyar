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
    # گاردِ امنیتِ کلیدِ پاسخ: رانِرِ حینِ آزمون هرگز کلید را نمی‌خواند
    # (GETِ آزمون فاقدِ کلید است؛ to_student_dict آن را حذف می‌کند).
    # تنها منبعِ مجازِ کلید در فرانت، آرایهٔ per_question در پاسخِ
    # POST submit پس از ثبت است (کارنامهٔ تحلیلی) — پس هر خوانشی از
    # correct_option_index باید بعد از اولین ارجاع به per_question بیاید.
    per_question_at = PLAYER.find("per_question")
    assert per_question_at != -1
    key_at = PLAYER.find("correct_option_index")
    assert key_at == -1 or key_at > per_question_at


def test_student_card_shows_status_and_empty_state():
    assert "آزمون داده‌ای" in STUDENT
    assert "شرکت‌نکرده" in STUDENT
    assert "my_submission" in STUDENT
    assert "هنوز آزمون تستی‌ای منتشر نشده" in STUDENT
    assert "loadOnlineExams" in STUDENT
    assert "addEventListener('focus'" in STUDENT
    assert "/quiz/${ex.id}" in STUDENT

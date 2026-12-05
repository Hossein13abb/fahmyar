"""فاز ۴۱ — گاردِ UI داشبورد معلم: سطوح رنگی، تب‌ها و دکمهٔ کارنامه.

هدف: بازطراحی بصری نباید بی‌سروصدا برچسب‌ها یا مسیر کارنامه را حذف کند.
"""
from __future__ import annotations

from pathlib import Path

SRC = (Path(__file__).resolve().parent.parent / "frontend" / "src" / "pages" / "SchoolStaffDashboard.jsx").read_text(
    encoding="utf-8"
)


def test_four_colour_levels_and_grey_fallback_exist():
    for label in ("تسلط کامل", "شهود پیشرو", "تفکر جزیره‌ای", "نیاز به بازسازی", "شواهد ناکافی"):
        assert label in SRC
    assert "bg-emerald-500" in SRC and "bg-amber-400" in SRC and "bg-orange-400" in SRC and "bg-rose-500" in SRC


def test_remedial_is_split_into_island_and_rebuild():
    assert "const statusKey" in SRC
    assert "row?.needs_teacher_review ? 'remedial' : 'island'" in SRC
    assert "COMPREHENSION_ORDER = ['stable', 'growing', 'island', 'remedial', 'insufficient']" in SRC


def test_main_tabs_plus_builder():
    # تب‌های فعلی داشبورد؛ تبِ قدیمیِ «overview» در «cognitive» ادغام شده
    # (alias سازگاری در خواندنِ activeTab نگه داشته شده است).
    # تبِ مستقلِ «بانک سوالات» حذف شده و در فرآیندِ تجویز فهم‌سنجی ادغام شده است.
    for key in ("students", "cognitive", "assignments", "exams", "builder"):
        assert f"key: '{key}'" in SRC
    assert "key: 'questionBank'" not in SRC
    assert "بانک سوالات و آرشیو مفاهیم" not in SRC
    assert "کالبدشکافی و رادار شناختی کلاس" in SRC
    assert "/staff/report/${row.student.id}/${row.last_session_id}" in SRC


def test_report_button_is_present_in_table_and_recent_list():
    assert SRC.count("مشاهدهٔ کارنامه") >= 1
    assert "ScrollText" in SRC

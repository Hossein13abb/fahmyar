"""فاز ۴۸ — داشبوردِ مدیرِ کلِ پلتفرم (super_admin).

پوشش:
  * دسترسیِ ``super_admin`` به هر سه endpoint و صحتِ متریک‌های تجمیعی.
  * ۴۰۳ برای نقش‌های teacher / student / school_admin.
  * تجمیعِ هزینه و فراخوانی‌های هوش مصنوعی، کلاس‌ها، دانش‌آموزان و دبیران
    به‌ازای هر مدرسه (با انتساب از راهِ ``User.school_id``).
  * بازرسیِ تفصیلیِ یک مدرسه: کلاس‌ها، دبیران و لاگِ مصرفِ هوش مصنوعی.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.routes_auth import create_token
from main import app
from models.ai_log import AIUsageLog, backfill_school_attribution
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.database import Base, get_db
from models.exam import Exam, ExamSubmission
from models.question import AssessmentSession
from models.school import Classroom, ClassroomTeacher, School
from models.user import User


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()

    superadmin = User(
        username="superadmin", password_hash="x", role="super_admin", full_name="مدیر کل پلتفرم"
    )
    admin_a = User(
        username="admin_a", password_hash="x", role="school_admin", full_name="مدیر مدرسه الف"
    )
    admin_b = User(
        username="admin_b", password_hash="x", role="school_admin", full_name="مدیر مدرسه ب"
    )
    teacher_a = User(
        username="teacher_a", password_hash="x", role="teacher", full_name="دبیر الف"
    )
    teacher_b = User(
        username="teacher_b", password_hash="x", role="teacher", full_name="دبیر ب"
    )
    student_a = User(
        username="student_a", password_hash="x", role="student", grade=10, full_name="دانش‌آموز الف"
    )
    student_b = User(
        username="student_b", password_hash="x", role="student", grade=11, full_name="دانش‌آموز ب"
    )
    db.add_all([superadmin, admin_a, admin_b, teacher_a, teacher_b, student_a, student_b])
    db.flush()

    school_a = School(
        name="دبیرستان الف",
        province="تهران",
        city="تهران",
        school_type="sampad",
        gender="girls",
        creator_id=admin_a.id,
    )
    school_b = School(
        name="دبیرستان ب",
        province="فارس",
        city="شیراز",
        school_type="public",
        gender="boys",
        creator_id=admin_b.id,
    )
    db.add_all([school_a, school_b])
    db.flush()

    classroom_a = Classroom(
        school_id=school_a.id, name="کلاس الف", grade=10, major="math", join_code="AAA111"
    )
    classroom_b = Classroom(
        school_id=school_b.id, name="کلاس ب", grade=11, major="empirical", join_code="BBB222"
    )
    db.add_all([classroom_a, classroom_b])
    db.flush()

    db.add_all(
        [
            ClassroomTeacher(
                teacher_id=teacher_a.id, classroom_id=classroom_a.id, subject="geometry"
            ),
            ClassroomTeacher(
                teacher_id=teacher_b.id, classroom_id=classroom_b.id, subject="biology"
            ),
        ]
    )

    # عضویتِ سازمانی: دبیر و دانش‌آموز به مدرسه/کلاسِ خودشان وصل می‌شوند.
    teacher_a.school_id = school_a.id
    teacher_b.school_id = school_b.id
    student_a.school_id = school_a.id
    student_a.classroom_id = classroom_a.id
    student_b.school_id = school_b.id
    student_b.classroom_id = classroom_b.id
    db.flush()

    exam_a = Exam(teacher_id=teacher_a.id, title="آزمون الف", subject="geometry", grade=10)
    exam_b = Exam(teacher_id=teacher_b.id, title="آزمون ب", subject="biology", grade=11)
    db.add_all([exam_a, exam_b])
    db.flush()

    db.add(
        ExamSubmission(
            exam_id=exam_a.id,
            student_id=student_a.id,
            student_name=student_a.full_name,
            total_questions=10,
            correct_count=7,
            score=70.0,
        )
    )

    # دو تولیدِ فهم‌سنجی برای دبیرِ الف (جمعِ هزینه ۰٫۰۸ دلار) و یکی برای دبیرِ ب (۰٫۰۲).
    diagnostic_a1 = TeacherDiagnostic(
        teacher_id=teacher_a.id,
        title="فهم‌سنجی هندسه ۱",
        subject="geometry",
        grade=10,
        topic_id="geo-1",
        topic_title="زاویه‌ها",
        model_name="deepseek/deepseek-chat",
        generation_cost_usd=0.05,
    )
    diagnostic_a2 = TeacherDiagnostic(
        teacher_id=teacher_a.id,
        title="فهم‌سنجی هندسه ۲",
        subject="geometry",
        grade=10,
        topic_id="geo-2",
        topic_title="مثلث‌ها",
        model_name="deepseek/deepseek-chat",
        generation_cost_usd=0.03,
    )
    diagnostic_b1 = TeacherDiagnostic(
        teacher_id=teacher_b.id,
        title="فهم‌سنجی زیست",
        subject="biology",
        grade=11,
        topic_id="bio-1",
        topic_title="سلول",
        model_name="openai/gpt-4o-mini",
        generation_cost_usd=0.02,
    )
    db.add_all([diagnostic_a1, diagnostic_a2, diagnostic_b1])
    db.flush()

    # فاز سوپرادمین — لاگ‌های مصرفِ هوش مصنوعی با انتسابِ کاربر/مدرسه:
    # • دو لاگِ مستقیم برای مدرسهٔ الف (یکی با school_id و یکی فقط با user_id
    #   برای مسیرِ COALESCE) و یک لاگِ بی‌هزینه؛
    # • یک لاگ فقط با user_id برای مدرسهٔ ب (بی‌هزینه → نرخِ تخمینی)؛
    # • یک لاگِ کاملاً بی‌صاحب — فقط در جمعِ کل می‌آید، نه هیچ مدرسه‌ای.
    now = datetime.utcnow()
    db.add_all(
        [
            AIUsageLog(
                timestamp=now,
                provider="openrouter",
                model_name="google/gemini-3.8-flash",
                task_type="generate_konkur_preview",
                token_count=1200,
                cost_usd=0.004,
                success=True,
                user_id=teacher_a.id,
                school_id=school_a.id,
            ),
            AIUsageLog(
                timestamp=now,
                provider="openrouter",
                model_name="deepseek/deepseek-v4.1-flash-1017",
                task_type="generate_test_booklet",
                token_count=900,
                cost_usd=0.006,
                success=True,
                user_id=teacher_a.id,
                school_id=None,  # مسیرِ COALESCE — انتساب از User.school_id
            ),
            AIUsageLog(
                timestamp=now,
                provider="openrouter",
                model_name="deepseek/deepseek-v4.1-flash-1017",
                task_type="analyze_response",
                token_count=500,
                cost_usd=0.0,
                success=True,
                user_id=None,
                school_id=school_a.id,
            ),
            AIUsageLog(
                timestamp=now,
                provider="openrouter",
                model_name="google/gemini-3.8-flash",
                task_type="generate_konkur_preview",
                token_count=800,
                cost_usd=0.0,
                success=True,
                user_id=teacher_b.id,
                school_id=None,
            ),
            AIUsageLog(
                timestamp=now,
                provider="openrouter",
                model_name="google/gemini-3.8-flash",
                task_type="generate_konkur_preview",
                token_count=300,
                cost_usd=0.001,
                success=True,
                user_id=None,
                school_id=None,  # بی‌صاحب — فقط در جمعِ کل
            ),
        ]
    )
    db.flush()

    db.add_all(
        [
            DiagnosticAssignment(
                teacher_id=teacher_a.id,
                student_id=student_a.id,
                student_name=student_a.full_name,
                subject="geometry",
                grade=10,
                topic_id="geo-1",
                topic_title="زاویه‌ها",
                teacher_diagnostic_id=diagnostic_a1.id,
                status="completed",
            ),
            DiagnosticAssignment(
                teacher_id=teacher_a.id,
                student_id=student_a.id,
                student_name=student_a.full_name,
                subject="geometry",
                grade=10,
                topic_id="geo-2",
                topic_title="مثلث‌ها",
                teacher_diagnostic_id=diagnostic_a2.id,
                status="pending",
            ),
        ]
    )

    # فاز ۵۳ — سشن‌های فهم‌سنجیِ دانش‌آموزان؛ آمارِ سوپرادمین باید آنها را بشمارد.
    # school_a: دو تکمیل‌شده (یکی با school_id و یکی قدیمیِ بدونِ school_id برای
    # مسیرِ جایگزینِ User.school_id) و یک فعالِ ناتمام.
    db.add_all(
        [
            AssessmentSession(
                student_id=student_a.id,
                school_id=school_a.id,
                trigger_type="topic_selection",
                concept_id=None,
                trigger_detail="topic:math/geometry",
                status="completed",
            ),
            AssessmentSession(
                student_id=student_a.id,
                school_id=None,  # سشنِ قدیمی — انتساب از راهِ User.school_id
                trigger_type="topic_selection",
                concept_id=None,
                trigger_detail="topic:math/algebra",
                status="completed",
            ),
            AssessmentSession(
                student_id=student_a.id,
                school_id=school_a.id,
                trigger_type="topic_selection",
                concept_id=None,
                trigger_detail="topic:math/probability",
                status="active",
            ),
            # school_b: یک سشنِ فعالِ ناتمام — نباید در «تکمیل‌شده» بیاید.
            AssessmentSession(
                student_id=student_b.id,
                school_id=school_b.id,
                trigger_type="topic_selection",
                concept_id=None,
                trigger_detail="topic:biology/cell",
                status="active",
            ),
        ]
    )
    db.commit()

    ids = {
        "superadmin": superadmin.id,
        "admin_a": admin_a.id,
        "teacher_a": teacher_a.id,
        "student_a": student_a.id,
        "school_a": school_a.id,
        "school_b": school_b.id,
    }
    db.close()

    def _override():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override
    client = TestClient(app)

    def headers(who: str) -> dict:
        user = User(id=ids[who], username=who, password_hash="x")
        return {"Authorization": f"Bearer {create_token(user)}"}

    yield {"client": client, "ids": ids, "headers": headers, "db_factory": TestingSession}
    app.dependency_overrides.clear()


def test_overview_metrics(env):
    resp = env["client"].get("/api/super-admin/overview", headers=env["headers"]("superadmin"))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total_schools"] == 2
    assert body["total_classrooms"] == 2
    assert body["total_teachers"] == 2
    assert body["total_students"] == 2
    assert body["total_diagnostics_generated"] == 3
    assert body["total_diagnostic_assignments"] == 2
    assert body["total_diagnostic_sessions"] == 2
    assert body["total_exams_created"] == 2
    assert body["total_exam_submissions"] == 1
    # فراخوانی‌های هوش مصنوعی از لاگ‌های واقعی می‌آیند (۵ لاگ در fixture).
    assert body["total_ai_generation_calls"] == 5
    # هزینه = جمعِ ثبت‌شده (0.011) + دو لاگِ بی‌هزینه × نرخِ تخمینی (0.004)
    assert body["total_ai_cost_usd"] == pytest.approx(0.015)


def test_schools_aggregation(env):
    resp = env["client"].get("/api/super-admin/schools", headers=env["headers"]("superadmin"))
    assert resp.status_code == 200, resp.text
    rows = {row["name"]: row for row in resp.json()}
    assert set(rows) == {"دبیرستان الف", "دبیرستان ب"}

    school_a = rows["دبیرستان الف"]
    assert school_a["classrooms_count"] == 1
    assert school_a["students_count"] == 1
    assert school_a["teachers_count"] == 1
    assert school_a["exams_count"] == 1
    assert school_a["exam_submissions_count"] == 1
    assert school_a["diagnostics_count"] == 2
    assert school_a["diagnostics_completed_count"] == 1
    # فهم‌سنجیِ دانش‌آموزان: دو تکمیل‌شده از سه اجرا (مستقل از کلاس).
    assert school_a["diagnostic_sessions_count"] == 2
    assert school_a["diagnostic_sessions_total"] == 3
    # لاگ‌های AI مدرسهٔ الف: سه فراخوانی (یکی از مسیرِ COALESCE با user_id)؛
    # هزینه = 0.010 ثبت‌شده + یک لاگِ بی‌هزینه × نرخِ تخمینی = 0.012.
    assert school_a["ai_usage"]["total_ai_calls"] == 3
    assert school_a["ai_usage"]["total_cost_usd"] == pytest.approx(0.012)
    assert school_a["ai_usage"]["models_used"] == [
        "deepseek/deepseek-chat",
        "deepseek/deepseek-v4.1-flash-1017",
        "google/gemini-3.8-flash",
    ]

    school_b = rows["دبیرستان ب"]
    assert school_b["classrooms_count"] == 1
    assert school_b["students_count"] == 1
    assert school_b["teachers_count"] == 1
    assert school_b["exams_count"] == 1
    assert school_b["exam_submissions_count"] == 0
    assert school_b["diagnostics_count"] == 1
    assert school_b["diagnostics_completed_count"] == 0
    assert school_b["diagnostic_sessions_count"] == 0
    assert school_b["diagnostic_sessions_total"] == 1
    # لاگِ فقط با user_id → از مسیرِ COALESCE به مدرسهٔ ب می‌رسد؛
    # بی‌هزینه است → نرخِ تخمینی 0.002.
    assert school_b["ai_usage"]["total_ai_calls"] == 1
    assert school_b["ai_usage"]["total_cost_usd"] == pytest.approx(0.002)
    assert school_b["ai_usage"]["models_used"] == [
        "google/gemini-3.8-flash",
        "openai/gpt-4o-mini",
    ]


def test_ai_log_backfill_and_coalesce(env):
    """سینکِ یک‌بارهٔ لاگ‌ها: لاگِ فقط با user_id به مدرسه می‌رسد، لاگِ بی‌صاحبِ
    هم‌مدلِ هم‌زمانهٔ فهم‌سنج منتسب می‌شود و فهم‌سنجِ بی‌لاگِ پرهزینه یک لاگِ
    نماینده می‌گیرد — و آمارِ سوپرادمین از صفر بزرگ‌تر می‌شود."""
    headers = env["headers"]("superadmin")
    db = env["db_factory"]()
    try:
        teacher_a = db.query(User).filter(User.username == "teacher_a").one()
        teacher_b = db.query(User).filter(User.username == "teacher_b").one()
        school_a_id = env["ids"]["school_a"]
        school_b_id = env["ids"]["school_b"]
        now = datetime.utcnow()

        before_overview = env["client"].get("/api/super-admin/overview", headers=headers).json()

        # ۱) لاگِ فقط با user_id — بدونِ school_id (مسیرِ قانونِ ۱ و COALESCE)
        orphan_with_user = AIUsageLog(
            timestamp=now,
            provider="openrouter",
            model_name="google/gemini-3.8-flash",
            task_type="generate_konkur_preview",
            token_count=100,
            cost_usd=0.002,
            success=True,
            user_id=teacher_a.id,
            school_id=None,
        )
        # ۲) لاگِ بی‌صاحبِ هم‌مدلِ هم‌زمانهٔ فهم‌سنجِ دبیرِ الف (قانونِ ۲) —
        #    مدلش عمداً همان مدلِ فهم‌سنج‌های fixture است تا منتسب شود.
        legacy_log = AIUsageLog(
            timestamp=now,
            provider="openrouter",
            model_name="deepseek/deepseek-chat",
            task_type="generate_test_booklet",
            token_count=700,
            cost_usd=0.005,
            success=True,
            user_id=None,
            school_id=None,
        )
        # ۳) فهم‌سنجِ پرهزینهٔ دبیرِ ب بدونِ هیچ لاگِ هم‌زمانه (قانونِ ۳)
        costly_diagnostic = TeacherDiagnostic(
            teacher_id=teacher_b.id,
            title="فهم‌سنجی زیستِ بی‌لاگ",
            subject="biology",
            grade=11,
            topic_id="bio-2",
            topic_title="ژنتیک",
            model_name="openai/gpt-4o-mini",
            generation_cost_usd=0.02,
            created_at=now - timedelta(hours=2),
        )
        db.add_all([orphan_with_user, legacy_log, costly_diagnostic])
        db.commit()

        stats = backfill_school_attribution(db)
        # orphan_with_user + دو لاگِ fixtureِ فقط-کاربر (خطوط ۲ و ۴)
        assert stats["school_from_user"] == 3
        # legacy_log → فهم‌سنج دبیر الف (قانون ۲) + لاگِ بی‌صاحبِ ساختِ آزمونِ
        # fixture → آزمونِ هم‌زمانهٔ دبیر الف (قانون ۲ب)
        assert stats["attributed_legacy"] == 2
        # فهم‌سنج‌های بی‌لاگِ پرهزینه: یکی از fixture (دبیر ب) + costly_diagnostic
        assert stats["inserted_missing"] == 2
        # دو مدرسه در fixture هست → fallbackِ تک‌مدرسه‌ای نباید فعال شود.
        assert stats["single_school_fallback"] == 0

        # idempotent — اجرای دوباره کاری نمی‌کند.
        again = backfill_school_attribution(db)
        assert again == {
            "school_from_user": 0,
            "attributed_legacy": 0,
            "inserted_missing": 0,
            "single_school_fallback": 0,
        }

        assert orphan_with_user.school_id == school_a_id
        assert legacy_log.user_id == teacher_a.id
        assert legacy_log.school_id == school_a_id
    finally:
        db.close()

    after_overview = env["client"].get("/api/super-admin/overview", headers=headers).json()
    # لاگ‌های تازه: orphan + legacy (تست ساخته) + دو ردیفِ نمایندهٔ backfill
    assert (
        after_overview["total_ai_generation_calls"]
        == before_overview["total_ai_generation_calls"] + 4
    )
    assert after_overview["total_ai_generation_calls"] > 0
    assert after_overview["total_ai_cost_usd"] == pytest.approx(0.062)

    schools = {
        row["id"]: row
        for row in env["client"].get("/api/super-admin/schools", headers=headers).json()
    }
    school_a_ai = schools[school_a_id]["ai_usage"]
    school_b_ai = schools[school_b_id]["ai_usage"]
    # مدرسهٔ الف: ۳ لاگِ fixture + orphan + legacyِ منتسب‌شده + لاگِ بی‌صاحبِ
    # ساختِ آزمون (قانون ۲ب → آزمونِ هم‌زمانهٔ دبیر الف)؛
    # هزینه = 0.011 ثبت‌شده + 0.002 orphan + 0.005 legacy + یک بی‌هزینه × تخمینی
    assert school_a_ai["total_ai_calls"] == 6
    assert school_a_ai["total_cost_usd"] == pytest.approx(0.020)
    # مدرسهٔ ب: ۱ لاگِ fixture + دو ردیفِ نماینده (0.02 + 0.02) + تخمینیِ بی‌هزینه
    assert school_b_ai["total_ai_calls"] == 3
    assert school_b_ai["total_cost_usd"] == pytest.approx(0.042)


def test_stats_increase_after_student_session(env):
    """بعد از تکمیلِ فهم‌سنجی توسط دانش‌آموزِ یک مدرسه، آمارِ کارت‌های کلی و
    ردیفِ همان مدرسه در جدول باید بلافاصله یکی افزایش یابد."""
    headers = env["headers"]("superadmin")

    before_overview = env["client"].get("/api/super-admin/overview", headers=headers).json()
    schools_before = {
        row["id"]: row
        for row in env["client"].get("/api/super-admin/schools", headers=headers).json()
    }
    school_a_before = schools_before[env["ids"]["school_a"]]

    # دانش‌آموزِ مدرسهٔ الف یک فهم‌سنجی را به پایان می‌رساند.
    db = env["db_factory"]()
    try:
        db.add(
            AssessmentSession(
                student_id=env["ids"]["student_a"],
                school_id=env["ids"]["school_a"],
                trigger_type="topic_selection",
                trigger_detail="topic:math/vectors",
                status="completed",
            )
        )
        db.commit()
    finally:
        db.close()

    after_overview = env["client"].get("/api/super-admin/overview", headers=headers).json()
    schools_after = {
        row["id"]: row
        for row in env["client"].get("/api/super-admin/schools", headers=headers).json()
    }
    school_a_after = schools_after[env["ids"]["school_a"]]

    assert (
        after_overview["total_diagnostic_sessions"]
        == before_overview["total_diagnostic_sessions"] + 1
    )
    assert (
        school_a_after["diagnostic_sessions_count"]
        == school_a_before["diagnostic_sessions_count"] + 1
    )
    assert (
        school_a_after["diagnostic_sessions_total"]
        == school_a_before["diagnostic_sessions_total"] + 1
    )
    # مدرسهٔ ب نباید تغییری کند.
    assert schools_after[env["ids"]["school_b"]]["diagnostic_sessions_count"] == 0
    assert schools_after[env["ids"]["school_b"]]["diagnostic_sessions_total"] == 1


def test_school_detail(env):
    school_id = env["ids"]["school_a"]
    resp = env["client"].get(
        f"/api/super-admin/schools/{school_id}", headers=env["headers"]("superadmin")
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["school"]["id"] == school_id
    assert body["creator"]["username"] == "admin_a"

    assert len(body["classrooms"]) == 1
    classroom = body["classrooms"][0]
    assert classroom["join_code"] == "AAA111"
    assert classroom["students_count"] == 1

    assert len(body["teachers"]) == 1
    teacher = body["teachers"][0]
    assert teacher["username"] == "teacher_a"
    assert teacher["subjects"] == ["geometry"]
    assert len(teacher["classrooms"]) == 1

    assert len(body["ai_audit"]) == 2
    assert {item["topic_title"] for item in body["ai_audit"]} == {"زاویه‌ها", "مثلث‌ها"}
    assert all(item["model_name"] == "deepseek/deepseek-chat" for item in body["ai_audit"])
    assert sum(item["generation_cost_usd"] for item in body["ai_audit"]) == pytest.approx(0.08)


def test_school_detail_missing_returns_404(env):
    resp = env["client"].get(
        "/api/super-admin/schools/does-not-exist", headers=env["headers"]("superadmin")
    )
    assert resp.status_code == 404


@pytest.mark.parametrize("who", ["admin_a", "teacher_a", "student_a"])
def test_non_super_admin_forbidden(env, who):
    headers = env["headers"](who)
    assert env["client"].get("/api/super-admin/overview", headers=headers).status_code == 403
    assert env["client"].get("/api/super-admin/schools", headers=headers).status_code == 403
    assert (
        env["client"].get(
            f"/api/super-admin/schools/{env['ids']['school_a']}", headers=headers
        ).status_code
        == 403
    )

"""فاز ۵۰-ب — پروندهٔ شناختیِ تک‌دانش‌آموز (میانگینِ تجمیعی + آرایهٔ سشن‌ها).

پوشش:
  * چند سشن: آرایهٔ کاملِ سشن‌های تکمیل‌شده با جزئیات + میانگینِ تجمیعیِ
    پنج مرحله (هم‌سان با ماتریسِ کلاس) + اولویتِ ``score_percent`` متا.
  * یک سشن و صفر سشن: پیش‌فرضِ ایمن بدونِ تقسیم بر صفر.
  * دسترسی: معلمِ بدونِ تخصیص ۴۰۳؛ دانش‌آموزِ خارج از کلاس ۴۰۴.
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
from models.concept import Concept
from models.database import Base, get_db
from models.question import AssessmentSession
from models.user import User

STAGE_KEYS = {"stage1", "stage2", "stage3", "stage4", "stage5"}
DIMENSION_KEYS = {"intuition", "representation", "causality", "variables", "error_analysis"}


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    admin_a = User(username="admin_a", password_hash="x", role="school_admin", full_name="مدیر الف")
    admin_b = User(username="admin_b", password_hash="x", role="school_admin", full_name="مدیر ب")
    teacher_a = User(username="teacher_a", password_hash="x", role="teacher", full_name="معلم الف")
    teacher_b = User(username="teacher_b", password_hash="x", role="teacher", full_name="معلم ب")
    student_1 = User(username="student_1", password_hash="x", role="student", grade=10, full_name="دانش‌آموز یک")
    student_2 = User(username="student_2", password_hash="x", role="student", grade=10, full_name="دانش‌آموز دو")
    student_3 = User(username="student_3", password_hash="x", role="student", grade=10, full_name="دانش‌آموز سه")
    db.add_all([admin_a, admin_b, teacher_a, teacher_b, student_1, student_2, student_3])
    db.commit()
    ids = {
        "admin_a": admin_a.id,
        "admin_b": admin_b.id,
        "teacher_a": teacher_a.id,
        "teacher_b": teacher_b.id,
        "student_1": student_1.id,
        "student_2": student_2.id,
        "student_3": student_3.id,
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
        user = User(id=ids[who], username=who, password_hash="x", role="student")
        return {"Authorization": f"Bearer {create_token(user)}"}

    yield {
        "client": client,
        "ids": ids,
        "headers": headers,
        "TestingSession": TestingSession,
    }
    app.dependency_overrides.clear()


def _make_school(client, headers, name: str) -> dict:
    resp = client.post(
        "/api/schools",
        json={"name": name, "province": "تهران", "city": "تهران", "school_type": "sampad", "gender": "girls"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _make_classroom(client, headers, school_id: str, name: str, grade: int = 10, major: str = "math") -> dict:
    resp = client.post(
        f"/api/schools/{school_id}/classrooms",
        json={"name": name, "grade": grade, "major": major},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _assign_teacher(client, headers, school_id: str, classroom_id: str, teacher_id: int) -> None:
    resp = client.post(
        f"/api/schools/{school_id}/assign-teacher",
        json={"classroom_id": classroom_id, "subject": "math", "teacher_id": teacher_id},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text


def _enroll(TestingSession, *student_ids: int, classroom_id: str) -> None:
    db = TestingSession()
    try:
        for sid in student_ids:
            db.query(User).filter(User.id == sid).update({"classroom_id": classroom_id})
        db.commit()
    finally:
        db.close()


def _make_concept(TestingSession, topic: str = "coulomb_law", name: str = "قانون کولن") -> int:
    db = TestingSession()
    try:
        concept = Concept(subject="physics", grade=10, chapter="بار الکتریکی", topic=topic, name=name)
        db.add(concept)
        db.commit()
        return concept.id
    finally:
        db.close()


def _seed_session(
    TestingSession,
    student_id: int,
    verdicts: dict[int, str],
    started_at: datetime | None = None,
    concept_id: int | None = None,
    meta: dict | None = None,
    status: str = "completed",
    trigger_detail: str = "",
) -> int:
    """یک جلسهٔ فهم‌سنجی کامل با evidence_log و (اختیاری) متای تحلیل می‌سازد."""
    db = TestingSession()
    try:
        evidence_log = [
            {"question_id": order, "order": order, "evidence": [{"status": verdict}]}
            for order, verdict in verdicts.items()
        ]
        hypotheses = [dict(meta, type="exam_meta")] if meta else []
        session = AssessmentSession(
            student_id=student_id,
            trigger_type="topic_selection",
            trigger_detail=trigger_detail or None,
            concept_id=concept_id,
            status=status,
            evidence_log=evidence_log,
            current_hypotheses=hypotheses,
            started_at=started_at or datetime.utcnow(),
        )
        db.add(session)
        db.commit()
        return session.id
    finally:
        db.close()


def _profile(client, headers, classroom_id: str, student_id: int):
    return client.get(
        f"/api/teacher/classrooms/{classroom_id}/students/{student_id}/cognitive-profile",
        headers=headers,
    )


# ─────────── ۱) چند سشن: آرایهٔ کامل + میانگینِ تجمیعی + اولویتِ متا ───────────
def test_multiple_sessions_full_array_and_aggregate(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    _assign_teacher(client, headers("admin_a"), school["id"], classroom["id"], ids["teacher_a"])
    _enroll(TestingSession, ids["student_1"], ids["student_2"], ids["student_3"], classroom_id=classroom["id"])

    concept_id = _make_concept(TestingSession)

    # سشنِ قدیمی‌تر: متا با score_percent=۸۰ (اولویت با متاست، نه محاسبهٔ evidence).
    _seed_session(
        TestingSession,
        ids["student_1"],
        {
            1: "CORRECT", 2: "CORRECT",
            3: "HALF_CORRECT", 4: "HALF_CORRECT",
            5: "WRONG", 6: "WRONG",
            7: "WRONG", 8: "WRONG",
            9: "CORRECT", 10: "CORRECT",
        },
        started_at=datetime.utcnow() - timedelta(days=2),
        concept_id=concept_id,
        meta={"score_percent": 80, "tier_title": "درک مفهومی خوب و رو به رشد"},
    )
    # سشنِ جدیدتر: بدونِ متا → درصد از وزنِ پاسخ‌ها محاسبه می‌شود (۹ درست، ۱ نادرست).
    newer_id = _seed_session(
        TestingSession,
        ids["student_1"],
        {
            1: "CORRECT", 2: "CORRECT", 3: "CORRECT", 4: "CORRECT", 5: "CORRECT",
            6: "CORRECT", 7: "CORRECT", 8: "CORRECT", 9: "CORRECT", 10: "WRONG",
        },
        started_at=datetime.utcnow() - timedelta(days=1),
    )
    # یک سشنِ فعالِ ناتمام — نباید در آرایه یا میانگین بیاید.
    _seed_session(TestingSession, ids["student_1"], {1: "CORRECT"}, status="active")

    resp = _profile(client, headers("teacher_a"), classroom["id"], ids["student_1"])
    assert resp.status_code == 200, resp.text
    data = resp.json()

    # هدر: دانش‌آموز و کلاس
    assert data["student"]["id"] == ids["student_1"]
    assert data["student"]["full_name"] == "دانش‌آموز یک"
    assert data["student"]["classroom_name"] == "دهم ریاضی"
    assert data["student"]["grade"] == 10
    assert data["student"]["major"] == "math"

    # آرایهٔ سشن‌ها: فقط تکمیل‌شده‌ها، جدیدترین اول.
    sessions = data["sessions"]
    assert len(sessions) == 2
    assert sessions[0]["id"] == newer_id
    assert [s["score"] for s in sessions] == [90.0, 80.0]  # جدیدترین = محاسبه‌شده، قدیمی‌تر = متا

    first = sessions[0]
    for key in ("id", "concept_title", "created_at", "score", "tier", "dimensions", "verdict_counts", "verdicts"):
        assert key in first, key
    assert first["concept_title"] == "فهم‌سنجی"  # بدونِ مفهوم و بدونِ trigger_detail
    assert first["has_report"] is True
    assert first["answered_count"] == 10
    assert first["verdict_counts"]["CORRECT"] == 9
    assert first["verdict_counts"]["WRONG"] == 1
    assert [v["order"] for v in first["verdicts"]] == list(range(1, 11))
    assert first["verdicts"][0]["verdict_fa"] == "درست"
    assert first["verdicts"][9]["verdict_fa"] == "نادرست"

    # ابعادِ سشن: دیکشنریِ پنج بُعد با کلیدِ انگلیسی (مرحلهٔ ۵: ۱ درست + ۱ نادرست = ۵۰٪).
    assert set(first["dimensions"]) == DIMENSION_KEYS
    assert first["dimensions"]["intuition"] == 100.0
    assert first["dimensions"]["representation"] == 50.0
    assert first["dimensions"]["causality"] == 100.0

    # سشنِ دارای متا: عنوانِ مفهوم از Concept + امتیازِ متا.
    second = sessions[1]
    assert second["concept_title"] == "قانون کولن"
    assert second["score"] == 80.0
    assert second["tier"] == "درک مفهومی خوب و رو به رشد"
    assert set(second["dimensions"]) == DIMENSION_KEYS
    assert second["dimensions"]["intuition"] == 100.0
    assert second["dimensions"]["causality"] == 0.0

    # میانگینِ تجمیعی — دقیقاً هم‌سان با منطقِ ماتریسِ کلاس:
    # stage1: (۱+۱+۱+۱)/۴ · stage2: (۰.۵+۰.۵+۱+۱)/۴ · …
    agg = data["aggregated"]
    assert agg["sessions_count"] == 2
    assert set(agg["dimensions"]) == DIMENSION_KEYS
    assert agg["dimensions"]["intuition"] == 100.0
    assert agg["dimensions"]["variables"] == 75.0
    assert agg["dimensions"]["causality"] == 50.0
    assert agg["dimensions"]["error_analysis"] == 50.0
    assert agg["dimensions"]["representation"] == 75.0
    assert set(agg["stage_scores"]) == STAGE_KEYS
    assert agg["stage_scores"]["stage1"] == 100.0
    assert agg["stage_scores"]["stage2"] == 75.0
    assert agg["stage_scores"]["stage3"] == 50.0
    assert agg["stage_scores"]["stage4"] == 50.0
    assert agg["stage_scores"]["stage5"] == 75.0
    assert agg["overall_score"] == 70.0
    assert agg["status"] == "خوب"
    assert agg["status_key"] == "indigo"

    # مدیرِ همان مدرسه هم دسترسی دارد.
    admin_resp = _profile(client, headers("admin_a"), classroom["id"], ids["student_1"])
    assert admin_resp.status_code == 200, admin_resp.text


# ─────────── ۲) یک سشن / صفر سشن → پیش‌فرضِ ایمن ───────────
def test_single_and_zero_sessions(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    _assign_teacher(client, headers("admin_a"), school["id"], classroom["id"], ids["teacher_a"])
    _enroll(TestingSession, ids["student_1"], ids["student_2"], classroom_id=classroom["id"])

    # یک سشن با trigger_detail و بدونِ concept → عنوان از trigger_detail.
    _seed_session(
        TestingSession,
        ids["student_1"],
        {1: "HALF_CORRECT", 2: "HALF_CORRECT", 3: "WRONG", 4: "WRONG"},
        trigger_detail="سنجشِ دستیِ فصل ۲",
    )
    resp = _profile(client, headers("teacher_a"), classroom["id"], ids["student_1"])
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert len(data["sessions"]) == 1
    assert data["sessions"][0]["concept_title"] == "سنجشِ دستیِ فصل ۲"
    assert data["aggregated"]["sessions_count"] == 1
    # فقط مرحله‌های ۱ و ۲ داده دارند؛ بقیه None — نه صفرِ گمراه‌کننده.
    assert data["aggregated"]["stage_scores"]["stage1"] == 50.0
    assert data["aggregated"]["stage_scores"]["stage3"] is None
    assert data["aggregated"]["overall_score"] == 25.0
    # بُعدهای بدونِ داده هم None — نه صفرِ گمراه‌کننده.
    assert data["aggregated"]["dimensions"]["intuition"] == 50.0
    assert data["aggregated"]["dimensions"]["variables"] == 0.0
    assert data["aggregated"]["dimensions"]["causality"] is None
    assert data["aggregated"]["dimensions"]["representation"] is None

    # صفر سشن: آرایهٔ خالی + بدونِ داده — بدونِ خطا.
    resp2 = _profile(client, headers("teacher_a"), classroom["id"], ids["student_2"])
    assert resp2.status_code == 200, resp2.text
    data2 = resp2.json()
    assert data2["sessions"] == []
    assert data2["aggregated"]["sessions_count"] == 0
    assert all(v is None for v in data2["aggregated"]["stage_scores"].values())
    assert all(v is None for v in data2["aggregated"]["dimensions"].values())
    assert data2["aggregated"]["overall_score"] is None
    assert data2["aggregated"]["status"] == "بدون داده"


# ─────────── ۳) دسترسی: معلمِ غیرعضو ۴۰۳ / دانش‌آموزِ خارج از کلاس ۴۰۴ ───────────
def test_access_control(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    _assign_teacher(client, headers("admin_a"), school["id"], classroom["id"], ids["teacher_a"])
    _enroll(TestingSession, ids["student_1"], classroom_id=classroom["id"])

    # معلمِ تخصیص‌نیافته.
    foreign = _profile(client, headers("teacher_b"), classroom["id"], ids["student_1"])
    assert foreign.status_code == 403, foreign.text

    # مدیرِ مدرسهٔ دیگر.
    _make_school(client, headers("admin_b"), "دبیرستان ب")
    other_admin = _profile(client, headers("admin_b"), classroom["id"], ids["student_1"])
    assert other_admin.status_code == 403, other_admin.text

    # دانش‌آموزِ هم‌مدرسه ولی عضوِ این کلاس نیست.
    not_member = _profile(client, headers("teacher_a"), classroom["id"], ids["student_3"])
    assert not_member.status_code == 404, not_member.text

    # کلاسِ ناموجود.
    missing = _profile(
        client,
        headers("teacher_a"),
        "00000000-0000-0000-0000-000000000000",
        ids["student_1"],
    )
    assert missing.status_code == 404, missing.text

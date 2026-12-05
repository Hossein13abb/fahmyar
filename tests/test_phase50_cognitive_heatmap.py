"""فاز ۵۰ — نقشهٔ حرارتیِ شناختیِ کلاس و رادارِ ۵ مرحله‌ای.

پوشش:
  * معلمِ تخصیص‌یافته به کلاس، ماتریسِ شناختی را با ۲۰۰ و هر پنج مرحله می‌گیرد.
  * معلمِ بدونِ تخصیص و مدیرِ مدرسهٔ دیگر ۴۰۳ می‌گیرند.
  * کلاسِ خالی / بدونِ فهم‌سنجیِ تکمیل‌شده → پیش‌فرضِ ایمن (صفر و بدونِ تقسیم بر صفر).
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.routes_auth import create_token
from main import app
from models.database import Base, get_db
from models.question import AssessmentSession
from models.user import User

STAGE_KEYS = {"stage1", "stage2", "stage3", "stage4", "stage5"}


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


def _seed_session(TestingSession, student_id: int, verdicts: dict[int, str], status: str = "completed") -> None:
    """یک جلسهٔ فهم‌سنجی با ``evidence_log`` به‌ازای order می‌سازد."""
    db = TestingSession()
    try:
        evidence_log = [
            {"question_id": order, "order": order, "evidence": [{"status": verdict}]}
            for order, verdict in verdicts.items()
        ]
        db.add(
            AssessmentSession(
                student_id=student_id,
                trigger_type="topic_selection",
                status=status,
                evidence_log=evidence_log,
            )
        )
        db.commit()
    finally:
        db.close()


# ─────────── ۱) معلمِ کلاس → ۲۰۰ با هر پنج مرحله ───────────
def test_teacher_gets_cognitive_matrix_with_all_five_stages(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    _assign_teacher(client, headers("admin_a"), school["id"], classroom["id"], ids["teacher_a"])
    _enroll(TestingSession, ids["student_1"], ids["student_2"], classroom_id=classroom["id"])

    # مرحله ۱ کامل، مرحله ۲ نیمه، مرحله‌های ۳ و ۴ صفر، مرحله ۵ کامل.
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
    )

    resp = client.get(
        f"/api/teacher/classrooms/{classroom['id']}/cognitive-matrix",
        headers=headers("teacher_a"),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["has_data"] is True
    assert set(data["stage_averages"].keys()) == STAGE_KEYS
    assert data["stage_averages"]["stage1"] == 100.0
    assert data["stage_averages"]["stage2"] == 50.0
    assert data["stage_averages"]["stage3"] == 0.0
    assert data["stage_averages"]["stage4"] == 0.0
    assert data["stage_averages"]["stage5"] == 100.0

    assert data["weakest_stage"]["stage_key"] == "stage3"
    assert data["weakest_stage"]["score"] == 0.0
    assert data["weakest_stage"]["title"]
    assert data["strongest_stage"]["stage_key"] == "stage1"
    assert data["strongest_stage"]["score"] == 100.0
    assert data["teaching_recommendation"].strip()
    assert "مرتبط" in data["teaching_recommendation"] or "مرز" in data["teaching_recommendation"]

    assert data["student_count"] == 2
    rows = {row["student_id"]: row for row in data["students"]}
    s1 = rows[ids["student_1"]]
    assert s1["stage1"] == 100.0
    assert s1["stage2"] == 50.0
    assert s1["stage3"] == 0.0
    assert s1["overall_score"] == 50.0
    assert s1["completed_diagnostics_count"] == 1

    # دانش‌آموزِ بدونِ داده: پیش‌فرضِ ایمن و برچسبِ «بدون داده».
    s2 = rows[ids["student_2"]]
    assert s2["stage1"] is None and s2["stage5"] is None
    assert s2["overall_score"] is None
    assert s2["status"] == "بدون داده"
    assert s2["completed_diagnostics_count"] == 0

    # بدونِ داده در انتهای صف؛ ضعیف‌ترین‌ها اول.
    assert data["students"][-1]["student_id"] == ids["student_2"]

    # مدیرِ همان مدرسه هم دسترسی دارد.
    admin_resp = client.get(
        f"/api/teacher/classrooms/{classroom['id']}/cognitive-matrix",
        headers=headers("admin_a"),
    )
    assert admin_resp.status_code == 200, admin_resp.text


# ─────────── ۲) معلمِ غیرعضو و مدیرِ مدرسهٔ دیگر → ۴۰۳ ───────────
def test_unassigned_teacher_and_foreign_admin_get_403(env):
    client, headers, ids = env["client"], env["headers"], env["ids"]
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    _assign_teacher(client, headers("admin_a"), school["id"], classroom["id"], ids["teacher_a"])

    foreign = client.get(
        f"/api/teacher/classrooms/{classroom['id']}/cognitive-matrix",
        headers=headers("teacher_b"),
    )
    assert foreign.status_code == 403, foreign.text

    # مدیرِ مدرسهٔ دیگر (admin_b) هم مالکِ این کلاس نیست.
    _make_school(client, headers("admin_b"), "دبیرستان ب")
    other_admin = client.get(
        f"/api/teacher/classrooms/{classroom['id']}/cognitive-matrix",
        headers=headers("admin_b"),
    )
    assert other_admin.status_code == 403, other_admin.text


# ─────────── ۳) کلاسِ خالی / بدونِ فهم‌سنجی → پیش‌فرضِ ایمن ───────────
def test_empty_classroom_returns_safe_defaults(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    empty = _make_classroom(client, headers("admin_a"), school["id"], "کلاس خالی")
    _assign_teacher(client, headers("admin_a"), school["id"], empty["id"], ids["teacher_a"])

    resp = client.get(
        f"/api/teacher/classrooms/{empty['id']}/cognitive-matrix",
        headers=headers("teacher_a"),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["has_data"] is False
    assert data["student_count"] == 0
    assert data["students"] == []
    assert data["stage_averages"] == {key: 0.0 for key in STAGE_KEYS}
    assert data["weakest_stage"]["score"] == 0.0
    assert data["strongest_stage"]["score"] == 0.0
    assert data["teaching_recommendation"].strip()

    # دانش‌آموزِ عضوِ کلاس ولی بدونِ فهم‌سنجیِ تکمیل‌شده.
    _enroll(TestingSession, ids["student_1"], classroom_id=empty["id"])
    _seed_session(TestingSession, ids["student_1"], {1: "CORRECT", 2: "CORRECT"}, status="active")

    resp2 = client.get(
        f"/api/teacher/classrooms/{empty['id']}/cognitive-matrix",
        headers=headers("teacher_a"),
    )
    assert resp2.status_code == 200, resp2.text
    data2 = resp2.json()
    assert data2["has_data"] is False
    row = data2["students"][0]
    assert row["completed_diagnostics_count"] == 0
    assert row["overall_score"] is None
    assert row["status"] == "بدون داده"


# ─────────── ۴) کلاسِ ناموجود → ۴۰۴ ───────────
def test_unknown_classroom_returns_404(env):
    client, headers = env["client"], env["headers"]
    school = _make_school(client, headers("admin_a"), "دبیرستان الف")
    _make_classroom(client, headers("admin_a"), school["id"], "دهم ریاضی")
    resp = client.get(
        "/api/teacher/classrooms/00000000-0000-0000-0000-000000000000/cognitive-matrix",
        headers=headers("admin_a"),
    )
    assert resp.status_code == 404, resp.text

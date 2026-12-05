"""فاز ۴۶ — معماریِ چندمستأجری: مدرسه، کلاس و معلمِ کلاس.

پوشش:
  * ثبتِ مدرسه + تولیدِ ``join_code`` یکتا برای هر کلاس
  * تخصیصِ معلم به کلاس و فهرستِ کلاس‌های معلم در چند مدرسه
  * عضویتِ دانش‌آموز با ``join_code`` و پر شدنِ خودکارِ school/classroom/grade
  * ایزوله‌سازیِ داده: معلم فقط دانش‌آموزانِ کلاسِ خودش را می‌بیند
  * ایزوله‌سازیِ مدیر: هر مدیر فقط مدرسهٔ خودش را مدیریت می‌کند
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.routes_auth import create_token
from main import app
from models.assignment import DiagnosticAssignment
from models.database import Base, get_db
from models.school import Classroom
from models.user import User


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    admin_a = User(username="admin_a", password_hash="x", role="student", full_name="مدیر الف")
    admin_b = User(username="admin_b", password_hash="x", role="student", full_name="مدیر ب")
    teacher_a = User(username="teacher_a", password_hash="x", role="teacher", full_name="معلم الف")
    teacher_b = User(username="teacher_b", password_hash="x", role="teacher", full_name="معلم ب")
    student_a = User(username="student_a", password_hash="x", role="student", grade=10, full_name="دانش‌آموز الف")
    student_b = User(username="student_b", password_hash="x", role="student", grade=10, full_name="دانش‌آموز ب")
    db.add_all([admin_a, admin_b, teacher_a, teacher_b, student_a, student_b])
    db.commit()
    ids = {
        "admin_a": admin_a.id,
        "admin_b": admin_b.id,
        "teacher_a": teacher_a.id,
        "teacher_b": teacher_b.id,
        "student_a": student_a.id,
        "student_b": student_b.id,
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


def _make_classroom(client, headers, school_id: str, name: str, grade: int, major: str) -> dict:
    resp = client.post(
        f"/api/schools/{school_id}/classrooms",
        json={"name": name, "grade": grade, "major": major},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


# ─────────────────── ۱) ثبتِ مدرسه و ساختِ کلاس ───────────────────
def test_school_registration_and_classroom_creation(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )

    school = _make_school(client, headers("admin_a"), "دبیرستان فرزانگان ۲")
    assert school["name"] == "دبیرستان فرزانگان ۲"
    assert school["school_type"] == "sampad"
    assert school["gender"] == "girls"
    assert school["creator_id"] == ids["admin_a"]

    # نقشِ سازنده به school_admin تغییر کرده است.
    db = TestingSession()
    try:
        assert db.query(User).filter(User.id == ids["admin_a"]).first().role == "school_admin"
    finally:
        db.close()

    mine = client.get("/api/schools/my", headers=headers("admin_a"))
    assert mine.status_code == 200
    assert len(mine.json()["schools"]) == 1

    c1 = _make_classroom(client, headers("admin_a"), school["id"], "کلاس ۱۰۱ ریاضی", 10, "math")
    c2 = _make_classroom(client, headers("admin_a"), school["id"], "تجربی الف", 11, "empirical")

    for c in (c1, c2):
        assert len(c["join_code"]) == 6
        assert c["join_code"] == c["join_code"].upper()
    assert c1["join_code"] != c2["join_code"], "join_code باید یکتا باشد"

    listing = client.get(f"/api/schools/{school['id']}/classrooms", headers=headers("admin_a"))
    assert listing.status_code == 200
    rows = listing.json()["classrooms"]
    assert len(rows) == 2
    assert all(r["student_count"] == 0 and r["teacher_count"] == 0 for r in rows)


# ─────────── ۲) تخصیصِ معلم و فهرستِ چندمدرسه‌ای ───────────
def test_teacher_assignment_and_multi_school_listing(env):
    client, headers = env["client"], env["headers"]

    school_a = _make_school(client, headers("admin_a"), "مدرسه الف")
    school_b = _make_school(client, headers("admin_b"), "مدرسه ب")
    class_a = _make_classroom(client, headers("admin_a"), school_a["id"], "ریاضی ۱۰۱", 10, "math")
    class_b = _make_classroom(client, headers("admin_b"), school_b["id"], "تجربی ۲۰۱", 11, "empirical")

    r1 = client.post(
        f"/api/schools/{school_a['id']}/assign-teacher",
        json={"teacher_id": env["ids"]["teacher_a"], "classroom_id": class_a["id"], "subject": "geometry"},
        headers=headers("admin_a"),
    )
    assert r1.status_code == 201, r1.text
    assert r1.json()["subject"] == "geometry"

    # تخصیص در مدرسهٔ دوم با نام کاربری.
    r2 = client.post(
        f"/api/schools/{school_b['id']}/assign-teacher",
        json={"teacher_username_or_email": "teacher_a", "classroom_id": class_b["id"], "subject": "physics"},
        headers=headers("admin_b"),
    )
    assert r2.status_code == 201, r2.text

    # دانش‌آموز در کلاس A عضو می‌شود تا شمارش بررسی شود.
    client.post(
        "/api/student/join-classroom",
        json={"join_code": class_a["join_code"]},
        headers=headers("student_a"),
    )

    resp = client.get("/api/teacher/classrooms", headers=headers("teacher_a"))
    assert resp.status_code == 200
    rows = resp.json()["classrooms"]
    assert len(rows) == 2
    by_school = {r["school_name"]: r for r in rows}
    assert by_school["مدرسه الف"]["subject"] == "geometry"
    assert by_school["مدرسه ب"]["subject"] == "physics"
    assert by_school["مدرسه الف"]["student_count"] == 1
    assert by_school["مدرسه ب"]["student_count"] == 0


# ─────────── ۳) عضویتِ دانش‌آموز با join_code ───────────
def test_student_join_classroom(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )

    school = _make_school(client, headers("admin_a"), "دبیرستان نمونه")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "تجربی الف", 11, "empirical")

    resp = client.post(
        "/api/student/join-classroom",
        json={"join_code": classroom["join_code"].lower()},
        headers=headers("student_a"),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["success"] is True
    assert body["school_name"] == "دبیرستان نمونه"
    assert body["classroom_name"] == "تجربی الف"
    assert body["grade"] == 11
    assert body["major"] == "empirical"

    db = TestingSession()
    try:
        student = db.query(User).filter(User.id == ids["student_a"]).first()
        assert student.classroom_id == classroom["id"]
        assert student.school_id == school["id"]
        assert student.grade == 11
    finally:
        db.close()

    bad = client.post(
        "/api/student/join-classroom",
        json={"join_code": "ZZZZZZ"},
        headers=headers("student_a"),
    )
    assert bad.status_code == 404


# ─────────── ۴) ایزوله‌سازیِ داده در سطحِ معلم ───────────
def test_teacher_data_isolation(env):
    client, headers = env["client"], env["headers"]

    school_a = _make_school(client, headers("admin_a"), "مدرسه الف")
    school_b = _make_school(client, headers("admin_b"), "مدرسه ب")
    class_a = _make_classroom(client, headers("admin_a"), school_a["id"], "کلاس الف", 10, "math")
    class_b = _make_classroom(client, headers("admin_b"), school_b["id"], "کلاس ب", 10, "math")

    client.post(
        f"/api/schools/{school_a['id']}/assign-teacher",
        json={"teacher_id": env["ids"]["teacher_a"], "classroom_id": class_a["id"], "subject": "math"},
        headers=headers("admin_a"),
    )
    client.post(
        f"/api/schools/{school_b['id']}/assign-teacher",
        json={"teacher_id": env["ids"]["teacher_b"], "classroom_id": class_b["id"], "subject": "math"},
        headers=headers("admin_b"),
    )

    client.post("/api/student/join-classroom", json={"join_code": class_a["join_code"]}, headers=headers("student_a"))
    client.post("/api/student/join-classroom", json={"join_code": class_b["join_code"]}, headers=headers("student_b"))

    # معلم A فقط دانش‌آموزِ کلاس A را می‌بیند.
    resp = client.get(f"/api/teacher/classrooms/{class_a['id']}/students", headers=headers("teacher_a"))
    assert resp.status_code == 200
    students = resp.json()["students"]
    assert [s["username"] for s in students] == ["student_a"]

    # معلم A به کلاس B دسترسی ندارد.
    forbidden = client.get(
        f"/api/teacher/classrooms/{class_b['id']}/students", headers=headers("teacher_a")
    )
    assert forbidden.status_code == 403

    # معلم B فقط دانش‌آموزِ کلاس B را می‌بیند.
    resp_b = client.get(f"/api/teacher/classrooms/{class_b['id']}/students", headers=headers("teacher_b"))
    assert resp_b.status_code == 200
    assert [s["username"] for s in resp_b.json()["students"]] == ["student_b"]


# ─────────── ۵) ایزوله‌سازیِ مدیر در سطحِ مدرسه ───────────
def test_school_admin_only_manages_own_school(env):
    client, headers = env["client"], env["headers"]

    school_a = _make_school(client, headers("admin_a"), "مدرسه الف")
    _make_school(client, headers("admin_b"), "مدرسه ب")

    # مدیر B نمی‌تواند برای مدرسهٔ A کلاس بسازد.
    denied_create = client.post(
        f"/api/schools/{school_a['id']}/classrooms",
        json={"name": "نفوذی", "grade": 10, "major": "math"},
        headers=headers("admin_b"),
    )
    assert denied_create.status_code == 403

    # مدیر B نمی‌تواند کلاس‌های مدرسهٔ A را ببیند.
    denied_list = client.get(f"/api/schools/{school_a['id']}/classrooms", headers=headers("admin_b"))
    assert denied_list.status_code == 403

    # هر مدیر فقط مدرسهٔ خودش را در /my می‌بیند.
    mine_a = client.get("/api/schools/my", headers=headers("admin_a")).json()["schools"]
    mine_b = client.get("/api/schools/my", headers=headers("admin_b")).json()["schools"]
    assert [s["name"] for s in mine_a] == ["مدرسه الف"]
    assert [s["name"] for s in mine_b] == ["مدرسه ب"]


# ─────── ۶) دبیرِ بدونِ کلاس باید صفر دانش‌آموز و صفر آمار ببیند ───────
def test_unassigned_teacher_sees_zero_students_and_stats(env):
    client, headers = env["client"], env["headers"]

    # داده‌ای واقعی در دیتابیس بساز: مدرسه + کلاس + دانش‌آموز + تخصیصِ teacher_a.
    school = _make_school(client, headers("admin_a"), "مدرسه الف")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "کلاس الف", 10, "math")
    client.post(
        f"/api/schools/{school['id']}/assign-teacher",
        json={"teacher_id": env["ids"]["teacher_a"], "classroom_id": classroom["id"], "subject": "math"},
        headers=headers("admin_a"),
    )
    client.post(
        "/api/student/join-classroom",
        json={"join_code": classroom["join_code"]},
        headers=headers("student_a"),
    )

    # teacher_b به هیچ کلاسی تخصیص نیافته است.
    classrooms = client.get("/api/teacher/classrooms", headers=headers("teacher_b")).json()["classrooms"]
    assert classrooms == []

    # فهرستِ دانش‌آموزان خالی است — نه کلِ دیتابیس.
    students = client.get("/api/teacher/students", headers=headers("teacher_b"))
    assert students.status_code == 200
    assert students.json()["count"] == 0
    assert students.json()["students"] == []

    # نتایج و آمار صفر است.
    results = client.get("/api/teacher/student-results", headers=headers("teacher_b"))
    assert results.status_code == 200
    body = results.json()
    assert body["count"] == 0
    assert body["students"] == []
    assert body["summary"]["students_total"] == 0
    assert body["summary"]["sessions_completed_total"] == 0
    assert body["summary"]["stable_count"] == 0
    assert body["summary"]["growing_count"] == 0
    assert body["summary"]["remedial_count"] == 0
    assert body["summary"]["insufficient_count"] == 0

    # نمای کلی هم صفر است.
    overview = client.get("/api/teacher/overview", headers=headers("teacher_b"))
    assert overview.status_code == 200
    assert overview.json()["students"] == 0
    assert overview.json()["sessions_total"] == 0
    assert overview.json()["sessions_active"] == 0

    # درخواستِ صریحِ کلاسِ تخصیص‌نیافته ۴۰۳ می‌دهد.
    forbidden = client.get(
        f"/api/teacher/student-results?classroom_id={classroom['id']}",
        headers=headers("teacher_b"),
    )
    assert forbidden.status_code == 403

    # در مقابل، دبیرِ تخصیص‌یافته فقط همان دانش‌آموزِ کلاسش را می‌بیند.
    assigned = client.get("/api/teacher/student-results", headers=headers("teacher_a"))
    assert assigned.status_code == 200
    assert assigned.json()["count"] == 1
    assert assigned.json()["summary"]["students_total"] == 1


# ─────── ۷) مدیرِ مدرسه: فهرستِ دانش‌آموزانِ کلاس و مدرسه ───────
def test_school_admin_lists_classroom_and_school_students(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )

    school = _make_school(client, headers("admin_a"), "دبیرستان نمونه")
    class_1 = _make_classroom(client, headers("admin_a"), school["id"], "کلاس ۱۰۱", 10, "math")
    class_2 = _make_classroom(client, headers("admin_a"), school["id"], "کلاس ۲۰۱", 11, "empirical")

    client.post("/api/student/join-classroom", json={"join_code": class_1["join_code"]}, headers=headers("student_a"))
    client.post("/api/student/join-classroom", json={"join_code": class_2["join_code"]}, headers=headers("student_b"))

    # یک فهم‌سنجیِ تکمیل‌شده با نمره برای دانش‌آموزِ الف ثبت می‌کنیم.
    db = TestingSession()
    try:
        db.add(
            DiagnosticAssignment(
                teacher_id=ids["teacher_a"],
                student_id=ids["student_a"],
                student_name="دانش‌آموز الف",
                subject="math",
                topic_id="t-1",
                topic_title="مبحث نمونه",
                status="completed",
                score=80.0,
            )
        )
        db.commit()
    finally:
        db.close()

    # فهرستِ دانش‌آموزانِ یک کلاس.
    resp = client.get(
        f"/api/schools/{school['id']}/classrooms/{class_1['id']}/students",
        headers=headers("admin_a"),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["count"] == 1
    row = body["students"][0]
    assert row["username"] == "student_a"
    assert row["completed_diagnostics_count"] == 1
    assert row["average_score"] == 80.0
    assert row["created_at"]

    # فهرستِ همهٔ دانش‌آموزانِ مدرسه.
    all_resp = client.get(f"/api/schools/{school['id']}/students", headers=headers("admin_a"))
    assert all_resp.status_code == 200, all_resp.text
    all_body = all_resp.json()
    assert all_body["count"] == 2
    by_user = {s["username"]: s for s in all_body["students"]}
    assert by_user["student_a"]["classroom_name"] == "کلاس ۱۰۱"
    assert by_user["student_b"]["classroom_name"] == "کلاس ۲۰۱"
    assert by_user["student_b"]["classroom_grade"] == 11

    # فیلترِ کلاس.
    filtered = client.get(
        f"/api/schools/{school['id']}/students?classroom_id={class_2['id']}",
        headers=headers("admin_a"),
    )
    assert filtered.status_code == 200
    assert [s["username"] for s in filtered.json()["students"]] == ["student_b"]

    # جست‌وجوی نام/نام‌کاربری.
    searched = client.get(
        f"/api/schools/{school['id']}/students?q=student_a",
        headers=headers("admin_a"),
    )
    assert searched.status_code == 200
    assert [s["username"] for s in searched.json()["students"]] == ["student_a"]


# ─────── ۸) مدیرِ مدرسهٔ دیگر باید ۴۰۳ بگیرد ───────
def test_school_admin_from_other_school_forbidden(env):
    client, headers = env["client"], env["headers"]

    school_a = _make_school(client, headers("admin_a"), "مدرسه الف")
    _make_school(client, headers("admin_b"), "مدرسه ب")
    class_a = _make_classroom(client, headers("admin_a"), school_a["id"], "کلاس الف", 10, "math")
    client.post("/api/student/join-classroom", json={"join_code": class_a["join_code"]}, headers=headers("student_a"))

    denied_classroom = client.get(
        f"/api/schools/{school_a['id']}/classrooms/{class_a['id']}/students",
        headers=headers("admin_b"),
    )
    assert denied_classroom.status_code == 403

    denied_school = client.get(
        f"/api/schools/{school_a['id']}/students",
        headers=headers("admin_b"),
    )
    assert denied_school.status_code == 403

    denied_delete = client.delete(
        f"/api/schools/{school_a['id']}/classrooms/{class_a['id']}/students/{env['ids']['student_a']}",
        headers=headers("admin_b"),
    )
    assert denied_delete.status_code == 403


# ─────── ۹) لغوِ عضویتِ دانش‌آموز از کلاس ───────
def test_remove_student_from_classroom(env):
    client, headers, ids, TestingSession = (
        env["client"], env["headers"], env["ids"], env["TestingSession"],
    )

    school = _make_school(client, headers("admin_a"), "دبیرستان نمونه")
    classroom = _make_classroom(client, headers("admin_a"), school["id"], "کلاس ۱۰۱", 10, "math")
    client.post("/api/student/join-classroom", json={"join_code": classroom["join_code"]}, headers=headers("student_a"))

    resp = client.delete(
        f"/api/schools/{school['id']}/classrooms/{classroom['id']}/students/{ids['student_a']}",
        headers=headers("admin_a"),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True

    db = TestingSession()
    try:
        student = db.query(User).filter(User.id == ids["student_a"]).first()
        assert student.classroom_id is None
    finally:
        db.close()

    # فهرستِ کلاس حالا خالی است.
    after = client.get(
        f"/api/schools/{school['id']}/classrooms/{classroom['id']}/students",
        headers=headers("admin_a"),
    )
    assert after.status_code == 200
    assert after.json()["count"] == 0
    assert after.json()["students"] == []

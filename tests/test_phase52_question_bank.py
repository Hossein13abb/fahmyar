"""فاز ۵۲ — بانکِ مرکزیِ سؤال و کتابخانهٔ قابلِ‌استفادهٔ مجدد.

پوشش:
  * فهرستِ بانک با فیلترهای درس/پایه/نوع/جست‌وجو.
  * ساختِ فوریِ آزمون از سؤال‌های بانک بدونِ فراخوانیِ هوش مصنوعی.
  * تجویزِ دوبارهٔ یک فهم‌سنجیِ موجود به دانش‌آموزانِ تازه.
  * عدمِ دسترسیِ دبیر به درسِ غیرِتخصصی (۴۰۳).
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.routes_auth import create_token
from main import app
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.database import Base, get_db
from models.user import User


def _question(text: str, topic_title: str) -> dict:
    return {
        "id": "q1",
        "text": text,
        "options": ["گزینهٔ ۱", "گزینهٔ ۲", "گزینهٔ ۳", "گزینهٔ ۴"],
        "correct_option_index": 0,
        "source_tag": "کنکور سراسری",
        "distractors_misconception": {
            "1": {"misconception_text": "اشتباه در مشتق‌گیری", "topic_id": "derivative", "topic_title": topic_title},
            "2": {"misconception_text": "اشتباه علامت", "topic_id": "sign", "topic_title": "تعیین علامت"},
        },
    }


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    admin_a = User(username="admin_a", password_hash="x", role="school_admin", full_name="مدیر الف")
    teacher_a = User(username="teacher_a", password_hash="x", role="teacher", full_name="معلم الف")
    teacher_b = User(username="teacher_b", password_hash="x", role="teacher", full_name="معلم ب")
    student_1 = User(username="student_1", password_hash="x", role="student", grade=10, full_name="دانش‌آموز یک")
    student_2 = User(username="student_2", password_hash="x", role="student", grade=10, full_name="دانش‌آموز دو")
    db.add_all([admin_a, teacher_a, teacher_b, student_1, student_2])
    db.commit()
    ids = {
        "admin_a": admin_a.id,
        "teacher_a": teacher_a.id,
        "teacher_b": teacher_b.id,
        "student_1": student_1.id,
        "student_2": student_2.id,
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


def _setup_school_and_classroom(env) -> tuple[str, str]:
    client = env["client"]
    admin_headers = env["headers"]("admin_a")
    resp = client.post(
        "/api/schools",
        json={"name": "دبیرستان الف", "province": "تهران", "city": "تهران", "school_type": "sampad", "gender": "girls"},
        headers=admin_headers,
    )
    assert resp.status_code == 201, resp.text
    school = resp.json()

    resp = client.post(
        f"/api/schools/{school['id']}/classrooms",
        json={"name": "دهم ریاضی", "grade": 10, "major": "math"},
        headers=admin_headers,
    )
    assert resp.status_code == 201, resp.text
    classroom = resp.json()

    resp = client.post(
        f"/api/schools/{school['id']}/assign-teacher",
        json={"classroom_id": classroom["id"], "subject": "math", "teacher_id": env["ids"]["teacher_a"]},
        headers=admin_headers,
    )
    assert resp.status_code == 201, resp.text
    return school["id"], classroom["id"]


def _seed_exam(env, headers) -> dict:
    resp = env["client"].post(
        "/api/teacher/exams",
        json={
            "title": "آزمون مشتق",
            "subject": "math",
            "grade": 10,
            "duration_minutes": 30,
            "questions": [
                _question("مشتق تابع را حساب کنید.", "تعریف مشتق"),
                {**_question("حد چپ و راست را بیابید.", "حد یک‌طرفه"), "id": "q2"},
            ],
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _seed_diagnostic(env) -> str:
    """یک فهم‌سنجیِ ۵ مرحله‌ایِ موجود را مستقیماً در پایگاه‌داده می‌سازد."""
    db = env["TestingSession"]()
    try:
        diag = TeacherDiagnostic(
            teacher_id=env["ids"]["teacher_a"],
            title="فهم‌سنجی تعریف مشتق",
            subject="math",
            grade=10,
            topic_id="derivative",
            topic_title="تعریف مشتق",
            stages_payload={
                "kind": "teacher_diagnostic_5stage",
                "stage_count": 5,
                "question_count": 1,
                "blueprint": {
                    "subject": "math",
                    "grade": 10,
                    "topic": "derivative",
                    "topic_title": "تعریف مشتق",
                    "core_propositions": ["مشتق حدِ نسبتِ تغییر است."],
                    "misconceptions": [{"text": "مشتق را با شیبِ خطِ مماس اشتباه می‌گیرد."}],
                },
                "questions": [
                    {
                        "order": 1,
                        "stage": "stage1",
                        "stage_title": "کشفِ مفهوم",
                        "text": "مشتق چیست؟",
                        "options": ["الف", "ب", "ج", "د"],
                        "correct_option_index": 0,
                    }
                ],
            },
        )
        db.add(diag)
        db.commit()
        db.refresh(diag)
        return diag.id
    finally:
        db.close()


def test_question_bank_filters(env):
    _setup_school_and_classroom(env)
    headers = env["headers"]("teacher_a")
    _seed_exam(env, headers)
    _seed_diagnostic(env)

    # همهٔ آیتم‌ها (تستی + تشخیصی)
    resp = env["client"].get("/api/teacher/question-bank", headers=headers)
    assert resp.status_code == 200, resp.text
    items = resp.json()
    assert isinstance(items, list)
    types = {item["type"] for item in items}
    assert types == {"mcq", "diagnostic"}
    assert any(item["author_teacher_name"] == "معلم الف" for item in items)

    # فیلترِ نوع = تستی
    resp = env["client"].get("/api/teacher/question-bank?type=mcq", headers=headers)
    assert resp.status_code == 200
    mcq_items = resp.json()
    assert mcq_items and all(item["type"] == "mcq" for item in mcq_items)
    assert len(mcq_items) == 2

    # فیلترِ درس
    resp = env["client"].get("/api/teacher/question-bank?subject=math", headers=headers)
    assert resp.status_code == 200
    assert len(resp.json()) == 3

    # فیلترِ پایهٔ نامرتبط
    resp = env["client"].get("/api/teacher/question-bank?grade=11", headers=headers)
    assert resp.status_code == 200
    assert resp.json() == []

    # جست‌وجوی متنی
    resp = env["client"].get("/api/teacher/question-bank?q=مشتق", headers=headers)
    assert resp.status_code == 200
    hits = resp.json()
    assert hits and all("مشتق" in (item["question_text"] + item["topic_title"]) for item in hits)

    # دبیرِ مدرسهٔ دیگر چیزی از این مدرسه نمی‌بیند
    resp = env["client"].get("/api/teacher/question-bank", headers=env["headers"]("teacher_b"))
    assert resp.status_code == 200
    assert resp.json() == []


def test_create_exam_from_bank_without_ai(env, monkeypatch):
    _setup_school_and_classroom(env)
    headers = env["headers"]("teacher_a")
    _seed_exam(env, headers)

    bank = env["client"].get("/api/teacher/question-bank?type=mcq", headers=headers).json()
    selected_ids = [item["id"] for item in bank]
    assert len(selected_ids) == 2

    # اگر مسیرِ بانک به هوش مصنوعی وابسته شود، این تست باید بشکند.
    from ai import question_generator

    def _boom(*args, **kwargs):
        raise AssertionError("نباید برای ساختِ آزمون از بانک، هوش مصنوعی صدا زده شود.")

    monkeypatch.setattr(question_generator, "generate_test_booklet", _boom)

    resp = env["client"].post(
        "/api/teacher/question-bank/create-exam-from-bank",
        json={
            "title": "آزمون سریع از بانک",
            "subject": "math",
            "grade": 10,
            "duration_minutes": 20,
            "selected_question_ids": selected_ids,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    exam = resp.json()
    assert exam["question_count"] == 2
    assert exam["title"] == "آزمون سریع از بانک"
    assert [q["text"] for q in exam["questions"]] == [
        "مشتق تابع را حساب کنید.",
        "حد چپ و راست را بیابید.",
    ]


def test_clone_diagnostic_to_students(env):
    _setup_school_and_classroom(env)
    headers = env["headers"]("teacher_a")
    diag_id = _seed_diagnostic(env)

    resp = env["client"].post(
        "/api/teacher/question-bank/clone-diagnostic",
        json={
            "diagnostic_id": diag_id,
            "target_student_ids": [env["ids"]["student_1"], env["ids"]["student_2"]],
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    payload = resp.json()
    assert payload["assignment_count"] == 2
    assert len(payload["assignment_ids"]) == 2

    db = env["TestingSession"]()
    try:
        rows = db.query(DiagnosticAssignment).filter(
            DiagnosticAssignment.teacher_diagnostic_id == diag_id
        ).all()
        assert len(rows) == 2
        assert all(row.subject == "math" and row.status == "pending" for row in rows)
    finally:
        db.close()


def test_unauthorized_subject_access(env):
    _setup_school_and_classroom(env)
    headers = env["headers"]("teacher_a")

    resp = env["client"].get("/api/teacher/question-bank?subject=physics", headers=headers)
    assert resp.status_code == 403
    assert "درس تخصصی" in resp.json()["detail"]

    resp = env["client"].post(
        "/api/teacher/question-bank/create-exam-from-bank",
        json={
            "title": "آزمون فیزیک",
            "subject": "physics",
            "grade": 10,
            "duration_minutes": 20,
            "selected_question_ids": ["mcq:does-not-matter:q1"],
        },
        headers=headers,
    )
    assert resp.status_code == 403

"""فاز ۴۲ — سامانهٔ تکلیفِ فهم‌سنجیِ معلم.

پوشش:
  * ساخت/فهرستِ تکلیف برای معلم (و جداسازیِ معلم‌ها از هم)
  * نمای دانش‌آموز (در انتظار / انجام‌شده)
  * اتصالِ دستیِ جلسه به تکلیف + اعتبارسنجیِ مالکیت و دانش‌آموز
  * بسته‌شدنِ خودکارِ تکلیف هنگامِ ثبتِ نتیجهٔ آزمون
"""
from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.routes_assignments import complete_assignments_for_session
from api.routes_auth import create_token
from main import app
from models.assignment import DiagnosticAssignment
from models.concept import Concept
from models.database import Base, get_db
from models.question import AssessmentSession
from models.user import User


@pytest.fixture()
def env():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    teacher = User(username="t1", password_hash="x", role="teacher", full_name="معلم یک")
    other_teacher = User(username="t2", password_hash="x", role="teacher", full_name="معلم دو")
    student = User(username="s1", password_hash="x", role="student", grade=11, full_name="دانش‌آموز یک")
    other_student = User(username="s2", password_hash="x", role="student", grade=10)
    db.add_all([teacher, other_teacher, student, other_student])
    db.flush()
    concept = Concept(subject="geometry", grade=11, topic="geom11-c2", name="قضیهٔ تالس")
    db.add(concept)
    db.flush()
    session = AssessmentSession(student_id=student.id, trigger_type="topic_selection", concept_id=concept.id, status="completed")
    db.add(session)
    db.commit()
    ids = {
        "teacher": teacher.id,
        "other_teacher": other_teacher.id,
        "student": student.id,
        "other_student": other_student.id,
        "concept": concept.id,
        "session": session.id,
    }
    db.close()

    def _override():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override
    client = TestClient(app)  # بدونِ context manager ⇒ lifespan/دیتابیسِ واقعی اجرا نمی‌شود

    def headers(role_key: str) -> dict:
        user = User(id=ids[role_key], username=role_key, password_hash="x", role="teacher" if "teacher" in role_key else "student")
        return {"Authorization": f"Bearer {create_token(user)}"}

    yield {"client": client, "ids": ids, "headers": headers, "TestingSession": TestingSession}
    app.dependency_overrides.clear()


def _payload(env, **over):
    base = {
        "student_id": env["ids"]["student"],
        "subject": "هندسه",
        "grade": 11,
        "topic_id": "geom11-c2",
        "topic_title": "قضیهٔ تالس و زاویهٔ محاطی",
        "concept_id": env["ids"]["concept"],
        "note": "قبل از کلاسِ پنجشنبه",
    }
    base.update(over)
    return base


def test_create_assignment_persists_and_returns(env):
    r = env["client"].post("/api/teacher/assignments", json=_payload(env), headers=env["headers"]("teacher"))
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["status"] == "pending"
    assert data["teacher_id"] == env["ids"]["teacher"]
    assert data["student_name"] == "دانش‌آموز یک"
    assert data["topic_title"].startswith("قضیهٔ تالس")
    assert len(data["id"]) == 36


def test_create_assignment_rejects_unknown_student(env):
    r = env["client"].post(
        "/api/teacher/assignments", json=_payload(env, student_id=9999), headers=env["headers"]("teacher")
    )
    assert r.status_code == 404


def test_teacher_list_is_scoped_and_sorted(env):
    client, h = env["client"], env["headers"]
    client.post("/api/teacher/assignments", json=_payload(env, topic_title="اول"), headers=h("teacher"))
    client.post("/api/teacher/assignments", json=_payload(env, topic_title="دوم"), headers=h("teacher"))
    # تکلیفِ معلمِ دیگر نباید بیاید
    db = env["TestingSession"]()
    db.add(
        DiagnosticAssignment(
            teacher_id=env["ids"]["other_teacher"],
            student_id=env["ids"]["student"],
            student_name="x",
            topic_title="مالِ معلم دیگر",
            created_at=datetime.utcnow(),
        )
    )
    db.commit()

    r = client.get("/api/teacher/assignments", headers=h("teacher"))
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 2
    titles = [a["topic_title"] for a in body["assignments"]]
    assert "مالِ معلم دیگر" not in titles
    # مرتب‌سازی نزولی بر اساس created_at
    stamps = [a["created_at"] for a in body["assignments"]]
    assert stamps == sorted(stamps, reverse=True)


def test_student_view_splits_pending_and_completed(env):
    client, h = env["client"], env["headers"]
    created = client.post(
        "/api/teacher/assignments", json=_payload(env), headers=h("teacher")
    ).json()

    r = client.get("/api/student/assigned-diagnostics", headers=h("student"))
    assert r.status_code == 200
    body = r.json()
    assert body["pending_count"] == 1 and body["completed_count"] == 0
    assert body["pending"][0]["id"] == created["id"]
    assert "teacher_id" not in body["pending"][0]

    # دانش‌آموزِ دیگر چیزی نمی‌بیند
    other = client.get("/api/student/assigned-diagnostics", headers=h("other_student")).json()
    assert other["count"] == 0


def test_link_session_marks_completed_and_validates(env):
    client, h, ids = env["client"], env["headers"], env["ids"]
    created = client.post("/api/teacher/assignments", json=_payload(env), headers=h("teacher")).json()

    # معلمِ دیگر نباید بتواند وصل کند
    forbidden = client.post(
        f"/api/assignments/{created['id']}/link-session",
        json={"session_id": ids["session"]},
        headers=h("other_teacher"),
    )
    assert forbidden.status_code == 403

    ok = client.post(
        f"/api/assignments/{created['id']}/link-session",
        json={"session_id": ids["session"]},
        headers=h("teacher"),
    )
    assert ok.status_code == 200, ok.text
    data = ok.json()
    assert data["status"] == "completed"
    assert data["session_id"] == ids["session"]
    assert data["completed_at"]

    again = client.post(
        f"/api/assignments/{created['id']}/link-session",
        json={"session_id": ids["session"]},
        headers=h("teacher"),
    )
    assert again.status_code == 200 and again.json()["status"] == "completed"


def test_link_session_rejects_foreign_session(env):
    client, h, ids = env["client"], env["headers"], env["ids"]
    db = env["TestingSession"]()
    foreign = AssessmentSession(student_id=ids["other_student"], trigger_type="topic_selection", status="completed")
    db.add(foreign)
    db.commit()
    foreign_id = foreign.id
    db.close()

    created = client.post("/api/teacher/assignments", json=_payload(env), headers=h("teacher")).json()
    r = client.post(
        f"/api/assignments/{created['id']}/link-session",
        json={"session_id": foreign_id},
        headers=h("teacher"),
    )
    assert r.status_code == 422


def test_completion_hook_closes_assignment_from_session_payload(env):
    client, h, ids = env["client"], env["headers"], env["ids"]
    created = client.post("/api/teacher/assignments", json=_payload(env), headers=h("teacher")).json()

    db = env["TestingSession"]()
    session = db.query(AssessmentSession).filter(AssessmentSession.id == ids["session"]).first()
    session.current_hypotheses = [{"type": "assignment", "assignment_id": created["id"]}]
    db.commit()

    closed = complete_assignments_for_session(db, session)
    db.commit()
    assert closed == 1

    row = db.query(DiagnosticAssignment).filter(DiagnosticAssignment.id == created["id"]).first()
    assert row.status == "completed"
    assert row.session_id == ids["session"]
    assert row.completed_at is not None
    db.close()


def test_persist_analysis_preserves_assignment_marker(env):
    """ثبتِ نتیجه، نشانگرِ تکلیف را از current_hypotheses پاک نکند."""
    from api.routes_assessment import _persist_analysis

    db = env["TestingSession"]()
    session = db.query(AssessmentSession).filter(AssessmentSession.id == env["ids"]["session"]).first()
    session.current_hypotheses = [{"type": "assignment", "assignment_id": "asg-123"}]
    _persist_analysis(session, {"per_question": []}, [], {}, "completed")
    assert any(h.get("type") == "assignment" and h.get("assignment_id") == "asg-123" for h in session.current_hypotheses)
    db.close()

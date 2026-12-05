"""فاز ۴۳ — قالبِ تشخیصیِ مشترکِ معلم و توزیعِ کلاسی.

پوشش:
  * تولیدِ یک‌بارهٔ ۱۰ سؤال و ساختِ تکلیف برای چند دانش‌آموز
  * آمارِ تجمیعی (تخصیص/تکمیل/میانگین) و نتایجِ کلاسی
  * نمای دانش‌آموز همراه با stages_payloadِ پاک‌سازی‌شده
  * ثبتِ نتیجه توسط دانش‌آموز (score/tier/session) و اعتبارسنجیِ مالکیت
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import ai.question_generator as qg
from api.routes_auth import create_token
from main import app
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.concept import Concept
from models.database import Base, get_db
from models.question import AssessmentSession, Question
from models.user import User

TYPES = [
    "philosophy", "philosophy", "mask_mcq", "mask_mcq", "perturbation",
    "perturbation", "debugging", "debugging", "feynman_synthesis", "feynman_synthesis",
]


def _fake_questions(concept_id: int) -> list[Question]:
    out = []
    for order, exam_type in enumerate(TYPES, 1):
        rubric = {
            "stage": (order - 1) // 2 + 1,
            "stage_slot": (order - 1) % 2 + 1,
            "stage_title": "بررسی مفهوم",
            "expected_logic": "منطقِ درست",
        }
        if exam_type == "mask_mcq":
            rubric["options"] = ["گزینهٔ ۱", "گزینهٔ ۲", "گزینهٔ ۳", "گزینهٔ ۴"]
            rubric["correct_option_index"] = 1
        if exam_type == "feynman_synthesis":
            rubric["forbidden_words"] = ["فرمول", "رابطه جبری", "محاسبه عددی", "نام قضیه"]
        out.append(
            Question(
                concept_id=concept_id,
                text=f"سؤالِ شمارهٔ {order} دربارهٔ زاویهٔ محاطی",
                question_type=exam_type,
                difficulty="medium",
                cognitive_type="conceptual",
                rubric=rubric,
                mapped_propositions=["گزارهٔ ۱"],
                mapped_misconceptions=[],
            )
        )
    return out


@pytest.fixture()
def env(monkeypatch):
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    teacher = User(username="t1", password_hash="x", role="teacher", full_name="معلم یک", subject="geometry")
    other_teacher = User(username="t2", password_hash="x", role="teacher", full_name="معلم دو", subject="biology")
    s1 = User(username="s1", password_hash="x", role="student", grade=11, full_name="سارا")
    s2 = User(username="s2", password_hash="x", role="student", grade=11, full_name="امیر")
    s3 = User(username="s3", password_hash="x", role="student", grade=10, full_name="نیما")
    db.add_all([teacher, other_teacher, s1, s2, s3])
    db.flush()
    concept = Concept(subject="geometry", grade=11, topic="geom11-c2", name="قضیهٔ تالس")
    db.add(concept)
    db.flush()
    session = AssessmentSession(
        student_id=s1.id, trigger_type="topic_selection", concept_id=concept.id, status="completed"
    )
    db.add(session)
    db.commit()
    ids = {
        "teacher": teacher.id,
        "other_teacher": other_teacher.id,
        "s1": s1.id,
        "s2": s2.id,
        "s3": s3.id,
        "concept": concept.id,
        "session": session.id,
    }
    db.close()

    async def _fake_generate(concept_obj, wrong_answer=None):
        return _fake_questions(concept_obj.id), "fake-model", 0.0

    monkeypatch.setattr(qg, "generate_test_booklet", _fake_generate)

    def _override():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override
    client = TestClient(app)

    def headers(who: str) -> dict:
        role = "teacher" if "teacher" in who else "student"
        user = User(id=ids[who], username=who, password_hash="x", role=role)
        return {"Authorization": f"Bearer {create_token(user)}"}

    yield {"client": client, "ids": ids, "headers": headers, "TestingSession": TestingSession}
    app.dependency_overrides.clear()


def _gen_body(env, **over):
    base = {
        "subject": "geometry",
        "grade": 11,
        "topic_id": "geom11-c2",
        "topic_title": "قضیهٔ تالس",
        "title": "فهم‌سنجی کلاس یازدهم",
        "target_student_ids": [env["ids"]["s1"], env["ids"]["s2"]],
    }
    base.update(over)
    return base


def test_generate_and_assign_creates_one_template_and_n_assignments(env):
    c, h = env["client"], env["headers"]
    r = c.post("/api/teacher/diagnostics/generate-and-assign", json=_gen_body(env), headers=h("teacher"))
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["assignment_count"] == 2
    assert data["diagnostic"]["question_count"] == 10
    assert len(data["diagnostic"]["id"]) == 36

    db = env["TestingSession"]()
    diag = db.query(TeacherDiagnostic).first()
    assert diag is not None and diag.teacher_id == env["ids"]["teacher"]
    qs = diag.stages_payload["questions"]
    assert len(qs) == 10
    assert qs[2]["options"] and qs[2]["correct_option_index"] == 1
    assert diag.stages_payload["blueprint"]["topic"] == "geom11-c2"

    rows = db.query(DiagnosticAssignment).all()
    assert len(rows) == 2
    assert {r.status for r in rows} == {"pending"}
    assert {r.teacher_diagnostic_id for r in rows} == {diag.id}
    assert all(r.teacher_id == env["ids"]["teacher"] for r in rows)
    db.close()


def test_generate_and_assign_dedupes_targets_and_rejects_unknown(env):
    c, h = env["client"], env["headers"]
    dup = c.post(
        "/api/teacher/diagnostics/generate-and-assign",
        json=_gen_body(env, target_student_ids=[env["ids"]["s1"], env["ids"]["s1"]]),
        headers=h("teacher"),
    )
    assert dup.status_code == 201 and dup.json()["assignment_count"] == 1

    bad = c.post(
        "/api/teacher/diagnostics/generate-and-assign",
        json=_gen_body(env, target_student_ids=[9999]),
        headers=h("teacher"),
    )
    assert bad.status_code == 404


def test_diagnostics_list_has_aggregate_stats(env):
    c, h = env["client"], env["headers"]
    created = c.post(
        "/api/teacher/diagnostics/generate-and-assign", json=_gen_body(env), headers=h("teacher")
    ).json()
    diag_id = created["diagnostic"]["id"]

    listing = c.get("/api/teacher/diagnostics", headers=h("teacher")).json()
    assert listing["count"] == 1
    stats = listing["diagnostics"][0]["stats"]
    assert stats == {
        "total_assigned": 2,
        "pending_count": 2,
        "in_progress_count": 0,
        "completed_count": 0,
        "average_score": None,
    }

    # دانش‌آموز اول تکلیفش را کامل می‌کند
    assignment_id = created["assignment_ids"][0]
    done = c.post(
        f"/api/student/assigned-diagnostics/{assignment_id}/complete",
        json={"session_id": env["ids"]["session"], "score": 82.5, "tier": "growing"},
        headers=h("s1"),
    )
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "completed"

    stats2 = c.get("/api/teacher/diagnostics", headers=h("teacher")).json()["diagnostics"][0]["stats"]
    assert stats2["completed_count"] == 1
    assert stats2["average_score"] == 82.5

    results = c.get(f"/api/teacher/diagnostics/{diag_id}/results", headers=h("teacher")).json()
    assert results["summary"]["completed_count"] == 1
    assert results["summary"]["tier_distribution"] == {"growing": 1}
    assert len(results["results"]) == 2

    # معلمِ دیگر نه فهرست را می‌بیند، نه نتایج را
    assert c.get("/api/teacher/diagnostics", headers=h("other_teacher")).json()["count"] == 0
    assert c.get(f"/api/teacher/diagnostics/{diag_id}/results", headers=h("other_teacher")).status_code == 403


def test_student_view_returns_sanitized_stages_payload(env):
    c, h = env["client"], env["headers"]
    c.post("/api/teacher/diagnostics/generate-and-assign", json=_gen_body(env), headers=h("teacher"))

    body = c.get("/api/student/assigned-diagnostics", headers=h("s2")).json()
    assert body["pending_count"] == 1
    item = body["pending"][0]
    assert item["diagnostic_title"] == "فهم‌سنجی کلاس یازدهم"
    payload = item["stages_payload"]
    assert payload["question_count"] == 10
    first_mcq = next(q for q in payload["questions"] if q["exam_type"] == "mask_mcq")
    assert "correct_option_index" not in first_mcq
    assert "rubric" not in first_mcq
    assert "expected_logic" not in first_mcq
    assert len(first_mcq["options"]) == 4

    # دانش‌آموزِ بدونِ تکلیف چیزی نمی‌بیند
    assert c.get("/api/student/assigned-diagnostics", headers=h("s3")).json()["count"] == 0


def test_complete_assignment_validates_owner_and_session(env):
    c, h, ids = env["client"], env["headers"], env["ids"]
    created = c.post(
        "/api/teacher/diagnostics/generate-and-assign", json=_gen_body(env), headers=h("teacher")
    ).json()
    assignment_id = created["assignment_ids"][0]

    # دانش‌آموزِ دیگر
    other = c.post(
        f"/api/student/assigned-diagnostics/{assignment_id}/complete",
        json={"score": 50},
        headers=h("s2"),
    )
    assert other.status_code == 403

    # معلم نمی‌تواند از مسیر دانش‌آموز ثبت کند
    assert (
        c.post(
            f"/api/student/assigned-diagnostics/{assignment_id}/complete",
            json={"score": 50},
            headers=h("teacher"),
        ).status_code
        == 403
    )

    # جلسهٔ متعلق به دانش‌آموزِ دیگر
    db = env["TestingSession"]()
    foreign = AssessmentSession(student_id=ids["s2"], trigger_type="topic_selection", status="completed")
    db.add(foreign)
    db.commit()
    foreign_id = foreign.id
    db.close()
    assert (
        c.post(
            f"/api/student/assigned-diagnostics/{assignment_id}/complete",
            json={"session_id": foreign_id},
            headers=h("s1"),
        ).status_code
        == 403
    )

    ok = c.post(
        f"/api/student/assigned-diagnostics/{assignment_id}/complete",
        json={"session_id": ids["session"], "score": 91, "tier": "stable"},
        headers=h("s1"),
    )
    assert ok.status_code == 200
    data = ok.json()
    assert data["status"] == "completed" and data["score"] == 91 and data["tier"] == "stable"
    assert data["completed_at"]

    again = c.post(
        f"/api/student/assigned-diagnostics/{assignment_id}/complete",
        json={},
        headers=h("s1"),
    )
    assert again.status_code == 200 and again.json()["status"] == "completed"


def test_start_endpoint_builds_session_from_saved_payload(env):
    """شروعِ آزمون باید از الگوی ذخیره‌شده باشد، نه تولیدِ دوباره با مدل."""
    c, h = env["client"], env["headers"]
    created = c.post(
        "/api/teacher/diagnostics/generate-and-assign", json=_gen_body(env), headers=h("teacher")
    ).json()
    assignment_id = created["assignment_ids"][0]

    r = c.post(f"/api/student/assigned-diagnostics/{assignment_id}/start", headers=h("s1"))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["resumed"] is False
    assert len(data["questions"]) == 10
    assert data["assignment"]["status"] == "in_progress"
    assert data["assignment"]["teacher_name"] == "معلم یک"
    first_mcq = next(q for q in data["questions"] if q["question_type"] == "mask_mcq")
    assert len(first_mcq["options"]) == 4
    assert "correct_option_index" not in first_mcq

    # بار دوم = ادامهٔ همان جلسه
    again = c.post(f"/api/student/assigned-diagnostics/{assignment_id}/start", headers=h("s1"))
    assert again.status_code == 200
    assert again.json()["resumed"] is True
    assert again.json()["session_id"] == data["session_id"]

    # دانش‌آموزِ دیگر نمی‌تواند
    assert c.post(f"/api/student/assigned-diagnostics/{assignment_id}/start", headers=h("s2")).status_code == 403


# ─────────────── قفلِ درسِ تخصصی در تجویزِ فهم‌سنجی ───────────────

def test_teacher_can_assign_diagnostic_for_authorized_subject(env):
    """معلمِ هندسه برای درسِ تخصصیِ خودش (geometry) با موفقیت تجویز می‌کند."""
    c, h = env["client"], env["headers"]
    r = c.post(
        "/api/teacher/diagnostics/generate-and-assign",
        json=_gen_body(env, subject="geometry"),
        headers=h("teacher"),
    )
    assert r.status_code == 201, r.text
    assert r.json()["assignment_count"] == 2


def test_teacher_cannot_assign_diagnostic_for_unauthorized_subject(env):
    """معلمِ هندسه نمی‌تواند برای درسِ زیست‌شناسی (biology) فهم‌سنجی تجویز کند."""
    c, h = env["client"], env["headers"]
    r = c.post(
        "/api/teacher/diagnostics/generate-and-assign",
        json=_gen_body(env, subject="biology"),
        headers=h("teacher"),
    )
    assert r.status_code == 403, r.text
    assert "درس تخصصی" in r.json()["detail"]

    db = env["TestingSession"]()
    assert db.query(TeacherDiagnostic).count() == 0
    db.close()

"""فاز ۴۴ — آزمون تستیِ آنلاین: ساخت، امنیت، تصحیح و تجویزِ یک‌کلیکی.

پوشش:
  * تولیدِ پیش‌نویسِ AI با دام برای هر گزینهٔ نادرست (حتی اگر مدل جا انداخته باشد)
  * ذخیرهٔ آزمون و فهرستِ معلم با آمار
  * نمای دانش‌آموز بدونِ کلیدِ پاسخ و بدونِ نقشهٔ دام‌ها
  * تصحیحِ خودکار + استخراجِ بدفهمی‌ها از گزینه‌های نادرست
  * تجمیعِ دام‌ها در سطحِ کلاس و تجویزِ یک‌کلیکیِ زنجیرهٔ ۵ مرحله‌ای
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import ai.question_generator as qg
import api.routes_exams as rx
from api.routes_auth import create_token
from main import app
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.database import Base, get_db
from models.exam import Exam, ExamSubmission
from models.question import Question
from models.user import User

TYPES = [
    "philosophy", "philosophy", "mask_mcq", "mask_mcq", "perturbation",
    "perturbation", "debugging", "debugging", "feynman_synthesis", "feynman_synthesis",
]


def _draft_questions() -> list[dict]:
    return [
        {
            "id": "q1",
            "text": "در دایره، اندازهٔ زاویهٔ محاطی مقابل قطر چند درجه است؟",
            "options": ["۴۵", "۹۰", "۱۸۰", "۳۶۰"],
            "correct_option_index": 1,
            "distractors_misconception": {
                "0": {"misconception_text": "نصف بودن زاویهٔ مرکزی را با محاطی جابه‌جا می‌کند", "topic_id": "angle_relation", "topic_title": "رابطهٔ زاویهٔ مرکزی و محاطی"},
                "2": {"misconception_text": "زاویهٔ محاطی را با زاویهٔ نیم‌صفحه یکی می‌گیرد", "topic_id": "straight_angle", "topic_title": "زاویهٔ نیم‌صفحه"},
                "3": {"misconception_text": "مجموع زوایای دایره را به یک زاویه نسبت می‌دهد", "topic_id": "circle_sum", "topic_title": "جمع زوایای مرکزی"},
            },
        },
        {
            "id": "q2",
            "text": "اگر وتر به قطر تبدیل شود، زاویهٔ مقابل آن چه می‌شود؟",
            "options": ["۹۰", "۶۰", "۴۵", "۰"],
            "correct_option_index": 0,
            "distractors_misconception": {
                "1": {"misconception_text": "تبدیلِ وتر به قطر را با مثلث متساوی‌الاضلاع اشتباه می‌گیرد", "topic_id": "triangle_type", "topic_title": "نوع مثلث"},
                "2": {"misconception_text": "زاویهٔ محاطی مقابل قطر را ۴۵ می‌داند", "topic_id": "diagonal_angle", "topic_title": "زاویهٔ مقابل قطر"},
                "3": {"misconception_text": "فرض می‌کند قطر روی محیط می‌افتد", "topic_id": "point_on_circle", "topic_title": "نقطه روی دایره"},
            },
        },
    ]


@pytest.fixture()
def env(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    db = TestingSession()
    teacher = User(username="t1", password_hash="x", role="teacher", full_name="معلم یک")
    other_teacher = User(username="t2", password_hash="x", role="teacher", full_name="معلم دو")
    s1 = User(username="s1", password_hash="x", role="student", grade=11, full_name="سارا")
    s2 = User(username="s2", password_hash="x", role="student", grade=11, full_name="امیر")
    s3 = User(username="s3", password_hash="x", role="student", grade=11, full_name="رضا")
    db.add_all([teacher, other_teacher, s1, s2, s3])
    db.commit()
    ids = {
        "teacher": teacher.id,
        "other_teacher": other_teacher.id,
        "s1": s1.id,
        "s2": s2.id,
        "s3": s3.id,
    }
    db.close()

    async def _fake_generate(concept, wrong_answer=None):
        rows = []
        for order, exam_type in enumerate(TYPES, 1):
            rows.append(
                Question(
                    concept_id=concept.id,
                    text=f"سؤال {order}",
                    question_type=exam_type,
                    rubric={"stage": (order - 1) // 2 + 1, "options": ["a", "b", "c", "d"] if exam_type == "mask_mcq" else None},
                )
            )
        return rows, "fake-model", 0.0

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


def _create_exam(client, headers) -> dict:
    payload = {
        "title": "آزمون تستی دایره — یازدهم",
        "subject": "geometry",
        "grade": 11,
        "duration_minutes": 20,
        "questions": _draft_questions(),
    }
    r = client.post("/api/teacher/exams", json=payload, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_ai_draft_normalizes_every_wrong_option(env, monkeypatch):
    """اگر مدل برای یک گزینه دام نداده باشد، نرمال‌ساز آن را با عنوان مبحث پر می‌کند."""
    raw = {"questions": [{
        "text": "سؤال تستی دربارهٔ دامنه",
        "options": ["۱", "۲", "۳", "۴"],
        "correct_option_index": 2,
        "distractors_misconception": {"0": {"misconception_text": "دام صفر", "topic_id": "t0", "topic_title": "موضوع صفر"}},
    }]}

    class _Resp:
        text = json.dumps(raw, ensure_ascii=False)
        model_name = "fake"
        total_cost_usd = 0.0

    class _Router:
        async def generate(self, *a, **k):
            return _Resp()

    monkeypatch.setattr(rx, "get_router", lambda: _Router())
    r = env["client"].post(
        "/api/teacher/exams/generate-ai-draft",
        json={"subject": "geometry", "grade": 11, "topic_id": "radical_domain", "topic_title": "دامنهٔ توابع رادیکالی", "question_count": 3},
        headers=env["headers"]("teacher"),
    )
    assert r.status_code == 200, r.text
    q = r.json()["questions"][0]
    assert q["correct_option_index"] == 2
    assert set(q["distractors_misconception"].keys()) == {"0", "1", "3"}
    for trap in q["distractors_misconception"].values():
        assert trap["misconception_text"] and trap["topic_id"] and trap["topic_title"]


def test_create_and_list_exams_with_stats(env):
    c, h = env["client"], env["headers"]
    exam = _create_exam(c, h("teacher"))
    assert exam["question_count"] == 2
    listing = c.get("/api/teacher/exams", headers=h("teacher")).json()
    assert listing["count"] == 1
    assert listing["exams"][0]["stats"] == {"submission_count": 0, "average_score": None}
    # معلمِ دیگر نمی‌بیند
    assert c.get("/api/teacher/exams", headers=h("other_teacher")).json()["count"] == 0
    assert c.get(f"/api/teacher/exams/{exam['id']}", headers=h("other_teacher")).status_code == 403


def test_student_fetch_strips_answers_and_traps(env):
    c, h = env["client"], env["headers"]
    exam = _create_exam(c, h("teacher"))
    student_view = c.get(f"/api/exams/{exam['id']}", headers=h("s1"))
    assert student_view.status_code == 200
    payload = student_view.json()
    assert "correct_option_index" not in payload["questions"][0]
    assert "distractors_misconception" not in payload["questions"][0]
    assert len(payload["questions"][0]["options"]) == 4
    assert payload["question_count"] == 2

    listing = c.get("/api/exams", headers=h("s1")).json()
    assert listing["count"] == 1 and "questions" not in listing["exams"][0]


def test_submit_scores_and_detects_misconceptions(env):
    c, h, ids = env["client"], env["headers"], env["ids"]
    exam = _create_exam(c, h("teacher"))
    r = c.post(
        f"/api/exams/{exam['id']}/submit",
        json={"answers": {"q1": 0, "q2": 0}},
        headers=h("s1"),
    )
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["total_questions"] == 2
    assert data["correct_count"] == 1
    assert data["score"] == 50.0
    assert len(data["detected_misconceptions"]) == 1
    trap = data["detected_misconceptions"][0]
    assert trap["question_id"] == "q1" and trap["topic_id"] == "angle_relation"

    # معلم نمی‌تواند پاسخ‌نامه بفرستد
    assert c.post(f"/api/exams/{exam['id']}/submit", json={"answers": {}}, headers=h("teacher")).status_code == 403


def test_recommendations_aggregate_and_apply_prescription(env):
    c, h, ids = env["client"], env["headers"], env["ids"]
    exam = _create_exam(c, h("teacher"))
    # دو دانش‌آموز همان دام را می‌زنند
    for who in ("s1", "s2"):
        c.post(f"/api/exams/{exam['id']}/submit", json={"answers": {"q1": 0, "q2": 0}}, headers=h(who))
    c.post(f"/api/exams/{exam['id']}/submit", json={"answers": {"q1": 1, "q2": 0}}, headers=h("s3"))

    recs = c.get(f"/api/teacher/exams/{exam['id']}/prescription-recommendations", headers=h("teacher")).json()
    top = recs["recommendations"][0]
    assert top["topic_id"] == "angle_relation"
    assert top["student_count"] == 2
    assert {s["student_name"] for s in top["affected_students"]} == {"سارا", "امیر"}

    applied = c.post(
        f"/api/teacher/exams/{exam['id']}/apply-prescription",
        json={"topic_id": top["topic_id"], "topic_title": top["topic_title"], "student_ids": [ids["s1"], ids["s2"]]},
        headers=h("teacher"),
    )
    assert applied.status_code == 201, applied.text
    body = applied.json()
    assert body["assignment_count"] == 2
    assert body["diagnostic"]["question_count"] == 10

    db = env["TestingSession"]()
    assert db.query(TeacherDiagnostic).count() == 1
    assert db.query(DiagnosticAssignment).count() == 2
    assert db.query(ExamSubmission).count() == 3
    db.close()


def test_submissions_view_for_teacher(env):
    c, h = env["client"], env["headers"]
    exam = _create_exam(c, h("teacher"))
    c.post(f"/api/exams/{exam['id']}/submit", json={"answers": {"q1": 1, "q2": 0}}, headers=h("s1"))
    subs = c.get(f"/api/teacher/exams/{exam['id']}/submissions", headers=h("teacher")).json()
    assert subs["count"] == 1
    assert subs["submissions"][0]["score"] == 100.0

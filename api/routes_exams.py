"""آزمون تستیِ آنلاین معلم: تولیدِ دام‌محور، تصحیحِ خودکار و تجویزِ جبرانی.

تفکیکِ مسئولیت:
  * این ماژول آزمونِ چهارگزینه‌ای می‌سازد (با تایمر) — سنجشِ عملکرد.
  * تشخیصِ **فهم** کارِ زنجیرهٔ ۵ مرحله‌ای است؛ به همین دلیل هر دامِ تستی به
    یک «تجویز» تبدیل می‌شود که همان زنجیره را برای دانش‌آموزانِ درگیر می‌سازد.
"""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from api.routes_auth import get_current_user, require_roles
from api.routes_assignments import create_diagnostic_and_assign
from ai.json_sanitize import extract_json_object_resilient
from ai.model_abstraction import get_router
from ai.prompt_safe import fill
from models.database import get_db
from models.exam import Exam, ExamSubmission
from models.user import User

router = APIRouter(prefix="/api", tags=["exams"])


# ─────────────────────────── اسکیماها ───────────────────────────
class GenerateDraftIn(BaseModel):
    subject: str = Field(min_length=1, max_length=64)
    grade: int = Field(ge=10, le=12)
    topic_id: str = Field(default="", max_length=64)
    topic_title: str = Field(min_length=2, max_length=300)
    question_count: int = Field(default=3, ge=1, le=10)


class DraftQuestion(BaseModel):
    id: str = Field(default="", max_length=40)
    text: str = Field(min_length=5, max_length=4000)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_option_index: int = Field(ge=0, le=3)
    distractors_misconception: dict[str, dict[str, str]] = Field(default_factory=dict)


class CreateExamIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    subject: str = Field(min_length=1, max_length=64)
    grade: int = Field(ge=10, le=12)
    duration_minutes: int = Field(default=30, ge=1, le=180)
    questions: list[DraftQuestion] = Field(min_length=1, max_length=50)


class SubmitExamIn(BaseModel):
    answers: dict[str, int] = Field(default_factory=dict)


class ApplyPrescriptionIn(BaseModel):
    topic_id: str = Field(min_length=1, max_length=120)
    topic_title: str = Field(min_length=2, max_length=300)
    student_ids: list[int] = Field(min_length=1, max_length=200)


# ─────────────────────── کمک‌تابع‌های تولید ───────────────────────
_AI_PROMPT = r"""شما «طراحِ ارشدِ آزمونِ تستیِ مفهومی» برای کتاب‌های درسیِ ایران (استاندارد ۱۴۰۵) هستید.
برای مبحث «{topic}» از درس «{subject}» پایهٔ {grade}، دقیقاً {count} سؤالِ چهارگزینه‌ای بسازید که
هر گزینهٔ نادرستش یک «دامِ مفهومی» مشخص داشته باشد.

قواعد قطعی:
۱. هر سؤال چهار گزینه دارد و دقیقاً یک گزینه درست است. اعداد را فارسی بنویسید.
۲. هر فرمول/نماد داخل `$ ... $` باشد؛ در JSON بک‌اسلش‌ها را دوگانه بنویسید (`\\frac`).
۳. برای **هر گزینهٔ نادرست** یک کلید در distractors_misconception بنویسید (کلید = شمارهٔ
   صفرمبنای همان گزینه) با این سه فیلد الزامی:
   - misconception_text: جملهٔ کوتاهِ دقیقی که نشان می‌دهد دانش‌آموز با انتخابِ این گزینه چه چیزی را اشتباه فهمیده است.
   - topic_id: اسلاگِ انگلیسیِ کوتاهِ همان بدفهمی (مثلاً sign_table).
   - topic_title: عنوانِ فارسیِ همان بدفهمی (مثلاً تعیین علامت).
۴. دام‌ها باید واقعی و آموزشی باشند (خطای رایجِ دانش‌آموز)، نه گزینهٔ شانسی.
۵. خروجی فقط JSON معتبر؛ بدون Markdown و بدون متن اضافه.

ساختار:
{"questions": [
  {"text": "متن کامل سؤال",
   "options": ["گزینهٔ ۱", "گزینهٔ ۲", "گزینهٔ ۳", "گزینهٔ ۴"],
   "correct_option_index": 0,
   "distractors_misconception": {
     "1": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."},
     "2": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."},
     "3": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."}
   }}
]}
"""


def _normalize_draft(raw: Any, *, count: int, topic_id: str, topic_title: str) -> list[dict]:
    """خروجیِ مدل را به اسکیمای قابلِ‌اتکا تبدیل می‌کند.

    هر گزینهٔ نادرست حتماً یک دام با سه فیلد می‌گیرد: اگر مدل فیلدی را جا
    انداخته باشد، با عنوانِ همان مبحث پر می‌شود تا در تجویز گم نشود.
    """
    items = raw.get("questions") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        return []

    out: list[dict] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "").strip()
        options = item.get("options")
        if not text or not isinstance(options, list) or len(options) < 4:
            continue
        options = [str(o).strip() for o in options[:4]]
        try:
            correct = int(item.get("correct_option_index"))
        except (TypeError, ValueError):
            continue
        if correct not in range(4):
            continue

        raw_traps = item.get("distractors_misconception") or item.get("distractors") or {}
        traps: dict[str, dict[str, str]] = {}
        for wrong in range(4):
            if wrong == correct:
                continue
            trap = raw_traps.get(str(wrong)) or raw_traps.get(wrong) or {}
            if not isinstance(trap, dict):
                trap = {}
            traps[str(wrong)] = {
                "misconception_text": str(
                    trap.get("misconception_text") or "درکِ ناقصِ همین مبحث"
                )[:400],
                "topic_id": _slug(trap.get("topic_id") or topic_id or "concept_gap"),
                "topic_title": str(trap.get("topic_title") or topic_title)[:200],
            }

        out.append(
            {
                "id": str(item.get("id") or f"q{len(out) + 1}")[:40],
                "text": text[:4000],
                "options": options,
                "correct_option_index": correct,
                "distractors_misconception": traps,
            }
        )
        if len(out) >= count:
            break
    return out


def _slug(value: Any) -> str:
    raw = str(value or "").strip().lower()
    cleaned = "".join(ch if (ch.isalnum() or ch in "-_") else "-" for ch in raw)
    return (cleaned.strip("-") or "concept_gap")[:120]


def _exam_or_404(db: Session, exam_id: str) -> Exam:
    exam = db.query(Exam).filter(Exam.id == exam_id).first()
    if exam is None:
        raise HTTPException(status_code=404, detail="آزمون پیدا نشد.")
    return exam


def _owned_exam_or_404(db: Session, user: User, exam_id: str) -> Exam:
    exam = _exam_or_404(db, exam_id)
    if user.role == "teacher" and exam.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="این آزمون مالِ شما نیست.")
    return exam


# ─────────────────────────── معلم ───────────────────────────
@router.post("/teacher/exams/generate-ai-draft")
async def generate_ai_draft(
    body: GenerateDraftIn,
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """پیش‌نویسِ سؤال‌ها با دام‌های مفهومی — ذخیره نمی‌شود؛ معلم بازبینی می‌کند."""
    # هرگز .format روی پرامپت: آکولادهای JSON و LaTeX را می‌شکند.
    prompt = fill(
        _AI_PROMPT,
        topic=body.topic_title.strip(),
        subject=body.subject.strip(),
        grade=body.grade,
        count=body.question_count,
    )
    try:
        resp = await asyncio.wait_for(
            get_router().generate(prompt, "generate_konkur_preview", temperature=0.6),
            timeout=120.0,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"تولیدِ سؤال ناموفق بود: {exc}") from exc

    try:
        data, repaired = extract_json_object_resilient(resp.text)
    except Exception:  # noqa: BLE001
        data, repaired = None, False
    if not isinstance(data, (dict, list)):
        try:
            data = json.loads(resp.text)
        except Exception:  # noqa: BLE001
            data = None

    questions = _normalize_draft(
        data,
        count=body.question_count,
        topic_id=body.topic_id,
        topic_title=body.topic_title,
    )
    if not questions:
        raise HTTPException(status_code=502, detail="مدل خروجیِ معتبری برنگرداند؛ دوباره تلاش کنید.")

    return {
        "questions": questions,
        "question_count": len(questions),
        "model_name": getattr(resp, "model_name", None),
        "repaired": bool(repaired),
        "topic_id": body.topic_id,
        "topic_title": body.topic_title,
    }


@router.post("/teacher/exams", status_code=status.HTTP_201_CREATED)
def create_exam(
    body: CreateExamIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """ذخیرهٔ آزمونِ ساخته‌شده (پیش‌نویسِ AI یا دستی)."""
    seen: set[str] = set()
    questions: list[dict] = []
    for index, q in enumerate(body.questions):
        qid = (q.id or f"q{index + 1}").strip()[:40]
        if qid in seen:
            qid = f"q{index + 1}"
        seen.add(qid)
        questions.append(
            {
                "id": qid,
                "text": q.text.strip(),
                "options": [o.strip() for o in q.options],
                "correct_option_index": int(q.correct_option_index),
                "distractors_misconception": {
                    str(k): {
                        "misconception_text": str(v.get("misconception_text") or "").strip(),
                        "topic_id": _slug(v.get("topic_id") or ""),
                        "topic_title": str(v.get("topic_title") or "").strip(),
                    }
                    for k, v in (q.distractors_misconception or {}).items()
                    if str(k) in {"0", "1", "2", "3"} and str(k) != str(q.correct_option_index)
                },
            }
        )

    exam = Exam(
        teacher_id=user.id,
        title=body.title.strip(),
        subject=body.subject.strip(),
        grade=body.grade,
        duration_minutes=body.duration_minutes,
        questions=questions,
    )
    db.add(exam)
    db.commit()
    db.refresh(exam)
    return exam.to_teacher_dict()


def _exam_stats(db: Session, exam_id: str) -> dict:
    rows = db.query(ExamSubmission).filter(ExamSubmission.exam_id == exam_id).all()
    scores = [r.score for r in rows if isinstance(r.score, (int, float))]
    return {
        "submission_count": len(rows),
        "average_score": round(sum(scores) / len(scores), 1) if scores else None,
    }


@router.get("/teacher/exams")
def list_teacher_exams(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    query = db.query(Exam)
    if user.role == "teacher":
        query = query.filter(Exam.teacher_id == user.id)
    exams = query.order_by(Exam.created_at.desc(), Exam.id.desc()).all()
    return {
        "count": len(exams),
        "exams": [
            {
                "id": e.id,
                "title": e.title,
                "subject": e.subject,
                "grade": e.grade,
                "duration_minutes": e.duration_minutes,
                "question_count": len(e.questions or []),
                "created_at": e.created_at.isoformat() if e.created_at else None,
                "stats": _exam_stats(db, e.id),
            }
            for e in exams
        ],
    }


@router.get("/teacher/exams/{exam_id}")
def get_teacher_exam(
    exam_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    exam = _owned_exam_or_404(db, user, exam_id)
    return {**exam.to_teacher_dict(), "stats": _exam_stats(db, exam.id)}


@router.get("/teacher/exams/{exam_id}/submissions")
def list_submissions(
    exam_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    exam = _owned_exam_or_404(db, user, exam_id)
    rows = (
        db.query(ExamSubmission)
        .filter(ExamSubmission.exam_id == exam.id)
        .order_by(ExamSubmission.submitted_at.desc())
        .all()
    )
    return {"count": len(rows), "submissions": [r.to_public_dict() for r in rows]}


# ─────────────────────────── دانش‌آموز ───────────────────────────
@router.get("/exams")
def list_available_exams(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """فهرستِ آزمون‌های قابلِ شرکت برای دانش‌آموز (امن؛ بدونِ کلید/دام)."""
    query = db.query(Exam)
    if user.role == "student" and user.grade:
        query = query.filter((Exam.grade == user.grade) | (Exam.grade.is_(None)))
    exams = query.order_by(Exam.created_at.desc()).limit(50).all()
    return {
        "count": len(exams),
        "exams": [
            {
                "id": e.id,
                "title": e.title,
                "subject": e.subject,
                "grade": e.grade,
                "duration_minutes": e.duration_minutes,
                "question_count": len(e.questions or []),
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in exams
        ],
    }


@router.get("/exams/{exam_id}")
def get_exam_for_student(
    exam_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    exam = _exam_or_404(db, exam_id)
    return exam.to_student_dict()


@router.post("/exams/{exam_id}/submit", status_code=status.HTTP_201_CREATED)
def submit_exam(
    exam_id: str,
    body: SubmitExamIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """تصحیحِ خودکار + استخراجِ دام‌های مفهومی از گزینه‌های نادرست."""
    if user.role != "student":
        raise HTTPException(status_code=403, detail="ثبتِ پاسخ‌نامه مخصوص دانش‌آموزان است.")

    exam = _exam_or_404(db, exam_id)
    questions = [q for q in (exam.questions or []) if isinstance(q, dict)]
    if not questions:
        raise HTTPException(status_code=422, detail="این آزمون سؤالی ندارد.")

    correct_count = 0
    detected: list[dict] = []
    normalized_answers: dict[str, int] = {}

    for q in questions:
        qid = str(q.get("id"))
        raw = body.answers.get(qid)
        try:
            selected = int(raw)
        except (TypeError, ValueError):
            continue
        if selected not in range(4):
            continue
        normalized_answers[qid] = selected
        correct = int(q.get("correct_option_index", -1))
        if selected == correct:
            correct_count += 1
            continue
        traps = q.get("distractors_misconception") or {}
        trap = traps.get(str(selected)) or traps.get(selected) or {}
        if isinstance(trap, dict) and trap:
            detected.append(
                {
                    "question_id": qid,
                    "selected_option": selected,
                    "misconception_text": trap.get("misconception_text") or "",
                    "topic_id": trap.get("topic_id") or "",
                    "topic_title": trap.get("topic_title") or "",
                }
            )

    total = len(questions)
    score = round((correct_count / total) * 100, 2)
    submission = ExamSubmission(
        exam_id=exam.id,
        student_id=user.id,
        student_name=(user.full_name or "").strip() or user.username,
        answers=normalized_answers,
        score=score,
        total_questions=total,
        correct_count=correct_count,
        detected_misconceptions=detected,
    )
    db.add(submission)
    db.commit()
    db.refresh(submission)

    return {
        "submission_id": submission.id,
        "score": score,
        "total_questions": total,
        "correct_count": correct_count,
        "detected_misconceptions": detected,
        "message": "پاسخ‌نامه ثبت شد و نتیجه برای دبیر ارسال شد.",
    }


# ─────────────────────── تجویزِ جبرانی ───────────────────────
@router.get("/teacher/exams/{exam_id}/prescription-recommendations")
def prescription_recommendations(
    exam_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """تجمیعِ دام‌ها در سطحِ کلاس: هر بدفهمی با دانش‌آموزانِ درگیرش."""
    exam = _owned_exam_or_404(db, user, exam_id)
    rows = db.query(ExamSubmission).filter(ExamSubmission.exam_id == exam.id).all()

    buckets: dict[tuple[str, str], dict] = {}
    for row in rows:
        for item in row.detected_misconceptions or []:
            if not isinstance(item, dict):
                continue
            key = (str(item.get("topic_id") or ""), str(item.get("misconception_text") or ""))
            bucket = buckets.setdefault(
                key,
                {
                    "topic_id": key[0],
                    "misconception_text": key[1],
                    "topic_title": item.get("topic_title") or "",
                    "students": {},
                },
            )
            bucket["students"][row.student_id] = row.student_name or f"#{row.student_id}"

    recommendations = [
        {
            "topic_id": b["topic_id"],
            "topic_title": b["topic_title"],
            "misconception_text": b["misconception_text"],
            "student_count": len(b["students"]),
            "affected_students": [
                {"student_id": sid, "student_name": name} for sid, name in b["students"].items()
            ],
        }
        for b in buckets.values()
    ]
    recommendations.sort(key=lambda r: r["student_count"], reverse=True)

    return {
        "exam_id": exam.id,
        "exam_title": exam.title,
        "recommendations": recommendations,
    }


@router.post("/teacher/exams/{exam_id}/apply-prescription", status_code=status.HTTP_201_CREATED)
async def apply_prescription(
    exam_id: str,
    body: ApplyPrescriptionIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """یک کلیک: ساختِ زنجیرهٔ ۵ مرحله‌ای برای همان بدفهمی و تخصیص به دانش‌آموزان."""
    exam = _owned_exam_or_404(db, user, exam_id)

    diag, assignments = await create_diagnostic_and_assign(
        db,
        teacher_id=user.id,
        subject=exam.subject,
        grade=exam.grade,
        topic_id=body.topic_id,
        topic_title=body.topic_title,
        title=f"تجویز جبرانی: {body.topic_title}",
        target_student_ids=body.student_ids,
    )

    return {
        "message": "فهم‌سنجی ۵ مرحله‌ای ساخته و برای دانش‌آموزان ارسال شد.",
        "diagnostic": diag.to_public_dict(),
        "assignment_count": len(assignments),
        "assignment_ids": [a.id for a in assignments],
    }

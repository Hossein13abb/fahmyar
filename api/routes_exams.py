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
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from api.routes_auth import get_current_user, require_roles
from api.routes_assignments import (
    _get_teacher_allowed_subjects,
    create_diagnostic_and_assign,
)
from api.services.question_bank_sync import add_bank_items, items_for_exam
from ai.json_sanitize import extract_json_object_resilient
from ai.exam_generator import SYSTEM_SYLLABUS_WARNING
from ai.model_abstraction import get_router
from ai.prompt_safe import fill
from models.database import get_db
from models.exam import Exam, ExamSubmission, OfflineExamArchive
from models.user import User

router = APIRouter(prefix="/api", tags=["exams"])


# ─────────────────────────── اسکیماها ───────────────────────────
class GenerateDraftIn(BaseModel):
    subject: str = Field(min_length=1, max_length=64)
    grade: int = Field(ge=10, le=12)
    topic_id: str = Field(default="", max_length=64)
    topic_title: str = Field(min_length=2, max_length=300)
    question_count: int = Field(default=3, ge=1, le=30)
    ai_ratio: int = Field(default=100, ge=0, le=100)


class DraftQuestion(BaseModel):
    id: str = Field(default="", max_length=40)
    text: str = Field(min_length=5, max_length=4000)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_option_index: int = Field(ge=0, le=3)
    distractors_misconception: dict[str, dict[str, str]] = Field(default_factory=dict)
    source_tag: str = Field(default="", max_length=60)
    # پاسخ تشریحی کوتاه برای کارنامهٔ تحلیلی (اختیاری — داده‌های قدیم خالی دارند)
    explanation: str = Field(default="", max_length=4000)


class CreateExamIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    subject: str = Field(min_length=1, max_length=64)
    grade: int = Field(ge=10, le=12)
    duration_minutes: int = Field(default=30, ge=1, le=180)
    questions: list[DraftQuestion] = Field(min_length=1, max_length=30)
    # زمان‌بندیِ اختیاری (ISO 8601). اگر داده شود، ورود/ثبت پیش یا پس از بازه قفل می‌شود.
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None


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
۵. ترکیبِ منبع: دقیقاً {ai_ratio}٪ از سؤال‌ها باید «تألیفی AI» (مفهومی، خلاقانه و دام‌محور)
   و {bank_ratio}٪ باید به سبکِ «بانک مؤسسات معتبر» (کنکور سراسری، ماز، قلم‌چی، گاج، خیلی سبز —
   تیپ‌های استاندارد و محاسباتی) باشند. برای هر سؤال فیلد `source_tag` را دقیقاً یکی از این
   مقادیر بگذارید: «تألیفی AI»، «کنکور سراسری»، «ماز»، «قلم‌چی»، «گاج»، «خیلی سبز».
۶. برای هر سؤال فیلد `explanation` را بنویسید: راه حل تشریحیِ کوتاه (۲ تا ۴ جمله) که گام‌به‌گام
   نشان می‌دهد چگونه به گزینهٔ درست می‌رسیم؛ فرمول‌ها داخل `$ ... $` و بک‌اسلش‌ها دوگانه (`\\frac`).
۷. خروجی فقط JSON معتبر؛ بدون Markdown و بدون متن اضافه.

ساختار:
{"questions": [
  {"text": "متن کامل سؤال",
   "options": ["گزینهٔ ۱", "گزینهٔ ۲", "گزینهٔ ۳", "گزینهٔ ۴"],
   "correct_option_index": 0,
   "explanation": "راه حل تشریحی کوتاه با گام‌های حل",
   "source_tag": "تألیفی AI",
   "distractors_misconception": {
     "1": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."},
     "2": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."},
     "3": {"misconception_text": "...", "topic_id": "...", "topic_title": "..."}
   }}
]}
"""


def _normalize_draft(
    raw: Any, *, count: int, topic_id: str, topic_title: str, ai_ratio: int = 100
) -> list[dict]:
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
                "source_tag": str(item.get("source_tag") or "").strip()[:60],
                "distractors_misconception": traps,
                "explanation": str(item.get("explanation") or "").strip()[:4000],
            }
        )
        if len(out) >= count:
            break

    return _apply_source_tags(out, ai_ratio)


# مؤسساتِ معتبری که سؤال‌ها می‌توانند از بانکِ آن‌ها باشند.
INSTITUTION_SOURCES = ["ماز", "قلم‌چی", "گاج", "خیلی سبز", "کنکور سراسری"]


def _apply_source_tags(questions: list[dict], ai_ratio: int) -> list[dict]:
    """نسبتِ منبع را به‌صورتِ قطعی اعمال می‌کند.

    مدل ممکن است نسبت را رعایت نکند؛ این‌جا تعدادِ سؤال‌های «تألیفی AI» و
    «بانک مؤسسات» دقیقاً بر اساسِ درصدِ درخواستی تعیین می‌شود تا پیش‌نمایش
    با تنظیمِ معلم یکی باشد.
    """
    total = len(questions)
    if total == 0:
        return questions

    ratio = max(0, min(100, int(ai_ratio)))
    ai_count = min(total, max(0, (total * ratio + 50) // 100))

    for index, question in enumerate(questions):
        if index < ai_count:
            question["source_tag"] = "تألیفی AI"
            continue
        existing = question.get("source_tag") or ""
        if existing in INSTITUTION_SOURCES:
            continue
        question["source_tag"] = INSTITUTION_SOURCES[(index - ai_count) % len(INSTITUTION_SOURCES)]
    return questions


def _slug(value: Any) -> str:
    raw = str(value or "").strip().lower()
    cleaned = "".join(ch if (ch.isalnum() or ch in "-_") else "-" for ch in raw)
    return (cleaned.strip("-") or "concept_gap")[:120]


def _to_naive_utc(value: Optional[datetime]) -> Optional[datetime]:
    """هر تاریخِ آگاه از منطقهٔ زمانی را به UTCِ ساده (naive) تبدیل می‌کند.

    مدل‌ها همه‌جا ``datetime.utcnow`` را ذخیره می‌کنند؛ اگر ایزوِ ارسالیِ
    مرورگر با پسوند ``Z`` بیاید، باید به همان قرارداد تبدیل شود تا مقایسهٔ
    زمان درست کار کند.
    """
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _fa_datetime(value: Optional[datetime]) -> str:
    """نمایشِ فارسی و خوانای تاریخِ UTC در پیام‌های کاربر (به وقت ایران)."""
    if value is None:
        return "—"
    tehran = value + timedelta(hours=3, minutes=30)
    try:
        import jdatetime

        return jdatetime.datetime.fromgregorian(datetime=tehran).strftime("%Y/%m/%d ساعت %H:%M")
    except Exception:  # noqa: BLE001
        return tehran.strftime("%Y-%m-%d %H:%M")


def _ensure_window_open(exam: Exam) -> None:
    """گاردِ زمانیِ آزمون: پیش از شروع و پس از پایان، ورود/ثبت را می‌بندد."""
    state = exam.window_state()
    if state == "upcoming":
        raise HTTPException(
            status_code=403,
            detail=f"این آزمون در تاریخ {_fa_datetime(exam.starts_at)} فعال خواهد شد.",
        )
    if state == "closed":
        raise HTTPException(
            status_code=403,
            detail="مهلت شرکت در این آزمون به پایان رسیده است.",
        )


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
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """پیش‌نویسِ سؤال‌ها با دام‌های مفهومی — ذخیره نمی‌شود؛ معلم بازبینی می‌کند."""
    if user.role == "teacher" and body.subject.strip().lower() not in _get_teacher_allowed_subjects(user, db):
        raise HTTPException(
            status_code=403,
            detail="شما فقط مجاز به طراحی آزمون در درس تخصصی خود هستید.",
        )
    # هرگز .format روی پرامپت: آکولادهای JSON و LaTeX را می‌شکند.
    prompt = fill(
        _AI_PROMPT,
        topic=body.topic_title.strip(),
        subject=body.subject.strip(),
        grade=body.grade,
        count=body.question_count,
        ai_ratio=body.ai_ratio,
        bank_ratio=100 - body.ai_ratio,
    ) + "\n\n" + SYSTEM_SYLLABUS_WARNING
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
        ai_ratio=body.ai_ratio,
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
        "ai_ratio": body.ai_ratio,
    }


@router.post("/teacher/exams", status_code=status.HTTP_201_CREATED)
def create_exam(
    body: CreateExamIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """ذخیرهٔ آزمونِ ساخته‌شده (پیش‌نویسِ AI یا دستی)."""
    if user.role == "teacher" and body.subject.strip().lower() not in _get_teacher_allowed_subjects(user, db):
        raise HTTPException(
            status_code=403,
            detail="شما فقط مجاز به طراحی آزمون در درس تخصصی خود هستید.",
        )

    starts_at = _to_naive_utc(body.starts_at)
    ends_at = _to_naive_utc(body.ends_at)
    if starts_at and ends_at and ends_at <= starts_at:
        raise HTTPException(
            status_code=422,
            detail="زمان پایان آزمون باید بعد از زمان شروع باشد.",
        )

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
                "source_tag": (q.source_tag or "").strip()[:60],
                "explanation": (q.explanation or "").strip()[:4000],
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
        starts_at=starts_at,
        ends_at=ends_at,
    )
    db.add(exam)
    db.commit()
    db.refresh(exam)
    # همگام‌سازیِ خودکارِ بانک سؤال با آزمونِ تازه (بی‌اثر در صورتِ خطا).
    try:
        add_bank_items(db, items_for_exam(db, exam))
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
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
                "starts_at": e.starts_at.isoformat() if e.starts_at else None,
                "ends_at": e.ends_at.isoformat() if e.ends_at else None,
                "window_state": e.window_state(),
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
    """فهرستِ آزمون‌های قابلِ شرکت (امن: بدونِ کلیدِ پاسخ و بدونِ دام).

    فیلترِ سختِ پایه حذف شد: آزمونی که معلم برای پایهٔ دیگری ساخته هم دیده
    می‌شود (با ``grade_match``) تا هیچ آزمونی بی‌صدا از داشبورد ناپدید نشود.
    برای دانش‌آموز، وضعیتِ شرکت و نمرهٔ آخرین پاسخ‌نامه‌اش هم برمی‌گردد.
    """
    exams = db.query(Exam).order_by(Exam.created_at.desc()).limit(100).all()

    mine: dict[str, ExamSubmission] = {}
    if user.role == "student":
        submissions = (
            db.query(ExamSubmission)
            .filter(ExamSubmission.student_id == user.id)
            .order_by(ExamSubmission.submitted_at.desc())
            .all()
        )
        for sub in submissions:
            mine.setdefault(sub.exam_id, sub)

    rows = []
    for e in exams:
        sub = mine.get(e.id)
        rows.append(
            {
                "id": e.id,
                "title": e.title,
                "subject": e.subject,
                "grade": e.grade,
                "duration_minutes": e.duration_minutes,
                "question_count": len(e.questions or []),
                "created_at": e.created_at.isoformat() if e.created_at else None,
                "starts_at": e.starts_at.isoformat() if e.starts_at else None,
                "ends_at": e.ends_at.isoformat() if e.ends_at else None,
                "window_state": e.window_state(),
                "grade_match": bool(user.grade and e.grade and int(e.grade) == int(user.grade)),
                "status": "submitted" if sub else "pending",
                "my_submission": (
                    {
                        "id": sub.id,
                        "score": sub.score,
                        "correct_count": sub.correct_count,
                        "total_questions": sub.total_questions,
                        "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
                    }
                    if sub
                    else None
                ),
            }
        )

    if user.role == "student":
        rows.sort(key=lambda r: (not r["grade_match"], r["status"] == "submitted"))

    return {"count": len(rows), "exams": rows}


@router.get("/exams/{exam_id}")
def get_exam_for_student(
    exam_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    exam = _exam_or_404(db, exam_id)
    _ensure_window_open(exam)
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
    _ensure_window_open(exam)
    questions = [q for q in (exam.questions or []) if isinstance(q, dict)]
    if not questions:
        raise HTTPException(status_code=422, detail="این آزمون سؤالی ندارد.")

    correct_count = 0
    detected: list[dict] = []
    normalized_answers: dict[str, int] = {}
    # کارنامهٔ سوال‌به‌سوال — بعد از ثبتِ پاسخ‌نامه افشای کلید امن است.
    per_question: list[dict] = []

    for idx, q in enumerate(questions):
        qid = str(q.get("id"))
        correct = int(q.get("correct_option_index", -1))
        raw = body.answers.get(qid)
        try:
            selected = int(raw)
        except (TypeError, ValueError):
            selected = None
        if selected is not None and selected not in range(4):
            selected = None

        answered = selected is not None
        is_correct = bool(answered and selected == correct)
        trap_info: dict | None = None
        if answered:
            normalized_answers[qid] = selected
            if is_correct:
                correct_count += 1
            else:
                traps = q.get("distractors_misconception") or {}
                trap = traps.get(str(selected)) or traps.get(selected) or {}
                if isinstance(trap, dict) and trap:
                    trap_info = {
                        "misconception_text": trap.get("misconception_text") or "",
                        "topic_id": trap.get("topic_id") or "",
                        "topic_title": trap.get("topic_title") or "",
                    }
                    detected.append(
                        {
                            "question_id": qid,
                            "selected_option": selected,
                            "misconception_text": trap_info["misconception_text"],
                            "topic_id": trap_info["topic_id"],
                            "topic_title": trap_info["topic_title"],
                        }
                    )

        per_question.append(
            {
                "question_id": qid,
                "order": idx + 1,
                "text": q.get("text") or "",
                "options": [str(o) for o in (q.get("options") or [])],
                "selected_option": selected,
                "correct_option_index": correct,
                "answered": answered,
                "is_correct": is_correct,
                "trap": trap_info,
                "explanation": q.get("explanation") or "",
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
        "exam_title": exam.title or "",
        "subject": exam.subject or "",
        "per_question": per_question,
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


# ─────────────── آرشیوِ آزمون‌های آفلاینِ دبیر ───────────────
class SaveArchiveIn(BaseModel):
    """ورودیِ ذخیرهٔ خودکارِ آزمونِ پیش‌نمایش در تاریخچه."""

    id: str = Field(default="", max_length=36)  # خالی = رکورد تازه
    title: str = Field(default="", max_length=300)
    grade: str = Field(default="", max_length=20)
    subject: str = Field(default="", max_length=300)
    duration_minutes: int = Field(default=30, ge=1, le=600)
    total_questions: int = Field(default=0, ge=0, le=200)
    questions: list[dict[str, Any]] = Field(default_factory=list)


def _owned_archive_or_404(db: Session, user: User, archive_id: str) -> OfflineExamArchive:
    row = (
        db.query(OfflineExamArchive).filter(OfflineExamArchive.id == archive_id).first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="آزمونِ آرشیوشده پیدا نشد.")
    if user.role == "teacher" and row.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="این آزمون متعلق به شما نیست.")
    return row


@router.get("/teacher/offline-exams")
def list_offline_exams(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """فهرست آخرین آزمون‌های آفلاینِ دبیر (متادیتا — بدون آرایهٔ سؤالات)."""
    query = db.query(OfflineExamArchive)
    if user.role == "teacher":
        query = query.filter(OfflineExamArchive.teacher_id == user.id)
    rows = (
        query.order_by(OfflineExamArchive.created_at.desc(), OfflineExamArchive.id.desc())
        .limit(30)
        .all()
    )
    return {"count": len(rows), "exams": [r.to_list_dict() for r in rows]}


@router.get("/teacher/offline-exams/{archive_id}")
def get_offline_exam(
    archive_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """دیتای کاملِ یک آزمونِ آرشیوشده همراه با آرایهٔ سؤالات."""
    row = _owned_archive_or_404(db, user, archive_id)
    return row.to_full_dict()


@router.post("/teacher/offline-exams/save")
def save_offline_exam(
    body: SaveArchiveIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """ذخیره یا به‌روزرسانیِ خودکارِ آزمونِ پیش‌نمایش (id موجود = آپدیت)."""
    questions = body.questions
    if not questions:
        raise HTTPException(status_code=400, detail="آزمونِ بدونِ سؤال ذخیره نمی‌شود.")

    row = None
    if body.id:
        candidate = (
            db.query(OfflineExamArchive).filter(OfflineExamArchive.id == body.id).first()
        )
        # اگر دبیر مالکِ رکورد نبود، به‌جای خطا رکوردِ تازه می‌سازیم.
        if candidate and not (user.role == "teacher" and candidate.teacher_id != user.id):
            row = candidate
    if row is None:
        row = OfflineExamArchive(teacher_id=user.id, school_id=user.school_id)
        db.add(row)

    row.title = body.title.strip() or "آزمون بدون عنوان"
    row.grade = body.grade.strip()
    row.subject = body.subject.strip()
    row.duration_minutes = body.duration_minutes
    row.questions = questions
    # اگر فرانت تعداد را فرستاده باشد همان معتبر است؛ وگرنه از طولِ آرایه محاسبه می‌شود
    row.total_questions = body.total_questions if body.total_questions > 0 else len(questions)
    db.commit()
    db.refresh(row)

    return {
        "message": "آزمون در تاریخچه ذخیره شد.",
        "exam": row.to_full_dict(),
    }


@router.delete("/teacher/offline-exams/{archive_id}")
def delete_offline_exam(
    archive_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """حذفِ یک آزمون از تاریخچه."""
    row = _owned_archive_or_404(db, user, archive_id)
    db.delete(row)
    db.commit()
    return {"ok": True, "message": "آزمون از تاریخچه حذف شد."}

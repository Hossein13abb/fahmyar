"""فاز ۵۲ — بانکِ مرکزیِ سؤال و کتابخانهٔ قابلِ‌استفادهٔ مجددِ آزمون/فهم‌سنجی.

سه قابلیت با **هزینهٔ صفرِ هوش مصنوعی**:
  * ``GET  /api/teacher/question-bank`` — جست‌وجو در سؤال‌های تستیِ آزمون‌های مدرسه و
    فهم‌سنجی‌های ۵ مرحله‌ایِ همکاران.
  * ``POST /api/teacher/question-bank/create-exam-from-bank`` — ساختِ فوریِ آزمونِ تستی
    از سؤال‌های منتخبِ بانک (بدونِ فراخوانی مدل).
  * ``POST /api/teacher/question-bank/clone-diagnostic`` — تجویزِ دوبارهٔ یک قالبِ
    فهم‌سنجیِ موجود به دانش‌آموزانِ تازه (بدونِ تولیدِ دوبارهٔ سؤال).

دامنهٔ دید (tenancy): دبیر آزمون‌های خودش و همکارانِ مدرسه‌هایش را می‌بیند؛ مدیرِ مدرسه
آزمون‌های مدرسه(های) تحتِ مدیریتش؛ مدیرِ کل، همه را.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ai.brand_terms import PUBLIC_STAGE_BY_TYPE
from ai.stage_chain import STAGE_ORDER
from api.routes_assignments import (
    _get_teacher_allowed_subjects,
    _question_snapshot,
    _resolve_concept,
)
from api.routes_auth import require_roles
from api.services.question_bank_sync import sync_question_bank
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.concept import Concept
from models.database import get_db
from models.exam import Exam
from models.question import Question
from models.question_bank import QuestionBankItem
from models.school import Classroom, ClassroomTeacher, School
from models.user import User

router = APIRouter(prefix="/api", tags=["question-bank"])

# نقش‌هایی که به بانک دسترسی دارند: دبیر + کادر/مدیرِ مدرسه + مدیرِ کل.
_BANK_ROLES = ("teacher", "admin", "school_staff", "school_admin", "super_admin")

_MCQ_PREFIX = "mcq"
_DIAG_PREFIX = "diag"

# ─────────── نگاشتِ ۵ بُعدِ شناختی (ترتیبِ نمایشِ رو به کاربر) ───────────
# ترتیبِ نمایش با ترتیبِ کانونیکالِ زنجیره (STAGE_ORDER) یکی نیست و این عمدی
# است؛ ``order``/``stage`` ذخیره‌شده در snapshot همیشه کانونیکال می‌ماند تا
# کارنامه و Cross-Check برچسبِ درست بدهند.
_DIMENSION_SPECS: tuple[tuple[int, str, str], ...] = (
    (1, "philosophy", "بعد اول: شهود و درک کلان"),
    (2, "feynman_synthesis", "بعد دوم: ساده‌سازی و انتقال به زبان خودمانی (فاینمن)"),
    (3, "perturbation", "بعد سوم: پیش‌بینی علت و معلولی رفتار پدیده"),
    (4, "mask_mcq", "بعد چهارم: تشخیص متغیر اصلی و شرایط مرزی"),
    (5, "debugging", "بعد پنجم: شناسایی خطا و استدلال مغالطه‌آمیز"),
)

# exam_type کانونیکال → شمارهٔ بُعدِ نمایشی
_EXAM_TYPE_TO_DIM: dict[str, int] = {exam_type: dim for dim, exam_type, _ in _DIMENSION_SPECS}

# مرحلهٔ کانونیکال (۱..۵) → exam_type
_CANONICAL_BY_STAGE: dict[int, str] = {
    index + 1: exam_type for index, exam_type in enumerate(STAGE_ORDER)
}

# نام‌های جایگزین/قدیمیِ question_type → exam_type کانونیکال
_TYPE_ALIASES: dict[str, str] = {
    "philosophy": "philosophy",
    "mask_mcq": "mask_mcq",
    "mcq": "mask_mcq",
    "perturbation": "perturbation",
    "phenomenon_explain": "perturbation",
    "debugging": "debugging",
    "feynman_synthesis": "feynman_synthesis",
    "feynman": "feynman_synthesis",
}


def _canonical_exam_type(row: QuestionBankItem) -> Optional[str]:
    """نوعِ سؤالِ بانک را به یکی از ۵ نوعِ کانونیکالِ زنجیره تبدیل می‌کند."""
    qt = str(row.question_type or "").strip().lower()
    if qt in _TYPE_ALIASES:
        return _TYPE_ALIASES[qt]

    meta = row.meta if isinstance(row.meta, dict) else {}
    stage = meta.get("stage")
    try:
        stage = int(stage) if stage is not None else None
    except (TypeError, ValueError):
        stage = None
    if stage in _CANONICAL_BY_STAGE:
        return _CANONICAL_BY_STAGE[stage]

    title = str(meta.get("stage_title") or row.question_type or "").strip()
    reverse = {v: k for k, v in PUBLIC_STAGE_BY_TYPE.items()}
    return reverse.get(title)


def _question_public_item(row: QuestionBankItem) -> dict:
    meta = row.meta if isinstance(row.meta, dict) else {}
    return {
        "id": row.source_ref,
        "text": row.question_text or "",
        "options": list(row.options) if isinstance(row.options, list) else None,
        "question_type": row.question_type or "",
        "difficulty": meta.get("difficulty") or "",
        "source_kind": row.source_kind or "",
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


# ─────────────────────────── اسکیماها ───────────────────────────
class CreateExamFromBankIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    subject: str = Field(min_length=1, max_length=64)
    grade: int = Field(ge=10, le=12)
    duration_minutes: int = Field(default=30, ge=1, le=180)
    selected_question_ids: list[str] = Field(min_length=1, max_length=60)


class CloneDiagnosticIn(BaseModel):
    diagnostic_id: str = Field(min_length=1, max_length=36)
    target_student_ids: list[int] = Field(min_length=1, max_length=200)


class FromBankIn(BaseModel):
    classroom_id: str = Field(min_length=1, max_length=36)
    question_ids: list[str] = Field(min_length=1, max_length=40)
    title: str = Field(default="", max_length=300)


# ─────────────────────── کمک‌تابع‌های دامنه ───────────────────────
def _norm_subject(value: Optional[str]) -> str:
    return str(value or "").strip().lower()


def _teacher_school_ids(db: Session, user: User) -> set[str]:
    """مدرسه‌هایی که کاربر به آن‌ها تعلق دارد (پروفایل + تخصیصِ کلاس + مالکیت)."""
    school_ids: set[str] = set()
    if user.school_id:
        school_ids.add(str(user.school_id))

    rows = (
        db.query(Classroom.school_id)
        .join(ClassroomTeacher, ClassroomTeacher.classroom_id == Classroom.id)
        .filter(ClassroomTeacher.teacher_id == user.id)
        .all()
    )
    for (sid,) in rows:
        if sid:
            school_ids.add(str(sid))

    if user.role in ("school_admin", "school_staff"):
        owned = db.query(School.id).filter(School.creator_id == user.id).all()
        for (sid,) in owned:
            if sid:
                school_ids.add(str(sid))
    return school_ids


def _visible_teacher_ids(db: Session, user: User) -> Optional[set[int]]:
    """شناسهٔ دبیرانی که سؤال‌هایشان برای این کاربر قابلِ مشاهده است.

    ``None`` یعنی «بدونِ محدودیت» (مدیرِ کل).
    """
    if user.role in ("admin", "super_admin"):
        return None

    visible: set[int] = {int(user.id)}
    school_ids = _teacher_school_ids(db, user)

    if school_ids:
        rows = db.query(User.id).filter(User.school_id.in_(school_ids)).all()
        visible.update(int(uid) for (uid,) in rows if uid is not None)

        classroom_rows = (
            db.query(ClassroomTeacher.teacher_id)
            .join(Classroom, Classroom.id == ClassroomTeacher.classroom_id)
            .filter(Classroom.school_id.in_(school_ids))
            .all()
        )
        visible.update(int(tid) for (tid,) in classroom_rows if tid is not None)

    return visible


def _source_diag_id(source_ref: str) -> str:
    """شناسهٔ فهم‌سنجی را از ``diag:<id>:<order>`` بیرون می‌کشد."""
    parts = str(source_ref or "").split(":")
    return parts[1] if len(parts) >= 3 else str(source_ref or "")


def _item_visible(
    author_id: Optional[int],
    subject_value: Optional[str],
    user: User,
    visible_teacher_ids: Optional[set[int]],
    allowed_subjects: Optional[set[str]],
) -> bool:
    """آیا این ردیفِ بانک در دامنهٔ دیدِ کاربر است؟"""
    if visible_teacher_ids is None:
        return True
    if author_id is not None:
        return int(author_id) in visible_teacher_ids
    # سؤالِ بدونِ طراح (سشن‌های فهم‌سنجی): برای دبیر فقط در درس‌های مجاز.
    if user.role == "teacher":
        if not allowed_subjects:
            return True
        return _norm_subject(subject_value) in allowed_subjects
    return True


def _row_to_mcq_item(row: QuestionBankItem, meta: dict) -> dict:
    parts = str(row.source_ref or "").split(":")
    return {
        "id": row.source_ref,
        "type": "mcq",
        "subject": row.subject or "",
        "grade": row.grade,
        "concept_id": row.concept_id,
        "concept_title": row.concept_title or "",
        "topic_title": row.topic_title or (meta.get("exam_title") or ""),
        "question_text": row.question_text or "",
        "options": list(row.options or []),
        "correct_option_index": row.correct_option_index,
        "distractors_summary": list(meta.get("distractors") or []),
        "distractors_detail": meta.get("distractors_detail") or {},
        "source_tag": row.source_tag or "",
        "exam_id": parts[1] if len(parts) >= 3 else None,
        "exam_title": meta.get("exam_title") or "",
        "stages_count": None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "author_teacher_id": row.author_teacher_id,
        "author_teacher_name": row.author_name or "",
    }


def _row_to_session_item(row: QuestionBankItem, meta: dict) -> dict:
    return {
        "id": row.source_ref,
        "type": "session",
        "subject": row.subject or "",
        "grade": row.grade,
        "concept_id": row.concept_id,
        "concept_title": row.concept_title or "",
        "topic_title": row.topic_title or row.concept_title or "",
        "question_text": row.question_text or "",
        "options": list(row.options) if isinstance(row.options, list) else None,
        "correct_option_index": row.correct_option_index,
        "correct_answer": row.correct_answer,
        "question_type": row.question_type or "",
        "difficulty": meta.get("difficulty") or "",
        "source_tag": row.source_tag or "",
        "stages_count": None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "author_teacher_id": row.author_teacher_id,
        "author_teacher_name": row.author_name or "",
    }


def _new_diag_group(row: QuestionBankItem, meta: dict) -> dict:
    diag_id = _source_diag_id(row.source_ref)
    topic = row.topic_title or meta.get("title") or ""
    return {
        "id": f"{_DIAG_PREFIX}:{diag_id}",
        "type": "diagnostic",
        "subject": row.subject or "",
        "grade": row.grade,
        "concept_id": row.concept_id,
        "concept_title": row.concept_title or "",
        "topic_title": topic,
        "question_text": topic,
        "options": None,
        "distractors_summary": [],
        "stages_summary": "",
        "stages_count": meta.get("stage_count"),
        "diagnostic_id": diag_id,
        "title": meta.get("title") or "",
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "author_teacher_id": row.author_teacher_id,
        "author_teacher_name": row.author_name or "",
        "_stages": [],
    }


def _merge_diag_row(group: dict, row: QuestionBankItem, meta: dict) -> None:
    """چند سؤالِ یک فهم‌سنجی را در یک کارتِ بانک ادغام می‌کند."""
    for text in meta.get("misconceptions") or []:
        if text and text not in group["distractors_summary"]:
            group["distractors_summary"].append(text)
    stage = str(meta.get("stage_title") or meta.get("stage") or "").strip()
    if stage:
        try:
            order = int(str(row.source_ref or "").rsplit(":", 1)[-1])
        except (TypeError, ValueError):
            order = 0
        if stage not in [title for _, title in group["_stages"]]:
            group["_stages"].append((order, stage))
    if not group.get("stages_count") and meta.get("stage_count"):
        group["stages_count"] = meta.get("stage_count")


def _synth_diag_item(diag: TeacherDiagnostic) -> dict:
    """کارتِ بانک را مستقیم از یک فهم‌سنجیِ بدونِ ردیفِ بانک می‌سازد (fallback)."""
    payload = diag.stages_payload if isinstance(diag.stages_payload, dict) else {}
    questions = [s for s in (payload.get("questions") or []) if isinstance(s, dict)]
    blueprint = payload.get("blueprint") if isinstance(payload.get("blueprint"), dict) else {}
    misconceptions = [
        str(m.get("text") or m.get("misconception_text") or "").strip()
        if isinstance(m, dict)
        else str(m or "").strip()
        for m in (blueprint.get("misconceptions") or [])
    ]
    stages: list[tuple[int, str]] = []
    for index, snap in enumerate(questions):
        title = str(snap.get("stage_title") or snap.get("stage") or "").strip()
        if not title or title in [t for _, t in stages]:
            continue
        try:
            order = int(snap.get("order") or index + 1)
        except (TypeError, ValueError):
            order = index + 1
        stages.append((order, title))
    stages.sort()
    topic = str(diag.topic_title or diag.title or "").strip()
    return {
        "id": f"{_DIAG_PREFIX}:{diag.id}",
        "type": "diagnostic",
        "subject": diag.subject or "",
        "grade": diag.grade,
        "concept_id": diag.concept_id,
        "concept_title": topic,
        "topic_title": topic,
        "question_text": topic,
        "options": None,
        "distractors_summary": [m for m in misconceptions if m],
        "stages_summary": " ← ".join(t for _, t in stages),
        "stages_count": payload.get("stage_count"),
        "diagnostic_id": diag.id,
        "title": diag.title or "",
        "created_at": diag.created_at.isoformat() if diag.created_at else None,
        "author_teacher_id": diag.teacher_id,
        "author_teacher_name": "",
    }


# ─────────────────────── ۱) فهرست بانک ───────────────────────
@router.get("/teacher/question-bank")
def get_question_bank(
    subject: Optional[str] = Query(default=None, max_length=64),
    grade: Optional[int] = Query(default=None, ge=10, le=12),
    concept_id: Optional[int] = Query(default=None),
    field: Optional[str] = Query(default=None, max_length=80),
    topic: Optional[str] = Query(default=None, max_length=200),
    q: Optional[str] = Query(default=None, max_length=200),
    type: str = Query(default="all", pattern="^(all|mcq|diagnostic)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """مرورِ بانکِ دائمیِ سؤال با فیلترهای پایه/درس/رشته/مفهوم/جست‌وجو."""
    subject_norm = _norm_subject(subject)
    field_norm = str(field or "").strip().lower()
    topic_norm = str(topic or "").strip().lower()

    allowed_subjects: Optional[set[str]] = None
    if user.role == "teacher":
        allowed_subjects = _get_teacher_allowed_subjects(user, db)
        if subject_norm and allowed_subjects and subject_norm not in allowed_subjects:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="شما فقط مجاز به مشاهدهٔ بانک در درس تخصصی خود هستید.",
            )

    visible_teacher_ids = _visible_teacher_ids(db, user)
    keyword = str(q or "").strip().lower()

    def _row_ok(row: QuestionBankItem) -> bool:
        if grade is not None and row.grade != grade:
            return False
        if subject_norm and _norm_subject(row.subject) != subject_norm:
            return False
        if concept_id is not None and row.concept_id != concept_id:
            return False
        if field_norm and str(row.field or "").strip().lower() != field_norm:
            return False
        if topic_norm and topic_norm not in str(row.topic_title or "").strip().lower():
            return False
        if not _item_visible(
            row.author_teacher_id, row.subject, user, visible_teacher_ids, allowed_subjects
        ):
            return False
        if allowed_subjects and _norm_subject(row.subject) and _norm_subject(row.subject) not in allowed_subjects:
            return False
        return True

    query = db.query(QuestionBankItem)
    if type == "mcq":
        query = query.filter(QuestionBankItem.source_kind == "mcq")
    elif type == "diagnostic":
        query = query.filter(QuestionBankItem.source_kind == "diagnostic")
    rows = query.order_by(QuestionBankItem.created_at.desc()).all()

    items: list[dict] = []
    diag_groups: dict[str, dict] = {}

    for row in rows:
        if not _row_ok(row):
            continue
        meta = row.meta if isinstance(row.meta, dict) else {}
        kind = row.source_kind or "mcq"
        if kind == "diagnostic":
            diag_id = _source_diag_id(row.source_ref)
            group = diag_groups.get(diag_id)
            if group is None:
                group = _new_diag_group(row, meta)
                diag_groups[diag_id] = group
                items.append(group)
            _merge_diag_row(group, row, meta)
        elif kind in ("session", "konkur"):
            items.append(_row_to_session_item(row, meta))
        else:
            items.append(_row_to_mcq_item(row, meta))

    # فهم‌سنجی‌های بدونِ ردیفِ بانک (ثبتِ مستقیم در پایگاه‌داده) → fallback.
    if type in ("all", "diagnostic"):
        diag_query = db.query(TeacherDiagnostic)
        if visible_teacher_ids is not None:
            if not visible_teacher_ids:
                diag_query = diag_query.filter(TeacherDiagnostic.id.is_(None))
            else:
                diag_query = diag_query.filter(TeacherDiagnostic.teacher_id.in_(visible_teacher_ids))
        for diag in diag_query.all():
            if diag.id in diag_groups:
                continue
            diag_subject = _norm_subject(diag.subject)
            if grade is not None and diag.grade != grade:
                continue
            if subject_norm and diag_subject != subject_norm:
                continue
            if concept_id is not None and diag.concept_id != concept_id:
                continue
            if allowed_subjects and diag_subject and diag_subject not in allowed_subjects:
                continue
            items.append(_synth_diag_item(diag))

    if keyword:
        items = [
            item
            for item in items
            if keyword
            in " ".join(
                str(item.get(k) or "") for k in ("question_text", "topic_title", "concept_title")
            ).lower()
        ]

    # نهایی‌سازیِ کارت‌های فهم‌سنجی: مراحل → رشتهٔ نمایشی
    for item in items:
        stages = item.pop("_stages", None)
        if stages is not None:
            item["stages_summary"] = " ← ".join(t for _, t in sorted(stages))

    # پرکردنِ نامِ طراح برای کارت‌های fallback
    missing_ids = {
        int(item["author_teacher_id"])
        for item in items
        if item.get("author_teacher_id") is not None and not item.get("author_teacher_name")
    }
    if missing_ids:
        name_rows = (
            db.query(User.id, User.full_name, User.username)
            .filter(User.id.in_(missing_ids))
            .all()
        )
        names = {
            int(uid): ((full or "").strip() or uname or f"معلم #{uid}")
            for uid, full, uname in name_rows
        }
        for item in items:
            if not item.get("author_teacher_name") and item.get("author_teacher_id") is not None:
                item["author_teacher_name"] = names.get(int(item["author_teacher_id"]), "")

    items.sort(key=lambda it: (it.get("created_at") or ""), reverse=True)
    return items[offset : offset + limit]


# ─────────────── ۱-ب) همگام‌سازیِ صریحِ بانک با منابع ───────────────
@router.post("/teacher/question-bank/sync")
def sync_bank(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """استخراجِ سؤال‌های آزمون‌ها/فهم‌سنجی‌های گذشته و ثبت در بانکِ دائمی."""
    return sync_question_bank(db)


# ─────────────────── ۲) ساختِ فوریِ آزمون از بانک ───────────────────
def _resolve_bank_questions(db: Session, user: User, selected_ids: list[str]) -> list[dict]:
    """شناسه‌های ترکیبیِ بانک را به سؤال‌های قابلِ ذخیره تبدیل می‌کند (هزینهٔ صفر)."""
    visible_teacher_ids = _visible_teacher_ids(db, user)
    seen: set[str] = set()
    questions: list[dict] = []

    for raw_id in selected_ids:
        item_id = str(raw_id or "").strip()
        if not item_id or item_id in seen:
            continue
        seen.add(item_id)

        parts = item_id.split(":", 2)
        if len(parts) != 3 or parts[0] != _MCQ_PREFIX:
            continue
        exam_id, qid = parts[1], parts[2]

        exam = db.query(Exam).filter(Exam.id == exam_id).first()
        if exam is None:
            continue
        if visible_teacher_ids is not None and exam.teacher_id not in visible_teacher_ids:
            raise HTTPException(status_code=403, detail="این سؤال در دسترسِ شما نیست.")
        if user.role == "teacher":
            allowed = _get_teacher_allowed_subjects(user, db)
            if allowed and _norm_subject(exam.subject) and _norm_subject(exam.subject) not in allowed:
                raise HTTPException(
                    status_code=403,
                    detail="شما فقط مجاز به ساخت آزمون در درس تخصصی خود هستید.",
                )

        for index, question in enumerate(exam.questions or []):
            if not isinstance(question, dict):
                continue
            candidate_id = str(question.get("id") or f"q{index + 1}")
            if candidate_id != qid:
                continue

            correct_index = int(question.get("correct_option_index") or 0)
            distractors = question.get("distractors_misconception") or {}
            normalized_distractors: dict[str, dict] = {}
            if isinstance(distractors, dict):
                for k, v in distractors.items():
                    if str(k) not in {"0", "1", "2", "3"} or str(k) == str(correct_index):
                        continue
                    entry = v if isinstance(v, dict) else {}
                    normalized_distractors[str(k)] = {
                        "misconception_text": str(entry.get("misconception_text") or "").strip(),
                        "topic_id": str(entry.get("topic_id") or "").strip(),
                        "topic_title": str(entry.get("topic_title") or "").strip(),
                    }

            questions.append(
                {
                    "id": f"q{len(questions) + 1}",
                    "text": str(question.get("text") or "").strip(),
                    "options": [str(o).strip() for o in (question.get("options") or [])],
                    "correct_option_index": correct_index,
                    "source_tag": str(question.get("source_tag") or "").strip()[:60],
                    "distractors_misconception": normalized_distractors,
                }
            )
            break

    return questions


@router.post(
    "/teacher/question-bank/create-exam-from-bank",
    status_code=status.HTTP_201_CREATED,
)
def create_exam_from_bank(
    body: CreateExamFromBankIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """ساختِ فوریِ آزمونِ تستی از سؤال‌های منتخبِ بانک — بدونِ فراخوانیِ هوش مصنوعی."""
    if user.role == "teacher" and _norm_subject(body.subject) not in _get_teacher_allowed_subjects(user, db):
        raise HTTPException(
            status_code=403,
            detail="شما فقط مجاز به طراحی آزمون در درس تخصصی خود هستید.",
        )

    questions = _resolve_bank_questions(db, user, body.selected_question_ids)
    if not questions:
        raise HTTPException(
            status_code=422,
            detail="هیچ سؤالِ قابلِ‌استفاده‌ای در انتخاب‌های شما پیدا نشد.",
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


# ─────────────────── ۳) تجویزِ دوبارهٔ فهم‌سنجی ───────────────────
@router.post(
    "/teacher/question-bank/clone-diagnostic",
    status_code=status.HTTP_201_CREATED,
)
def clone_diagnostic(
    body: CloneDiagnosticIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """تخصیصِ یک قالبِ فهم‌سنجیِ موجود به دانش‌آموزانِ جدید — بدونِ تولیدِ دوباره."""
    diag = db.query(TeacherDiagnostic).filter(TeacherDiagnostic.id == body.diagnostic_id).first()
    if diag is None:
        raise HTTPException(status_code=404, detail="آزمونِ تشخیصی پیدا نشد.")

    visible_teacher_ids = _visible_teacher_ids(db, user)
    if visible_teacher_ids is not None and diag.teacher_id not in visible_teacher_ids:
        raise HTTPException(status_code=403, detail="این آزمون در دسترسِ شما نیست.")

    if user.role == "teacher":
        allowed = _get_teacher_allowed_subjects(user, db)
        if allowed and _norm_subject(diag.subject) and _norm_subject(diag.subject) not in allowed:
            raise HTTPException(
                status_code=403,
                detail="شما فقط مجاز به تجویز فهم‌سنجی در درس تخصصی خود هستید.",
            )

    target_ids = list(dict.fromkeys(int(sid) for sid in body.target_student_ids))
    students = db.query(User).filter(User.id.in_(target_ids), User.role == "student").all()
    found = {s.id for s in students}
    missing = [sid for sid in target_ids if sid not in found]
    if missing:
        raise HTTPException(
            status_code=404,
            detail=f"دانش‌آموز پیدا نشد: {', '.join(map(str, missing))}",
        )

    assignments: list[DiagnosticAssignment] = []
    for student in students:
        row = DiagnosticAssignment(
            teacher_id=user.id,
            teacher_diagnostic_id=diag.id,
            student_id=student.id,
            student_name=(student.full_name or "").strip() or student.username,
            subject=diag.subject,
            grade=(diag.grade if diag.grade is not None else student.grade),
            topic_id=diag.topic_id,
            topic_title=diag.topic_title,
            concept_id=diag.concept_id,
            status="pending",
        )
        db.add(row)
        assignments.append(row)

    db.commit()
    for row in assignments:
        db.refresh(row)

    return {
        "message": "فهم‌سنجی با موفقیت به دانش‌آموزانِ هدف تجویز شد.",
        "diagnostic": diag.to_public_dict(),
        "assignment_count": len(assignments),
        "assignment_ids": [a.id for a in assignments],
        "assignments": [a.to_public_dict() for a in assignments],
    }


# ═══════════════════════════════════════════════════════════════════
# ۴) بانک به تفکیکِ ۵ بُعدِ شناختیِ یک مفهوم
# ═══════════════════════════════════════════════════════════════════
@router.get("/teacher/question-bank/by-concept/{concept_ref}")
def get_bank_by_concept(
    concept_ref: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """سؤال‌های آرشیوشدهٔ یک مفهوم را در ۵ سکشنِ شناختی گروه‌بندی می‌کند.

    ``concept_ref`` هم شناسهٔ عددیِ ``Concept.id`` را می‌پذیرد و هم اسلاگِ
    ``Concept.topic`` (مثلاً ``calc11-c8``) که همان شناسهٔ درختِ مفاهیمِ
    فرانت‌اند است.
    """
    ref = str(concept_ref or "").strip()
    concept: Optional[Concept] = None
    if ref.isdigit():
        concept = db.query(Concept).filter(Concept.id == int(ref)).first()
    if concept is None and ref:
        concept = db.query(Concept).filter(Concept.topic == ref).first()

    allowed_subjects: Optional[set[str]] = None
    if user.role == "teacher":
        allowed_subjects = _get_teacher_allowed_subjects(user, db)

    def _empty_dimensions() -> list[dict]:
        return [
            {
                "index": dim,
                "key": exam_type,
                "title": title,
                "required": 2,
                "count": 0,
                "enough": False,
                "questions": [],
            }
            for dim, exam_type, title in _DIMENSION_SPECS
        ]

    if concept is None:
        return {"concept": None, "dimensions": _empty_dimensions()}

    if allowed_subjects and _norm_subject(concept.subject) and _norm_subject(concept.subject) not in allowed_subjects:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما فقط مجاز به مشاهدهٔ بانک در درس تخصصی خود هستید.",
        )

    visible_teacher_ids = _visible_teacher_ids(db, user)
    rows = (
        db.query(QuestionBankItem)
        .filter(QuestionBankItem.concept_id == concept.id)
        .order_by(QuestionBankItem.created_at.desc())
        .all()
    )

    buckets: dict[int, list[dict]] = {dim: [] for dim, _, _ in _DIMENSION_SPECS}
    seen_texts: dict[int, set[str]] = {dim: set() for dim, _, _ in _DIMENSION_SPECS}
    for row in rows:
        if not _item_visible(
            row.author_teacher_id, row.subject, user, visible_teacher_ids, allowed_subjects
        ):
            continue
        exam_type = _canonical_exam_type(row)
        if exam_type is None:
            continue
        dim = _EXAM_TYPE_TO_DIM.get(exam_type)
        if dim is None:
            continue
        text = str(row.question_text or "").strip()
        if not text or text in seen_texts[dim]:
            continue
        seen_texts[dim].add(text)
        buckets[dim].append(_question_public_item(row))

    dimensions = []
    for dim, exam_type, title in _DIMENSION_SPECS:
        questions = buckets[dim]
        dimensions.append(
            {
                "index": dim,
                "key": exam_type,
                "title": title,
                "required": 2,
                "count": len(questions),
                "enough": len(questions) >= 2,
                "questions": questions,
            }
        )

    return {
        "concept": {
            "id": concept.id,
            "subject": concept.subject,
            "grade": concept.grade,
            "topic": concept.topic,
            "name": concept.name,
        },
        "dimensions": dimensions,
    }


# ═══════════════════════════════════════════════════════════════════
# ۵) ساختِ فهم‌سنجی از سؤال‌های بانک — بدونِ فراخوانیِ هوش مصنوعی
# ═══════════════════════════════════════════════════════════════════
def _snapshot_from_bank_row(
    db: Session,
    row: QuestionBankItem,
    exam_type: str,
    order: int,
    slot: int,
) -> Optional[dict]:
    """یک ردیفِ بانک را به snapshotِ کاملِ فهم‌سنجی (با ترتیبِ کانونیکال) برمی‌گرداند."""
    parts = str(row.source_ref or "").split(":")
    kind = parts[0] if parts else ""
    snap: Optional[dict] = None

    if kind == "session" and len(parts) >= 2:
        try:
            qid = int(parts[1])
        except (TypeError, ValueError):
            return None
        question = db.query(Question).filter(Question.id == qid).first()
        if question is None:
            return None
        snap = _question_snapshot(question, order)
    elif kind == _DIAG_PREFIX and len(parts) >= 3:
        diag = db.query(TeacherDiagnostic).filter(TeacherDiagnostic.id == parts[1]).first()
        if diag is None:
            return None
        payload = diag.stages_payload if isinstance(diag.stages_payload, dict) else {}
        try:
            wanted = int(parts[2])
        except (TypeError, ValueError):
            wanted = 0
        for index, candidate in enumerate(payload.get("questions") or []):
            if not isinstance(candidate, dict):
                continue
            try:
                candidate_order = int(candidate.get("order") or index + 1)
            except (TypeError, ValueError):
                candidate_order = index + 1
            if candidate_order == wanted:
                snap = dict(candidate)
                break
        if snap is None:
            return None
    elif kind == _MCQ_PREFIX and len(parts) >= 3:
        exam = db.query(Exam).filter(Exam.id == parts[1]).first()
        if exam is None:
            return None
        for index, question in enumerate(exam.questions or []):
            if not isinstance(question, dict):
                continue
            if str(question.get("id") or f"q{index + 1}") != parts[2]:
                continue
            options = question.get("options")
            correct_index = question.get("correct_option_index")
            try:
                correct_index = int(correct_index) if correct_index is not None else None
            except (TypeError, ValueError):
                correct_index = None
            snap = {
                "order": order,
                "exam_type": exam_type,
                "difficulty": "medium",
                "cognitive_type": "computational",
                "text": str(question.get("text") or "").strip(),
                "options": list(options) if isinstance(options, list) else None,
                "correct_option_index": correct_index,
                "forbidden_words": [],
                "expected_logic": None,
                "mapped_propositions": [],
                "mapped_misconceptions": [],
                "rubric": {},
            }
            break
        if snap is None:
            return None
    else:
        return None

    if not snap.get("text"):
        return None

    stage_no = STAGE_ORDER.index(exam_type) + 1
    stage_title = PUBLIC_STAGE_BY_TYPE[exam_type]

    # اگر منبع گزینه‌ها/کلید را نداشت، از خودِ ردیفِ بانک تکمیل کن.
    options = snap.get("options")
    if not isinstance(options, list) or not options:
        options = list(row.options) if isinstance(row.options, list) else None
    correct_index = snap.get("correct_option_index")
    if correct_index is None and row.correct_option_index is not None:
        correct_index = row.correct_option_index

    rubric = dict(snap.get("rubric") or {})
    rubric.update(
        {
            "stage": stage_no,
            "stage_slot": slot,
            "stage_title": stage_title,
            "exam_type": exam_type,
        }
    )
    for key in ("forbidden_words", "expected_logic"):
        if snap.get(key) is not None:
            rubric[key] = snap.get(key)
    if options:
        rubric["options"] = options
        rubric["correct_option_index"] = correct_index

    snap.update(
        {
            "order": order,
            "exam_type": exam_type,
            "stage": stage_no,
            "stage_slot": slot,
            "stage_title": stage_title,
            "options": options,
            "correct_option_index": correct_index,
            "rubric": rubric,
        }
    )
    snap.setdefault("difficulty", "medium")
    snap.setdefault("cognitive_type", "conceptual")
    snap["mapped_propositions"] = list(snap.get("mapped_propositions") or [])
    snap["mapped_misconceptions"] = list(snap.get("mapped_misconceptions") or [])
    return snap


@router.post("/teacher/diagnostics/from-bank", status_code=status.HTTP_201_CREATED)
def create_diagnostic_from_bank(
    body: FromBankIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles(*_BANK_ROLES)),
):
    """ساخت و انتشارِ فهم‌سنجی از ۱۰ سؤالِ بانک (۲ سؤال از هر بُعد) — بدونِ AI."""
    ids = list(dict.fromkeys(str(qid or "").strip() for qid in body.question_ids if str(qid or "").strip()))
    if not ids:
        raise HTTPException(status_code=422, detail="هیچ سؤالی انتخاب نشده است.")

    rows = (
        db.query(QuestionBankItem)
        .filter(QuestionBankItem.source_ref.in_(ids))
        .all()
    )
    by_ref = {row.source_ref: row for row in rows}
    missing = [qid for qid in ids if qid not in by_ref]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"این سؤال‌ها در بانک پیدا نشدند: {', '.join(missing)}",
        )

    visible_teacher_ids = _visible_teacher_ids(db, user)
    allowed_subjects: Optional[set[str]] = None
    if user.role == "teacher":
        allowed_subjects = _get_teacher_allowed_subjects(user, db)

    ordered_rows = [by_ref[qid] for qid in ids]
    for row in ordered_rows:
        if not _item_visible(
            row.author_teacher_id, row.subject, user, visible_teacher_ids, allowed_subjects
        ):
            raise HTTPException(status_code=403, detail="یکی از سؤال‌های انتخاب‌شده در دسترسِ شما نیست.")

    # گروه‌بندی بر اساس نوعِ کانونیکال و اعمالِ قانونِ «دقیقاً ۲ سؤال از هر بُعد».
    by_type: dict[str, list[QuestionBankItem]] = {}
    for row in ordered_rows:
        exam_type = _canonical_exam_type(row)
        if exam_type is None:
            raise HTTPException(status_code=422, detail="نوعِ یکی از سؤال‌های انتخابی قابلِ تشخیص نیست.")
        by_type.setdefault(exam_type, []).append(row)

    for exam_type in by_type:
        if exam_type not in _EXAM_TYPE_TO_DIM:
            raise HTTPException(status_code=422, detail="نوعِ یکی از سؤال‌های انتخابی پشتیبانی نمی‌شود.")

    for _, exam_type, title in _DIMENSION_SPECS:
        group = by_type.get(exam_type, [])
        if len(group) != 2:
            raise HTTPException(
                status_code=422,
                detail=f"در «{title}» باید دقیقاً ۲ سؤال انتخاب شود.",
            )

    # مفهوم از خودِ سؤال‌های بانک.
    concept_ids = {int(row.concept_id) for row in ordered_rows if row.concept_id is not None}
    if len(concept_ids) > 1:
        raise HTTPException(status_code=422, detail="همهٔ سؤال‌ها باید از یک مفهوم باشند.")
    concept: Optional[Concept] = None
    if concept_ids:
        concept = db.query(Concept).filter(Concept.id == next(iter(concept_ids))).first()
    if concept is None:
        base = ordered_rows[0]
        concept = _resolve_concept(
            db,
            subject=base.subject or "",
            grade=base.grade,
            topic_id="",
            topic_title=(base.concept_title or base.topic_title or "مفهوم انتخابی"),
            concept_id=None,
        )

    if allowed_subjects and _norm_subject(concept.subject) and _norm_subject(concept.subject) not in allowed_subjects:
        raise HTTPException(
            status_code=403,
            detail="شما فقط مجاز به تجویز فهم‌سنجی در درس تخصصی خود هستید.",
        )

    classroom = db.query(Classroom).filter(Classroom.id == body.classroom_id).first()
    if classroom is None:
        raise HTTPException(status_code=404, detail="کلاسِ انتخاب‌شده پیدا نشد.")
    if user.role == "teacher":
        assigned = (
            db.query(ClassroomTeacher.id)
            .filter(
                ClassroomTeacher.teacher_id == user.id,
                ClassroomTeacher.classroom_id == classroom.id,
            )
            .first()
        )
        if assigned is None:
            raise HTTPException(status_code=403, detail="این کلاس به شما تخصیص نیافته است.")

    students = (
        db.query(User)
        .filter(User.classroom_id == classroom.id, User.role == "student")
        .all()
    )
    if not students:
        raise HTTPException(status_code=422, detail="این کلاس هیچ دانش‌آموزی ندارد.")

    snapshots: list[dict] = []
    for _, exam_type, _title in _DIMENSION_SPECS:
        group = by_type[exam_type]
        base_order = STAGE_ORDER.index(exam_type) * 2
        for slot, row in enumerate(group, start=1):
            snap = _snapshot_from_bank_row(db, row, exam_type, base_order + slot, slot)
            if snap is None:
                raise HTTPException(
                    status_code=422,
                    detail="یکی از سؤال‌های انتخابی قابلِ بازسازی نیست؛ سؤالِ دیگری انتخاب کنید.",
                )
            snapshots.append(snap)

    if len(snapshots) != 10:
        raise HTTPException(status_code=422, detail="مجموعِ سؤال‌ها باید دقیقاً ۱۰ مورد باشد.")

    snapshots.sort(key=lambda item: int(item.get("order") or 0))
    stages_payload = {
        "kind": "teacher_diagnostic_5stage",
        "stage_count": 5,
        "question_count": len(snapshots),
        "source": "question_bank",
        "blueprint": {
            "subject": concept.subject,
            "grade": concept.grade,
            "topic": concept.topic,
            "topic_title": concept.name,
            "core_propositions": list(concept.core_propositions or []),
            "misconceptions": list(concept.common_misconceptions or []),
        },
        "questions": snapshots,
    }

    diag = TeacherDiagnostic(
        teacher_id=user.id,
        title=(body.title or "").strip() or f"فهم‌سنجی {concept.name}",
        subject=concept.subject,
        grade=classroom.grade if classroom.grade is not None else concept.grade,
        topic_id=concept.topic or "",
        topic_title=concept.name or "",
        concept_id=concept.id,
        stages_payload=stages_payload,
        model_name="question-bank",
        generation_cost_usd=0.0,
    )
    db.add(diag)
    db.flush()

    assignments: list[DiagnosticAssignment] = []
    for student in students:
        row = DiagnosticAssignment(
            teacher_id=user.id,
            teacher_diagnostic_id=diag.id,
            student_id=student.id,
            student_name=(student.full_name or "").strip() or student.username,
            subject=concept.subject,
            grade=diag.grade if diag.grade is not None else student.grade,
            topic_id=diag.topic_id,
            topic_title=diag.topic_title,
            concept_id=concept.id,
            status="pending",
        )
        db.add(row)
        assignments.append(row)

    db.commit()
    db.refresh(diag)
    for row in assignments:
        db.refresh(row)

    return {
        "message": "فهم‌سنجی از بانک سؤال‌ها ساخته و برای کلاس تجویز شد.",
        "diagnostic": diag.to_public_dict(),
        "assignment_count": len(assignments),
        "assignment_ids": [a.id for a in assignments],
        "assignments": [a.to_public_dict() for a in assignments],
    }

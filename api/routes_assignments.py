"""تکالیفِ فهم‌سنجیِ معلم — ساخت، فهرست و اتصالِ نتیجهٔ آزمون.

قرارداد:
  * معلم برای یک دانش‌آموز یک مبحث تعیین می‌کند → وضعیت ``pending``.
  * دانش‌آموز آزمونِ همان مبحث را می‌دهد.
  * با ثبتِ نهاییِ آزمون، تکلیف خودکار ``completed`` می‌شود و
    ``session_id`` به آن می‌خورد (بدونِ نیاز به کلیکِ اضافه).
  * مسیرِ دستیِ ``link-session`` هم برای پیوند دادنِ آزمونِ قدیمی مانده است.

هیچ نمره/درصدی در این مدل نیست — فقط وضعیتِ انجام.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from api.routes_auth import get_current_user, require_roles
from api.services.question_bank_sync import add_bank_items, items_for_diagnostic
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.concept import Concept
from models.database import get_db
from config import settings
from models.question import AssessmentSession, Question
from models.school import ClassroomTeacher
from models.user import User

router = APIRouter(prefix="/api", tags=["assignments"])


def _get_teacher_allowed_subjects(teacher_user: User, db: Session) -> set[str]:
    """دروسِ مجازِ یک دبیر: دروسِ کلاس‌های تخصیص‌یافته + درسِ تخصصیِ پروفایل.

    اسلاگ‌ها برای مقایسهٔ مقاوم به حروفِ بزرگ/کوچک و فاصله‌های اضافی نرمال
    می‌شوند تا «Geometry» و «geometry » یک درس شمرده شوند.
    """
    subjects: set[str] = set()
    rows = (
        db.query(ClassroomTeacher.subject)
        .filter(ClassroomTeacher.teacher_id == teacher_user.id)
        .all()
    )
    for (subject,) in rows:
        normalized = str(subject or "").strip().lower()
        if normalized:
            subjects.add(normalized)

    profile_subject = str(teacher_user.subject or "").strip().lower()
    if profile_subject:
        subjects.add(profile_subject)
    return subjects

class AssignmentIn(BaseModel):
    student_id: int = Field(gt=0)
    subject: str = Field(default="", max_length=64)
    grade: Optional[int] = Field(default=None, ge=1, le=12)
    topic_id: str = Field(default="", max_length=64)
    topic_title: str = Field(min_length=2, max_length=300)
    concept_id: Optional[int] = None
    note: Optional[str] = Field(default=None, max_length=2000)


class LinkSessionIn(BaseModel):
    session_id: int = Field(gt=0)


def _get_assignment_or_404(db: Session, assignment_id: str) -> DiagnosticAssignment:
    assignment = db.query(DiagnosticAssignment).filter(DiagnosticAssignment.id == assignment_id).first()
    if assignment is None:
        raise HTTPException(status_code=404, detail="تکلیف پیدا نشد.")
    return assignment


def _student_or_404(db: Session, student_id: int) -> User:
    student = db.query(User).filter(User.id == student_id, User.role == "student").first()
    if student is None:
        raise HTTPException(status_code=404, detail="دانش‌آموز پیدا نشد.")
    return student


def complete_assignments_for_session(db: Session, session: AssessmentSession) -> int:
    """هر تکلیفی که به این جلسه مربوط است را ``completed`` می‌کند.

    دو مسیرِ شناسایی:
      ۱. ``assignment_id`` که هنگامِ شروعِ آزمون در ``current_hypotheses``
         ذخیره شده است (آزمونِ ساخته‌شده از روی تکلیف).
      ۲. تکلیفی که ``session_id``اش از قبل به این جلسه وصل شده است.
    تابع idempotent است و commit نمی‌کند؛ فراخوان مسئولِ commit است.
    """
    if session is None or getattr(session, "id", None) is None:
        return 0

    assignment_ids: set[str] = set()
    for entry in session.current_hypotheses or []:
        if not isinstance(entry, dict):
            continue
        if entry.get("type") == "assignment" and entry.get("assignment_id"):
            assignment_ids.add(str(entry["assignment_id"]))
        # سازگاری: ممکن است شناسه در trigger_detail هم آمده باشد.
    try:
        import json

        detail = json.loads(session.trigger_detail or "{}")
        if isinstance(detail, dict) and detail.get("assignment_id"):
            assignment_ids.add(str(detail["assignment_id"]))
    except Exception:  # noqa: BLE001 - trigger_detail همیشه JSON نیست
        pass

    candidates = {
        a.id: a
        for a in db.query(DiagnosticAssignment)
        .filter(DiagnosticAssignment.session_id == session.id)
        .all()
    }
    if assignment_ids:
        for a in (
            db.query(DiagnosticAssignment)
            .filter(DiagnosticAssignment.id.in_(assignment_ids))
            .all()
        ):
            candidates[a.id] = a

    meta = next(
        (h for h in (session.current_hypotheses or []) if isinstance(h, dict) and h.get("type") == "exam_meta"),
        {},
    )
    tier = meta.get("tier") or meta.get("mastery_status") if isinstance(meta, dict) else None

    now = datetime.utcnow()
    completed = 0
    for assignment in candidates.values():
        if assignment.student_id != session.student_id:
            continue
        assignment.session_id = session.id
        assignment.status = "completed"
        if tier and not assignment.tier:
            assignment.tier = str(tier)[:40]
        if assignment.completed_at is None:
            assignment.completed_at = now
        completed += 1
    return completed


# ─────────────────────────── معلم ───────────────────────────
@router.post("/teacher/assignments", status_code=status.HTTP_201_CREATED)
def create_assignment(
    body: AssignmentIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """ساختِ تکلیفِ فهم‌سنجی برای یک دانش‌آموز."""
    student = _student_or_404(db, body.student_id)

    if body.concept_id is not None:
        concept = db.query(Concept).filter(Concept.id == body.concept_id).first()
        if concept is None:
            raise HTTPException(status_code=404, detail="مفهومِ انتخاب‌شده پیدا نشد.")

    assignment = DiagnosticAssignment(
        teacher_id=user.id,
        student_id=student.id,
        student_name=(student.full_name or "").strip() or student.username,
        subject=(body.subject or "").strip(),
        grade=body.grade if body.grade is not None else student.grade,
        topic_id=(body.topic_id or "").strip(),
        topic_title=body.topic_title.strip(),
        concept_id=body.concept_id,
        status="pending",
        note=(body.note or "").strip() or None,
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    return assignment.to_public_dict()


@router.get("/teacher/assignments")
def list_teacher_assignments(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """تکالیفِ ساختهٔ همین معلم، تازه‌ترین اول.

    مدیر/کادر مدرسه همهٔ تکالیف را می‌بینند تا پیگیریِ کلِ مدرسه ممکن باشد.
    """
    query = db.query(DiagnosticAssignment)
    if user.role == "teacher":
        query = query.filter(DiagnosticAssignment.teacher_id == user.id)
    rows = query.order_by(DiagnosticAssignment.created_at.desc(), DiagnosticAssignment.id.desc()).all()
    return {"count": len(rows), "assignments": [a.to_public_dict() for a in rows]}


def _student_view(assignment: DiagnosticAssignment) -> dict:
    """نمای دانش‌آموز — شناسهٔ معلم لازم نیست."""
    data = assignment.to_public_dict()
    data.pop("teacher_id", None)
    return data


def _student_view_with_teacher(db: Session, assignment: DiagnosticAssignment) -> dict:
    data = _student_view(assignment)
    teacher = db.query(User).filter(User.id == assignment.teacher_id).first()
    data["teacher_name"] = (
        (teacher.full_name or "").strip() or teacher.username if teacher else None
    )
    return data


def _student_payload(stages_payload: dict | None) -> dict | None:
    """قالبِ آمادهٔ سؤال را برای دانش‌آموز پاک‌سازی می‌کند.

    ``stages_payload`` کامل فقط برای معلم/ارزیاب است؛ کلیدِ گزینه‌ها،
    ``expected_logic`` و ``rubric`` هرگز به مرورگرِ دانش‌آموز نمی‌رود.
    """
    if not isinstance(stages_payload, dict):
        return None
    clean_questions = []
    for q in stages_payload.get("questions") or []:
        if not isinstance(q, dict):
            continue
        clean_questions.append(
            {
                "order": q.get("order"),
                "exam_type": q.get("exam_type"),
                "stage": q.get("stage"),
                "stage_slot": q.get("stage_slot"),
                "stage_title": q.get("stage_title"),
                "text": q.get("text"),
                "options": q.get("options"),
                "forbidden_words": q.get("forbidden_words") or [],
                "difficulty": q.get("difficulty"),
                "cognitive_type": q.get("cognitive_type"),
            }
        )
    return {
        "kind": stages_payload.get("kind"),
        "stage_count": stages_payload.get("stage_count"),
        "question_count": len(clean_questions),
        "questions": clean_questions,
    }


# ─────────────────────────── دانش‌آموز ───────────────────────────
@router.get("/student/assigned-diagnostics")
def list_student_assignments(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """تکالیفِ همان دانش‌آموز — در انتظار و انجام‌شده، تازه‌ترین اول."""
    if user.role != "student":
        raise HTTPException(status_code=403, detail="این بخش مخصوص دانش‌آموزان است.")
    rows = (
        db.query(DiagnosticAssignment)
        .filter(DiagnosticAssignment.student_id == user.id)
        .order_by(DiagnosticAssignment.created_at.desc(), DiagnosticAssignment.id.desc())
        .all()
    )
    diag_ids = {a.teacher_diagnostic_id for a in rows if a.teacher_diagnostic_id}
    diags = (
        {
            d.id: d
            for d in db.query(TeacherDiagnostic).filter(TeacherDiagnostic.id.in_(diag_ids)).all()
        }
        if diag_ids
        else {}
    )

    teacher_ids = {a.teacher_id for a in rows}
    teachers = (
        {u.id: u for u in db.query(User).filter(User.id.in_(teacher_ids)).all()}
        if teacher_ids
        else {}
    )

    def view(a: DiagnosticAssignment) -> dict:
        data = _student_view(a)
        diag = diags.get(a.teacher_diagnostic_id) if a.teacher_diagnostic_id else None
        teacher = teachers.get(a.teacher_id)
        data["teacher_name"] = (
            (teacher.full_name or "").strip() or teacher.username if teacher else None
        )
        data["diagnostic_title"] = diag.title if diag else None
        data["stages_payload"] = _student_payload(diag.stages_payload) if diag else None
        return data

    pending = [view(a) for a in rows if a.status in ("pending", "in_progress")]
    completed = [view(a) for a in rows if a.status == "completed"]
    return {
        "count": len(rows),
        "pending_count": len(pending),
        "completed_count": len(completed),
        "assignments": [view(a) for a in rows],
        "pending": pending,
        "completed": completed,
    }


# ─────────────────────── اتصالِ نتیجهٔ آزمون ───────────────────────
@router.post("/assignments/{assignment_id}/link-session")
def link_assignment_session(
    assignment_id: str,
    body: LinkSessionIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """جلسهٔ آزمون را به تکلیف وصل و آن را ``completed`` می‌کند.

    اعتبارسنجی‌ها: تکلیف وجود دارد، کاربر مالک/مدیر است، جلسه وجود دارد و
    متعلق به همان دانش‌آموز است. اتصال دوباره به همان جلسه idempotent است.
    """
    assignment = _get_assignment_or_404(db, assignment_id)
    if user.role == "teacher" and assignment.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="این تکلیف مالِ شما نیست.")

    session = (
        db.query(AssessmentSession)
        .filter(AssessmentSession.id == body.session_id)
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="جلسهٔ آزمون پیدا نشد.")
    if session.student_id != assignment.student_id:
        raise HTTPException(status_code=422, detail="این جلسه متعلق به دانش‌آموزِ این تکلیف نیست.")

    assignment.session_id = session.id
    assignment.status = "completed"
    if assignment.completed_at is None:
        assignment.completed_at = datetime.utcnow()
    db.commit()
    db.refresh(assignment)
    return assignment.to_public_dict()


# ═══════════════════════════════════════════════════════════════════════════
# قالبِ مشترکِ تشخیصیِ معلم (TeacherDiagnostic) و توزیعِ کلاسی
# ═══════════════════════════════════════════════════════════════════════════


class GenerateAndAssignIn(BaseModel):
    subject: str = Field(min_length=1, max_length=64)
    grade: Optional[int] = Field(default=None, ge=1, le=12)
    topic_id: str = Field(default="", max_length=64)
    topic_title: str = Field(min_length=2, max_length=300)
    title: str = Field(default="", max_length=300)
    target_student_ids: list[int] = Field(min_length=1, max_length=200)
    concept_id: Optional[int] = None
    # برای سازگاری با کلاینت‌هایی که teacher_id می‌فرستند؛ همیشه از توکن
    # معتبر استفاده می‌شود و اگر مغایر باشد رد می‌شود.
    teacher_id: Optional[int] = None


def _question_snapshot(question, order: int) -> dict:
    """یک Question (ساخته‌شدهٔ موتورِ زنجیره) را به snapshotِ JSON تبدیل می‌کند.

    کلیدِ صحیح و rubric کامل این‌جا می‌مانند تا دفترچه بدونِ فراخوانیِ دوبارهٔ
    مدل قابلِ پخش باشد؛ در APIِ دانش‌آموز، ``correct_option_index`` حذف می‌شود.
    """
    rubric = dict(question.rubric or {})
    return {
        "order": order,
        "exam_type": question.question_type,
        "difficulty": question.difficulty,
        "cognitive_type": question.cognitive_type,
        "stage": rubric.get("stage"),
        "stage_slot": rubric.get("stage_slot"),
        "stage_title": rubric.get("stage_title"),
        "text": question.text,
        "options": rubric.get("options"),
        "correct_option_index": rubric.get("correct_option_index"),
        "forbidden_words": rubric.get("forbidden_words") or [],
        "expected_logic": rubric.get("expected_logic"),
        "mapped_propositions": list(question.mapped_propositions or []),
        "mapped_misconceptions": list(question.mapped_misconceptions or []),
        "rubric": rubric,
    }


def _resolve_concept(
    db: Session,
    *,
    subject: str,
    grade: Optional[int],
    topic_id: str,
    topic_title: str,
    concept_id: Optional[int],
) -> Concept:
    """مفهومِ متناظر با تکلیف را پیدا (یا می‌سازد) تا موتور سؤال بتواند اجرا شود."""
    if concept_id is not None:
        concept = db.query(Concept).filter(Concept.id == concept_id).first()
        if concept is None:
            raise HTTPException(status_code=404, detail="مفهومِ انتخاب‌شده پیدا نشد.")
        return concept

    topic_key = (topic_id or "").strip() or topic_title.strip()
    concept = (
        db.query(Concept)
        .filter(Concept.subject == subject, Concept.topic == topic_key)
        .first()
    )
    if concept is not None:
        return concept

    concept = Concept(
        subject=subject,
        grade=grade or 10,
        topic=topic_key[:100],
        name=topic_title.strip()[:200],
        chapter="",
        core_propositions=[],
        common_misconceptions=[],
        target_behaviors=[],
    )
    db.add(concept)
    db.flush()
    return concept


def _owned_diagnostic_or_404(db: Session, user: User, diag_id: str) -> TeacherDiagnostic:
    diag = db.query(TeacherDiagnostic).filter(TeacherDiagnostic.id == diag_id).first()
    if diag is None:
        raise HTTPException(status_code=404, detail="آزمونِ تشخیصی پیدا نشد.")
    if user.role == "teacher" and diag.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="این آزمون مالِ شما نیست.")
    return diag


async def create_diagnostic_and_assign(
    db: Session,
    *,
    teacher_id: int,
    subject: str,
    grade: Optional[int],
    topic_id: str,
    topic_title: str,
    title: str,
    target_student_ids: list[int],
    concept_id: Optional[int] = None,
) -> tuple[TeacherDiagnostic, list[DiagnosticAssignment]]:
    """هستهٔ مشترکِ «تولید یک‌باره + توزیع» — هم از درخواستِ مستقیم معلم، هم از
    تجویزِ خودکارِ آزمونِ تستی صدا زده می‌شود."""
    target_ids = list(dict.fromkeys(int(sid) for sid in target_student_ids))
    if not target_ids:
        raise HTTPException(status_code=422, detail="حداقل یک دانش‌آموز لازم است.")

    students = db.query(User).filter(User.id.in_(target_ids), User.role == "student").all()
    found = {s.id for s in students}
    missing = [sid for sid in target_ids if sid not in found]
    if missing:
        raise HTTPException(
            status_code=404, detail=f"دانش‌آموز پیدا نشد: {', '.join(map(str, missing))}"
        )

    concept = _resolve_concept(
        db,
        subject=subject.strip(),
        grade=grade,
        topic_id=topic_id,
        topic_title=topic_title,
        concept_id=concept_id,
    )

    from ai.question_generator import generate_test_booklet

    try:
        questions, model_name, cost = await generate_test_booklet(concept)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"تولیدِ سؤال ناموفق بود: {exc}") from exc
    if not questions:
        raise HTTPException(status_code=502, detail="هیچ سؤالی تولید نشد؛ دوباره تلاش کنید.")

    snapshots = [_question_snapshot(q, i + 1) for i, q in enumerate(questions)]
    stages_payload = {
        "kind": "teacher_diagnostic_5stage",
        "stage_count": 5,
        "question_count": len(snapshots),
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
        teacher_id=teacher_id,
        title=(title or "").strip() or f"فهم‌سنجی {concept.name}",
        subject=concept.subject,
        grade=grade if grade is not None else concept.grade,
        topic_id=topic_id or concept.topic,
        topic_title=topic_title or concept.name,
        concept_id=concept.id,
        stages_payload=stages_payload,
        model_name=model_name,
        generation_cost_usd=float(cost or 0.0),
    )
    db.add(diag)
    db.flush()

    assignments = []
    for student in students:
        row = DiagnosticAssignment(
            teacher_id=teacher_id,
            teacher_diagnostic_id=diag.id,
            student_id=student.id,
            student_name=(student.full_name or "").strip() or student.username,
            subject=concept.subject,
            grade=grade if grade is not None else student.grade,
            topic_id=diag.topic_id,
            topic_title=diag.topic_title,
            concept_id=concept.id,
            status="pending",
        )
        db.add(row)
        assignments.append(row)

    # ثبتِ سؤال‌های فهم‌سنجیِ تازه در بانکِ دائمیِ سؤال (در همان تراکنش).
    add_bank_items(db, items_for_diagnostic(db, diag))

    db.commit()
    db.refresh(diag)
    return diag, assignments


@router.post("/teacher/diagnostics/generate-and-assign", status_code=status.HTTP_201_CREATED)
async def generate_and_assign(
    body: GenerateAndAssignIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """تولیدِ **یک‌بارهٔ** زنجیرهٔ ۵ مرحله‌ای و توزیعِ آن به کلِ دانش‌آموزانِ هدف."""
    if body.teacher_id is not None and body.teacher_id != user.id:
        raise HTTPException(status_code=403, detail="شناسهٔ معلم با نشستِ فعلی هم‌خوان نیست.")

    if user.role == "teacher" and body.subject.strip().lower() not in _get_teacher_allowed_subjects(user, db):
        raise HTTPException(
            status_code=403,
            detail="شما فقط مجاز به تجویز فهم‌سنجی در درس تخصصی خود هستید.",
        )

    diag, assignments = await create_diagnostic_and_assign(
        db,
        teacher_id=user.id,
        subject=body.subject,
        grade=body.grade,
        topic_id=body.topic_id,
        topic_title=body.topic_title,
        title=body.title,
        target_student_ids=body.target_student_ids,
        concept_id=body.concept_id,
    )
    return {
        "diagnostic": diag.to_public_dict(),
        "assignment_count": len(assignments),
        "assignment_ids": [a.id for a in assignments],
    }


def _diag_stats(db: Session, diag_id: str) -> dict:
    rows = (
        db.query(DiagnosticAssignment)
        .filter(DiagnosticAssignment.teacher_diagnostic_id == diag_id)
        .all()
    )
    completed = [r for r in rows if r.status == "completed"]
    scores = [r.score for r in completed if r.score is not None]
    return {
        "total_assigned": len(rows),
        "pending_count": sum(1 for r in rows if r.status == "pending"),
        "in_progress_count": sum(1 for r in rows if r.status == "in_progress"),
        "completed_count": len(completed),
        "average_score": round(sum(scores) / len(scores), 2) if scores else None,
    }


@router.get("/teacher/diagnostics")
def list_diagnostics(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """قالب‌های تشخیصیِ ساخته‌شده با آمارِ تجمیعیِ هر کدام."""
    query = db.query(TeacherDiagnostic)
    if user.role == "teacher":
        query = query.filter(TeacherDiagnostic.teacher_id == user.id)
    diags = query.order_by(TeacherDiagnostic.created_at.desc(), TeacherDiagnostic.id.desc()).all()
    return {
        "count": len(diags),
        "diagnostics": [{**d.to_public_dict(), "stats": _diag_stats(db, d.id)} for d in diags],
    }


@router.get("/teacher/diagnostics/{diag_id}/results")
def diagnostic_results(
    diag_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("teacher", "admin", "school_staff")),
):
    """نتیجهٔ همهٔ دانش‌آموزانِ یک قالب — برای مقایسهٔ کلاسی."""
    diag = _owned_diagnostic_or_404(db, user, diag_id)
    rows = (
        db.query(DiagnosticAssignment)
        .filter(DiagnosticAssignment.teacher_diagnostic_id == diag.id)
        .order_by(DiagnosticAssignment.created_at.asc())
        .all()
    )
    results = [
        {
            "assignment_id": r.id,
            "student_id": r.student_id,
            "student_name": r.student_name,
            "status": r.status,
            "session_id": r.session_id,
            "score": r.score,
            "tier": r.tier,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "completed_at": r.completed_at.isoformat() if r.completed_at else None,
        }
        for r in rows
    ]
    tiers: dict[str, int] = {}
    for r in results:
        if r["tier"]:
            tiers[r["tier"]] = tiers.get(r["tier"], 0) + 1
    return {
        "diagnostic": diag.to_public_dict(),
        "summary": {**_diag_stats(db, diag.id), "tier_distribution": tiers},
        "results": results,
    }


class CompleteAssignmentIn(BaseModel):
    session_id: Optional[int] = Field(default=None, gt=0)
    score: Optional[float] = Field(default=None, ge=0, le=100)
    tier: Optional[str] = Field(default=None, max_length=40)


@router.post("/student/assigned-diagnostics/{assignment_id}/complete")
def complete_student_assignment(
    assignment_id: str,
    body: CompleteAssignmentIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """ثبتِ پایانِ تکلیف توسط دانش‌آموز: وضعیت، جلسه، نمره و tier.

    اگر ``score``/``tier`` فرستاده نشود، از گزارشِ ذخیره‌شدهٔ همان جلسه
    برداشته می‌شود (بدونِ فراخوانیِ تازهٔ مدل). تابع idempotent است.
    """
    if user.role != "student":
        raise HTTPException(status_code=403, detail="این بخش مخصوص دانش‌آموزان است.")

    assignment = _get_assignment_or_404(db, assignment_id)
    if assignment.student_id != user.id:
        raise HTTPException(status_code=403, detail="این تکلیف برای شما ثبت نشده است.")

    session = None
    if body.session_id is not None:
        session = (
            db.query(AssessmentSession)
            .filter(AssessmentSession.id == body.session_id)
            .first()
        )
        if session is None:
            raise HTTPException(status_code=404, detail="جلسهٔ آزمون پیدا نشد.")
        if session.student_id != user.id:
            raise HTTPException(status_code=403, detail="این جلسه متعلق به شما نیست.")
    elif assignment.session_id is not None:
        session = (
            db.query(AssessmentSession)
            .filter(AssessmentSession.id == assignment.session_id)
            .first()
        )

    score = body.score
    tier = (body.tier or "").strip() or None
    if session is not None and (score is None or tier is None):
        try:
            from reports.exam_report import build_exam_report

            report = build_exam_report(db, session)
            tier = tier or report.get("tier") or report.get("mastery_status")
            if score is None:
                raw = report.get("score")
                if isinstance(raw, (int, float)):
                    score = float(raw)
        except Exception:  # noqa: BLE001 - گزارش نباید ثبتِ نتیجه را بشکند
            pass

    assignment.status = "completed"
    if session is not None:
        assignment.session_id = session.id
    if score is not None:
        assignment.score = float(score)
    if tier:
        assignment.tier = str(tier)[:40]
    if assignment.completed_at is None:
        assignment.completed_at = datetime.utcnow()

    db.commit()
    db.refresh(assignment)
    return assignment.to_public_dict()


def _question_rows_from_payload(concept_id: int, diag: TeacherDiagnostic) -> list[Question]:
    """۱۰ سؤالِ ذخیره‌شده را به ردیف‌های Question تبدیل می‌کند — بدونِ فراخوانیِ مدل."""
    rows: list[Question] = []
    for snap in (diag.stages_payload or {}).get("questions") or []:
        if not isinstance(snap, dict) or not snap.get("text"):
            continue
        rubric = dict(snap.get("rubric") or {})
        for key in (
            "stage",
            "stage_slot",
            "stage_title",
            "options",
            "correct_option_index",
            "forbidden_words",
            "expected_logic",
        ):
            if rubric.get(key) is None and snap.get(key) is not None:
                rubric[key] = snap.get(key)
        rows.append(
            Question(
                concept_id=concept_id,
                text=str(snap.get("text")),
                question_type=str(snap.get("exam_type") or "conceptual"),
                difficulty=str(snap.get("difficulty") or "medium"),
                cognitive_type=str(snap.get("cognitive_type") or "conceptual"),
                rubric=rubric,
                mapped_propositions=list(snap.get("mapped_propositions") or []),
                mapped_misconceptions=list(snap.get("mapped_misconceptions") or []),
                source="ai_generated",
                ai_model_used=diag.model_name,
                generation_cost_usd=0.0,
            )
        )
    return rows


@router.post("/student/assigned-diagnostics/{assignment_id}/start")
def start_assigned_diagnostic(
    assignment_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """شروعِ آزمون از روی الگویِ ذخیره‌شدهٔ معلم — بدونِ هیچ فراخوانیِ تازهٔ مدل.

    سؤال‌ها به Question تبدیل و به یک جلسهٔ واقعی وصل می‌شوند، تا همان
    ExamRoom و همان تحلیلِ Cross-Check همیشگی اجرا شود. اگر جلسهٔ فعالی
    از قبل ساخته شده باشد، همان برگردانده می‌شود (ادامه، نه ساختِ دوباره).
    """
    if user.role != "student":
        raise HTTPException(status_code=403, detail="این بخش مخصوص دانش‌آموزان است.")

    assignment = _get_assignment_or_404(db, assignment_id)
    if assignment.student_id != user.id:
        raise HTTPException(status_code=403, detail="این تکلیف برای شما ثبت نشده است.")
    if assignment.status == "completed":
        raise HTTPException(status_code=422, detail="این فهم‌سنجی قبلاً ثبت شده است.")

    diag = (
        db.query(TeacherDiagnostic)
        .filter(TeacherDiagnostic.id == assignment.teacher_diagnostic_id)
        .first()
        if assignment.teacher_diagnostic_id
        else None
    )
    if diag is None:
        raise HTTPException(status_code=422, detail="برای این تکلیف الگوی سؤالی ذخیره نشده است.")

    from api.routes_assessment import _question_to_exam_dict

    # ── ادامهٔ جلسهٔ نیمه‌تمام ──
    if assignment.session_id:
        existing = (
            db.query(AssessmentSession)
            .filter(AssessmentSession.id == assignment.session_id, AssessmentSession.student_id == user.id)
            .first()
        )
        if existing is not None and existing.status in ("active", "paused"):
            booklet_ids = [
                qid
                for h in (existing.current_hypotheses or [])
                if isinstance(h, dict) and h.get("type") == "exam_booklet"
                for qid in (h.get("question_ids") or [])
            ]
            questions = (
                db.query(Question).filter(Question.id.in_(booklet_ids)).all()
                if booklet_ids
                else []
            )
            position = {qid: i for i, qid in enumerate(booklet_ids)}
            questions.sort(key=lambda q: position.get(q.id, 0))
            return {
                "session_id": existing.id,
                "assignment": _student_view_with_teacher(db, assignment),
                "questions": [_question_to_exam_dict(q, i + 1) for i, q in enumerate(questions)],
                "resumed": True,
            }

    concept = _resolve_concept(
        db,
        subject=diag.subject,
        grade=diag.grade,
        topic_id=diag.topic_id,
        topic_title=diag.topic_title,
        concept_id=diag.concept_id,
    )
    rows = _question_rows_from_payload(concept.id, diag)
    if not rows:
        raise HTTPException(status_code=422, detail="الگوی سؤالیِ این تکلیف خالی است.")
    for row in rows:
        db.add(row)
    db.flush()

    session = AssessmentSession(
        student_id=user.id,
        trigger_type="topic_selection",
        trigger_detail=(
            f'{{"kind":"exam_booklet","source":"teacher_diagnostic",'
            f'"assignment_id":"{assignment.id}","diagnostic_id":"{diag.id}"}}'
        ),
        concept_id=concept.id,
        status="active",
        time_limit_seconds=settings.SESSION_TIME_LIMIT_SECONDS,
        evidence_log=[],
        current_hypotheses=[
            {"type": "assignment", "assignment_id": assignment.id},
            {
                "type": "exam_booklet",
                "question_ids": [q.id for q in rows],
                "ai_model_used": diag.model_name,
                "generation_cost_usd": 0.0,
                "source": "teacher_diagnostic",
                "diagnostic_id": diag.id,
            },
        ],
    )
    db.add(session)
    db.flush()

    assignment.session_id = session.id
    assignment.status = "in_progress"
    db.commit()
    db.refresh(session)

    return {
        "session_id": session.id,
        "assignment": _student_view_with_teacher(db, assignment),
        "questions": [_question_to_exam_dict(q, i + 1) for i, q in enumerate(rows)],
        "resumed": False,
    }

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
from models.assignment import DiagnosticAssignment
from models.concept import Concept
from models.database import get_db
from models.question import AssessmentSession
from models.user import User

router = APIRouter(prefix="/api", tags=["assignments"])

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

    now = datetime.utcnow()
    completed = 0
    for assignment in candidates.values():
        if assignment.student_id != session.student_id:
            continue
        assignment.session_id = session.id
        assignment.status = "completed"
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
    pending = [_student_view(a) for a in rows if a.status == "pending"]
    completed = [_student_view(a) for a in rows if a.status == "completed"]
    return {
        "count": len(rows),
        "pending_count": len(pending),
        "completed_count": len(completed),
        "assignments": [_student_view(a) for a in rows],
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

"""فاز ۴۸ — داشبوردِ مدیرِ کلِ پلتفرم: پایشِ چندمدرسه‌ای، متریک‌ها و مصرفِ هوش مصنوعی.

این router فقط برای نقشِ ``super_admin`` است (بقیهٔ نقش‌ها ۴۰۳ می‌گیرند):

* ``GET /api/super-admin/overview`` — جمعِ کلِ پلتفرم.
* ``GET /api/super-admin/schools`` — فهرستِ همهٔ مدرسه‌ها با متریک‌های هرکدام.
* ``GET /api/super-admin/schools/{school_id}`` — بازرسیِ تفصیلیِ یک مدرسه.

نکتهٔ معماری: جدول‌های ``exams``، ``teacher_diagnostics``، ``diagnostic_assignments``
و ``exam_submissions`` ستونِ ``school_id`` ندارند؛ انتسابِ هر رکورد به مدرسه از راهِ
``User.school_id`` انجام می‌شود — سمتِ معلم با ``teacher_id`` و سمتِ دانش‌آموز با
``student_id``. برای پرهیز از N+1، همهٔ تجمیع‌ها با query های grouped محاسبه و
سپس در پایتون به‌ازای هر مدرسه جمع می‌شوند.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from api.routes_auth import require_roles
from api.services.currency import get_live_usd_rate_toman, get_rate_updated_at
from models.ai_log import AIUsageLog
from models.assignment import DiagnosticAssignment, TeacherDiagnostic
from models.database import get_db
from models.exam import Exam, ExamSubmission
from models.question import AssessmentSession
from models.school import Classroom, ClassroomTeacher, School
from models.support import TICKET_STATUSES, TICKET_TYPES, UserFeedbackTicket
from models.user import ROLE_STUDENT, ROLE_SUPER_ADMIN, ROLE_TEACHER, User

router = APIRouter(prefix="/api/super-admin", tags=["super-admin"])

_SUPER_ADMIN_ONLY = require_roles(ROLE_SUPER_ADMIN)

# نرخِ تخمینیِ هر فراخوانیِ مدل — برای رکوردهایی که هزینهٔ ثبت‌شده‌شان صفر/خالی است.
_ESTIMATED_COST_PER_CALL_USD = 0.002


# ─────────────────────────── کمک‌تابع‌ها ───────────────────────────
def _round_usd(value: float) -> float:
    return round(float(value or 0.0), 6)


def _teacher_ids_by_school(db: Session) -> Dict[str, Set[int]]:
    """مجموعهٔ شناسهٔ دبیرانِ هر مدرسه.

    دبیر دو مسیرِ عضویت دارد: تخصیص به کلاسِ مدرسه در ``classroom_teachers``، یا
    عضویتِ سازمانی از راهِ ``users.school_id``. هر دو مسیر جمع می‌شوند.
    """
    mapping: Dict[str, Set[int]] = defaultdict(set)
    rows = (
        db.query(Classroom.school_id, ClassroomTeacher.teacher_id)
        .join(ClassroomTeacher, ClassroomTeacher.classroom_id == Classroom.id)
        .all()
    )
    for school_id, teacher_id in rows:
        if school_id and teacher_id:
            mapping[school_id].add(teacher_id)
    rows = (
        db.query(User.school_id, User.id)
        .filter(User.role == ROLE_TEACHER, User.school_id.isnot(None))
        .all()
    )
    for school_id, teacher_id in rows:
        if school_id and teacher_id:
            mapping[school_id].add(teacher_id)
    return mapping


def _student_ids_by_school(db: Session) -> Dict[str, Set[int]]:
    mapping: Dict[str, Set[int]] = defaultdict(set)
    rows = (
        db.query(User.school_id, User.id)
        .filter(User.role == ROLE_STUDENT, User.school_id.isnot(None))
        .all()
    )
    for school_id, student_id in rows:
        if school_id and student_id:
            mapping[school_id].add(student_id)
    return mapping


def _session_stats_by_school(db: Session) -> Dict[str, Dict[str, int]]:
    """فهم‌سنجی‌های دانش‌آموزان به‌ تفکیکِ مدرسه — مستقل از کلاس.

    هر سشن به مدرسه‌ای وصل می‌شود که خودش در لحظهٔ شروع ثبت کرده
    (``assessment_sessions.school_id``)؛ برای سشن‌های قدیمیِ بدونِ این ستون،
    مسیرِ جایگزینِ ``User.school_id`` استفاده می‌شود. خروجی: به‌ازای هر
    شناسهٔ مدرسه، ``{"completed": n, "started": m}``.
    """
    school_key = func.coalesce(AssessmentSession.school_id, User.school_id)
    stats: Dict[str, Dict[str, int]] = defaultdict(lambda: {"completed": 0, "started": 0})
    rows = (
        db.query(school_key, AssessmentSession.status, func.count(AssessmentSession.id))
        .join(User, User.id == AssessmentSession.student_id)
        .group_by(school_key, AssessmentSession.status)
        .all()
    )
    for school_id, sess_status, count in rows:
        if not school_id:
            continue
        stats[school_id]["started"] += int(count or 0)
        if sess_status == "completed":
            stats[school_id]["completed"] += int(count or 0)
    return stats


def _diagnostic_stats_by_teacher(db: Session):
    """به‌ازای هر دبیر: تعدادِ تولید، جمعِ هزینه و مدل‌های استفاده‌شده."""
    counts: Dict[int, int] = defaultdict(int)
    costs: Dict[int, float] = defaultdict(float)
    models: Dict[int, Set[str]] = defaultdict(set)

    rows = (
        db.query(
            TeacherDiagnostic.teacher_id,
            func.count(TeacherDiagnostic.id),
            func.coalesce(func.sum(TeacherDiagnostic.generation_cost_usd), 0.0),
        )
        .group_by(TeacherDiagnostic.teacher_id)
        .all()
    )
    for teacher_id, count, cost in rows:
        counts[teacher_id] = int(count or 0)
        costs[teacher_id] = float(cost or 0.0)

    rows = (
        db.query(TeacherDiagnostic.teacher_id, TeacherDiagnostic.model_name)
        .filter(TeacherDiagnostic.model_name.isnot(None))
        .distinct()
        .all()
    )
    for teacher_id, model_name in rows:
        if model_name:
            models[teacher_id].add(model_name)
    return counts, costs, models


def _sum_for(ids: Set[int], mapping: Dict[int, float]) -> float:
    return float(sum(float(mapping.get(i, 0) or 0) for i in ids))


def _ai_log_stats_by_school(db: Session) -> Dict[str, Dict[str, Any]]:
    """مصرفِ واقعیِ هوش مصنوعی به تفکیکِ مدرسه از لاگ‌های ``ai_usage_logs``.

    انتسابِ هر لاگ به مدرسه با COALESCE انجام می‌شود: ابتدا ``school_id``ِ
    ثبت‌شده روی خودِ لاگ و در نبودش، ``users.school_id``ِ کاربرِ فراخوانی‌کننده.
    این‌طوری لاگ‌های قدیمیِ بدونِ school_id ولی با user_id هم به مدرسه‌شان
    می‌رسند. خروجی: شناسهٔ مدرسه →
    ``{"calls", "cost_usd", "zero_cost_calls", "models"}``.
    """
    school_key = func.coalesce(AIUsageLog.school_id, User.school_id)
    stats: Dict[str, Dict[str, Any]] = {}
    rows = (
        db.query(
            school_key,
            func.count(AIUsageLog.id),
            func.coalesce(func.sum(AIUsageLog.cost_usd), 0.0),
            func.sum(
                case(
                    (func.coalesce(AIUsageLog.cost_usd, 0.0) <= 0.0, 1),
                    else_=0,
                )
            ),
        )
        .outerjoin(User, User.id == AIUsageLog.user_id)
        .group_by(school_key)
        .all()
    )
    for school_id, calls, cost, zero_cost in rows:
        if not school_id:
            continue
        stats[str(school_id)] = {
            "calls": int(calls or 0),
            "cost_usd": float(cost or 0.0),
            "zero_cost_calls": int(zero_cost or 0),
            "models": set(),
        }

    model_rows = (
        db.query(school_key, AIUsageLog.model_name)
        .outerjoin(User, User.id == AIUsageLog.user_id)
        .filter(AIUsageLog.model_name.isnot(None), AIUsageLog.model_name != "")
        .distinct()
        .all()
    )
    for school_id, model_name in model_rows:
        if school_id and model_name:
            entry = stats.setdefault(
                str(school_id),
                {"calls": 0, "cost_usd": 0.0, "zero_cost_calls": 0, "models": set()},
            )
            entry["models"].add(model_name)
    return stats


# ─────────────────────────── overview ───────────────────────────
@router.get("/overview")
def super_admin_overview(
    db: Session = Depends(get_db),
    _user: User = Depends(_SUPER_ADMIN_ONLY),
):
    """جمعِ کلِ پلتفرم — کارت‌های سرصفحهٔ داشبورد."""
    total_schools = db.query(func.count(School.id)).scalar() or 0
    total_classrooms = db.query(func.count(Classroom.id)).scalar() or 0
    total_teachers = (
        db.query(func.count(func.distinct(User.id)))
        .filter(User.role == ROLE_TEACHER)
        .scalar()
        or 0
    )
    total_students = (
        db.query(func.count(func.distinct(User.id)))
        .filter(User.role == ROLE_STUDENT)
        .scalar()
        or 0
    )
    total_diagnostics_generated = db.query(func.count(TeacherDiagnostic.id)).scalar() or 0
    total_diagnostic_assignments = db.query(func.count(DiagnosticAssignment.id)).scalar() or 0
    total_exams_created = db.query(func.count(Exam.id)).scalar() or 0
    total_exam_submissions = db.query(func.count(ExamSubmission.id)).scalar() or 0
    # فهم‌سنجی‌هایی که دانش‌آموزان به پایان رسانده‌اند — مستقل از کلاس و دفترچهٔ دبیر.
    total_diagnostic_sessions = (
        db.query(func.count(AssessmentSession.id))
        .filter(AssessmentSession.status == "completed")
        .scalar()
        or 0
    )

    # مصرفِ هوش مصنوعی از لاگ‌های واقعیِ ``ai_usage_logs`` خوانده می‌شود — همهٔ
    # فراخوانی‌ها (تولیدِ پیش‌نمایشِ آزمون با gemini، ارزیابیِ فهم‌سنجی با
    # deepseek، تدریس و …) در همین جدول ثبت می‌شوند. هزینهٔ رکوردهایی که قیمت
    # ثبت‌شده ندارند با نرخِ تخمینی جبران می‌شود تا کارتِ هزینه هیچ‌وقت صفرِ
    # گمراه‌کننده نشان ندهد.
    ai_log_calls, ai_log_cost, ai_log_zero_cost = (
        db.query(
            func.count(AIUsageLog.id),
            func.coalesce(func.sum(AIUsageLog.cost_usd), 0.0),
            func.sum(
                case(
                    (func.coalesce(AIUsageLog.cost_usd, 0.0) <= 0.0, 1),
                    else_=0,
                )
            ),
        ).one()
    )
    ai_log_calls = int(ai_log_calls or 0)
    ai_log_cost = float(ai_log_cost or 0.0)
    ai_log_zero_cost = int(ai_log_zero_cost or 0)
    total_ai_cost_usd = ai_log_cost + ai_log_zero_cost * _ESTIMATED_COST_PER_CALL_USD
    usd_rate_toman = get_live_usd_rate_toman()
    total_ai_cost_toman = round(total_ai_cost_usd * usd_rate_toman)

    return {
        "total_schools": int(total_schools),
        "total_classrooms": int(total_classrooms),
        "total_teachers": int(total_teachers),
        "total_students": int(total_students),
        "total_diagnostics_generated": int(total_diagnostics_generated),
        "total_diagnostic_assignments": int(total_diagnostic_assignments),
        "total_diagnostic_sessions": int(total_diagnostic_sessions),
        "total_exams_created": int(total_exams_created),
        "total_exam_submissions": int(total_exam_submissions),
        "total_ai_cost_usd": _round_usd(total_ai_cost_usd),
        "total_ai_generation_calls": ai_log_calls,
        "usd_rate_toman": int(usd_rate_toman),
        "total_ai_cost_toman": int(total_ai_cost_toman),
        "rate_updated_at": get_rate_updated_at(),
    }


# ─────────────────────────── schools list ───────────────────────────
@router.get("/schools")
def super_admin_schools(
    db: Session = Depends(get_db),
    _user: User = Depends(_SUPER_ADMIN_ONLY),
):
    """فهرستِ همهٔ مدرسه‌ها به‌همراهِ متریک‌های تجمیعیِ هر مدرسه."""
    schools = db.query(School).order_by(School.created_at.desc()).all()

    classroom_counts: Dict[str, int] = dict(
        db.query(Classroom.school_id, func.count(Classroom.id))
        .group_by(Classroom.school_id)
        .all()
    )
    exam_counts: Dict[int, int] = dict(
        db.query(Exam.teacher_id, func.count(Exam.id)).group_by(Exam.teacher_id).all()
    )
    submission_counts: Dict[int, int] = dict(
        db.query(ExamSubmission.student_id, func.count(ExamSubmission.id))
        .group_by(ExamSubmission.student_id)
        .all()
    )
    completed_assignments: Dict[int, int] = dict(
        db.query(DiagnosticAssignment.student_id, func.count(DiagnosticAssignment.id))
        .filter(DiagnosticAssignment.status == "completed")
        .group_by(DiagnosticAssignment.student_id)
        .all()
    )

    students_by_school = _student_ids_by_school(db)
    teachers_by_school = _teacher_ids_by_school(db)
    diag_counts, _diag_costs, diag_models = _diagnostic_stats_by_teacher(db)
    session_stats = _session_stats_by_school(db)
    ai_log_stats = _ai_log_stats_by_school(db)

    result: List[dict] = []
    for school in schools:
        teacher_ids = teachers_by_school.get(school.id, set())
        student_ids = students_by_school.get(school.id, set())

        diagnostics_count = int(_sum_for(teacher_ids, diag_counts))
        # مصرفِ هوش مصنوعی از لاگ‌های واقعی (شاملِ پیش‌نمایشِ آزمون و ارزیابی)؛
        # مدل‌های فهم‌سنج‌های قدیمی هم برای کامل بودن ادغام می‌شوند.
        log_stats = ai_log_stats.get(school.id, {})
        log_calls = int(log_stats.get("calls", 0) or 0)
        log_cost = float(log_stats.get("cost_usd", 0.0) or 0.0) + int(
            log_stats.get("zero_cost_calls", 0) or 0
        ) * _ESTIMATED_COST_PER_CALL_USD
        models_used = sorted(
            {model for teacher_id in teacher_ids for model in diag_models.get(teacher_id, set())}
            | set(log_stats.get("models") or set())
        )

        result.append(
            {
                "id": school.id,
                "name": school.name or "",
                "province": school.province or "",
                "city": school.city or "",
                "school_type": school.school_type or "public",
                "gender": school.gender or "mixed",
                "created_at": school.created_at.isoformat() if school.created_at else None,
                "classrooms_count": int(classroom_counts.get(school.id, 0) or 0),
                "students_count": len(student_ids),
                "teachers_count": len(teacher_ids),
                "exams_count": int(_sum_for(teacher_ids, exam_counts)),
                "exam_submissions_count": int(_sum_for(student_ids, submission_counts)),
                "diagnostics_count": diagnostics_count,
                "diagnostics_completed_count": int(_sum_for(student_ids, completed_assignments)),
                # فهم‌سنجی‌های واقعیِ دانش‌آموزانِ مدرسه — مستقل از کلاس:
                # «completed» شمارشِ تکمیل‌شده‌ها و «started» کلِ شروع‌شده‌هاست.
                "diagnostic_sessions_count": int(session_stats.get(school.id, {}).get("completed", 0)),
                "diagnostic_sessions_total": int(session_stats.get(school.id, {}).get("started", 0)),
                "ai_usage": {
                    "total_ai_calls": log_calls,
                    "total_cost_usd": _round_usd(log_cost),
                    "models_used": models_used,
                },
            }
        )
    return result


# ─────────────────────────── school detail ───────────────────────────
@router.get("/schools/{school_id}")
def super_admin_school_detail(
    school_id: str,
    db: Session = Depends(get_db),
    _user: User = Depends(_SUPER_ADMIN_ONLY),
):
    """بازرسیِ تفصیلیِ یک مدرسه: کلاس‌ها، دبیران و لاگِ مصرفِ هوش مصنوعی."""
    school = db.query(School).filter(School.id == school_id).first()
    if school is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="مدرسه یافت نشد.")

    creator = db.query(User).filter(User.id == school.creator_id).first()

    classrooms = (
        db.query(Classroom)
        .filter(Classroom.school_id == school.id)
        .order_by(Classroom.grade, Classroom.name)
        .all()
    )
    classroom_ids = [classroom.id for classroom in classrooms]

    classroom_student_counts: Dict[str, int] = {}
    if classroom_ids:
        classroom_student_counts = dict(
            db.query(User.classroom_id, func.count(User.id))
            .filter(User.role == ROLE_STUDENT, User.classroom_id.in_(classroom_ids))
            .group_by(User.classroom_id)
            .all()
        )

    classrooms_payload = [
        {
            "id": classroom.id,
            "name": classroom.name or "",
            "grade": classroom.grade,
            "major": classroom.major or "math",
            "join_code": classroom.join_code or "",
            "students_count": int(classroom_student_counts.get(classroom.id, 0) or 0),
            "created_at": classroom.created_at.isoformat() if classroom.created_at else None,
        }
        for classroom in classrooms
    ]

    # دبیرانِ مدرسه: هم تخصیص‌یافته به کلاس‌ها و هم عضوِ سازمانی.
    teacher_rows = []
    if classroom_ids:
        teacher_rows = (
            db.query(ClassroomTeacher, Classroom, User)
            .join(Classroom, Classroom.id == ClassroomTeacher.classroom_id)
            .join(User, User.id == ClassroomTeacher.teacher_id)
            .filter(ClassroomTeacher.classroom_id.in_(classroom_ids))
            .all()
        )
    member_teachers = (
        db.query(User)
        .filter(User.role == ROLE_TEACHER, User.school_id == school.id)
        .all()
    )

    teachers_map: Dict[int, dict] = {}
    for link, classroom, teacher in teacher_rows:
        entry = teachers_map.setdefault(
            teacher.id,
            {
                "id": teacher.id,
                "full_name": teacher.full_name or teacher.username,
                "username": teacher.username,
                "subjects": [],
                "classrooms": [],
            },
        )
        if link.subject and link.subject not in entry["subjects"]:
            entry["subjects"].append(link.subject)
        if all(item["id"] != classroom.id for item in entry["classrooms"]):
            entry["classrooms"].append(
                {
                    "id": classroom.id,
                    "name": classroom.name or "",
                    "grade": classroom.grade,
                    "major": classroom.major or "math",
                }
            )
    for teacher in member_teachers:
        teachers_map.setdefault(
            teacher.id,
            {
                "id": teacher.id,
                "full_name": teacher.full_name or teacher.username,
                "username": teacher.username,
                "subjects": [teacher.subject] if teacher.subject else [],
                "classrooms": [],
            },
        )

    teacher_ids: Set[int] = set(teachers_map.keys())

    # لاگِ تفصیلیِ تولیدِ فهم‌سنجی برای دبیرانِ این مدرسه.
    ai_audit: List[dict] = []
    if teacher_ids:
        audit_rows = (
            db.query(TeacherDiagnostic, User.full_name, User.username)
            .outerjoin(User, User.id == TeacherDiagnostic.teacher_id)
            .filter(TeacherDiagnostic.teacher_id.in_(teacher_ids))
            .order_by(TeacherDiagnostic.created_at.desc())
            .all()
        )
        ai_audit = [
            {
                "id": diagnostic.id,
                "title": diagnostic.title or "",
                "topic_title": diagnostic.topic_title or "",
                "subject": diagnostic.subject or "",
                "grade": diagnostic.grade,
                "model_name": diagnostic.model_name or "",
                "generation_cost_usd": _round_usd(diagnostic.generation_cost_usd),
                "teacher_name": full_name or username or "",
                "created_at": diagnostic.created_at.isoformat()
                if diagnostic.created_at
                else None,
            }
            for diagnostic, full_name, username in audit_rows
        ]

    return {
        "school": school.to_public_dict(),
        "creator": {
            "id": creator.id if creator else school.creator_id,
            "full_name": (creator.full_name or creator.username) if creator else "",
            "username": creator.username if creator else "",
            "created_at": creator.created_at.isoformat()
            if creator and creator.created_at
            else None,
        },
        "classrooms": classrooms_payload,
        "teachers": list(teachers_map.values()),
        "ai_audit": ai_audit,
    }


# ─────────────────── تیکت‌های پشتیبانی و گزارشِ اشکال ───────────────────
@router.get("/tickets")
def list_tickets(
    status_filter: Optional[str] = None,
    ticket_type: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    _admin: User = Depends(_SUPER_ADMIN_ONLY),
):
    """فهرستِ تیکت‌های «ارتباط با ما» و گزارش‌های اشکالِ سؤال."""
    limit = max(1, min(200, int(limit)))
    offset = max(0, int(offset))

    query = db.query(UserFeedbackTicket)
    if status_filter and status_filter in TICKET_STATUSES:
        query = query.filter(UserFeedbackTicket.status == status_filter)
    if ticket_type and ticket_type in TICKET_TYPES:
        query = query.filter(UserFeedbackTicket.ticket_type == ticket_type)

    total = query.count()
    rows = (
        query.order_by(UserFeedbackTicket.created_at.desc(), UserFeedbackTicket.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    counts = dict(
        db.query(UserFeedbackTicket.status, func.count(UserFeedbackTicket.id))
        .group_by(UserFeedbackTicket.status)
        .all()
    )

    return {
        "count": len(rows),
        "total": total,
        "stats": {
            "all": sum(counts.values()),
            "pending": counts.get("pending", 0),
            "investigating": counts.get("investigating", 0),
            "resolved": counts.get("resolved", 0),
        },
        "tickets": [row.to_public_dict() for row in rows],
    }


class TicketStatusIn(BaseModel):
    status: str


@router.patch("/tickets/{ticket_id}/status")
def update_ticket_status(
    ticket_id: int,
    body: TicketStatusIn,
    db: Session = Depends(get_db),
    _admin: User = Depends(_SUPER_ADMIN_ONLY),
):
    """تغییرِ وضعیتِ تیکت: ``pending`` | ``investigating`` | ``resolved``."""
    new_status = (body.status or "").strip().lower()
    if new_status not in TICKET_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="وضعیتِ تیکت نامعتبر است.",
        )
    ticket = db.query(UserFeedbackTicket).filter(UserFeedbackTicket.id == ticket_id).first()
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="تیکت یافت نشد.")
    ticket.status = new_status
    db.commit()
    db.refresh(ticket)
    return {"ok": True, "ticket": ticket.to_public_dict()}

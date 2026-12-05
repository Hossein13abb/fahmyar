"""فاز ۴۶ — مدیریتِ چندمستأجریِ مدرسه، کلاس و معلمِ کلاس.

سه گروهِ endpoint:

* **مدیرِ مدرسه** (``/api/schools/...``) — ثبتِ مدرسه، ساختِ کلاس و تخصیصِ
  معلم. هر مدرسه فقط توسطِ سازندهٔ خودش (``creator_id``) مدیریت می‌شود.
* **معلمِ چندمدرسه‌ای** (``/api/teacher/...``) — فهرستِ کلاس‌های تخصیص‌یافته در
  همهٔ مدرسه‌ها و دانش‌آموزانِ همان کلاس. ایزوله‌سازی از روی
  ``ClassroomTeacher`` انجام می‌شود، نه از رویِ نقشِ کاربر.
* **دانش‌آموز** (``/api/student/join-classroom``) — عضویت با ``join_code``.
"""
from __future__ import annotations

import secrets
import string
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from api.routes_auth import get_current_user
from models.assignment import DiagnosticAssignment
from models.concept import Concept
from models.database import get_db
from models.exam import ExamSubmission
from models.question import AssessmentSession
from models.school import (
    CLASSROOM_MAJORS,
    SCHOOL_GENDERS,
    SCHOOL_TYPES,
    Classroom,
    ClassroomTeacher,
    School,
)
from models.user import ROLE_SCHOOL_ADMIN, ROLE_SUPER_ADMIN, User

router = APIRouter(tags=["schools"])

_JOIN_ALPHABET = string.ascii_uppercase + string.digits
_JOIN_CODE_LENGTH = 6


# ─────────────────────────── اسکیماها ───────────────────────────
class SchoolCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    province: str = Field(default="", max_length=100)
    city: str = Field(default="", max_length=100)
    school_type: str = Field(default="public", max_length=20)
    gender: str = Field(default="mixed", max_length=10)


class ClassroomCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    grade: int = Field(ge=10, le=12)
    major: str = Field(default="math", max_length=20)


class AssignTeacherIn(BaseModel):
    classroom_id: str = Field(min_length=1, max_length=36)
    subject: str = Field(min_length=1, max_length=64)
    teacher_id: Optional[int] = None
    teacher_username_or_email: Optional[str] = Field(default=None, max_length=200)


class JoinClassroomIn(BaseModel):
    join_code: str = Field(min_length=3, max_length=12)


# ─────────────────────────── کمک‌تابع‌ها ───────────────────────────
def _generate_join_code(db: Session) -> str:
    """کدِ یکتای ۶ کاراکتریِ صعودی برای عضویتِ دانش‌آموز — مثل ``FAH101``."""
    for _ in range(50):
        code = "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(_JOIN_CODE_LENGTH))
        exists = db.query(Classroom.id).filter(func.upper(Classroom.join_code) == code).first()
        if not exists:
            return code
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="تولیدِ کدِ عضویت ناموفق بود؛ دوباره تلاش کنید.",
    )


def _get_owned_school(db: Session, school_id: str, user: User) -> School:
    """مدرسه را برمی‌گرداند فقط اگر کاربر مدیرِ همان مدرسه باشد."""
    school = db.query(School).filter(School.id == school_id).first()
    if school is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="مدرسه یافت نشد.")
    if school.creator_id != user.id and user.role not in {ROLE_SUPER_ADMIN, "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="شما مدیرِ این مدرسه نیستید.",
        )
    return school


def _classroom_with_counts(db: Session, classroom: Classroom) -> dict:
    data = classroom.to_public_dict()
    data["student_count"] = (
        db.query(func.count(User.id)).filter(User.classroom_id == classroom.id).scalar() or 0
    )
    data["teacher_count"] = (
        db.query(func.count(ClassroomTeacher.id))
        .filter(ClassroomTeacher.classroom_id == classroom.id)
        .scalar()
        or 0
    )
    return data


def _get_school_classroom(db: Session, school_id: str, classroom_id: str) -> Classroom:
    """کلاس را برمی‌گرداند فقط اگر به همین مدرسه تعلق داشته باشد."""
    classroom = (
        db.query(Classroom)
        .filter(Classroom.id == classroom_id, Classroom.school_id == school_id)
        .first()
    )
    if classroom is None:
        raise HTTPException(status_code=404, detail="کلاس در این مدرسه یافت نشد.")
    return classroom


def _student_metrics(db: Session, student_ids: list[int]) -> dict[int, dict]:
    """شمارشِ فهم‌سنجی‌های تکمیل‌شده + میانگینِ نمره (تشخیصی و آزمون) برای هر دانش‌آموز."""
    if not student_ids:
        return {}

    metrics = {
        sid: {"completed_diagnostics_count": 0, "average_score": None}
        for sid in student_ids
    }
    score_sum: dict[int, float] = {}
    score_count: dict[int, int] = {}

    diag_rows = (
        db.query(
            DiagnosticAssignment.student_id,
            func.count(DiagnosticAssignment.id),
            func.sum(DiagnosticAssignment.score),
            func.count(DiagnosticAssignment.score),
        )
        .filter(
            DiagnosticAssignment.student_id.in_(student_ids),
            DiagnosticAssignment.status == "completed",
        )
        .group_by(DiagnosticAssignment.student_id)
        .all()
    )
    for sid, completed_count, ssum, scount in diag_rows:
        metrics[sid]["completed_diagnostics_count"] = int(completed_count or 0)
        score_sum[sid] = score_sum.get(sid, 0.0) + float(ssum or 0.0)
        score_count[sid] = score_count.get(sid, 0) + int(scount or 0)

    exam_rows = (
        db.query(
            ExamSubmission.student_id,
            func.sum(ExamSubmission.score),
            func.count(ExamSubmission.score),
        )
        .filter(ExamSubmission.student_id.in_(student_ids))
        .group_by(ExamSubmission.student_id)
        .all()
    )
    for sid, ssum, scount in exam_rows:
        score_sum[sid] = score_sum.get(sid, 0.0) + float(ssum or 0.0)
        score_count[sid] = score_count.get(sid, 0) + int(scount or 0)

    for sid, count in score_count.items():
        if count:
            metrics[sid]["average_score"] = round(score_sum.get(sid, 0.0) / count, 2)

    return metrics


def _student_dict(student: User, metrics: dict, classroom: Optional[Classroom] = None) -> dict:
    data = {
        "id": student.id,
        "name": student.full_name or student.username,
        "username": student.username,
        "grade": student.grade,
        "created_at": student.created_at.isoformat() if student.created_at else None,
        "completed_diagnostics_count": metrics.get("completed_diagnostics_count", 0),
        "average_score": metrics.get("average_score"),
    }
    if classroom is not None:
        data["classroom_id"] = classroom.id
        data["classroom_name"] = classroom.name
        data["classroom_grade"] = classroom.grade
        data["classroom_major"] = classroom.major
    return data


# ──────────────────── ۱) endpointهای مدیرِ مدرسه ────────────────────
@router.post("/api/schools", status_code=201)
def create_school(
    body: SchoolCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """ثبتِ مدرسه؛ کاربرِ سازنده ``school_admin`` می‌شود."""
    if body.school_type not in SCHOOL_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"نوعِ مدرسه نامعتبر است. مقادیر مجاز: {sorted(SCHOOL_TYPES)}",
        )
    if body.gender not in SCHOOL_GENDERS:
        raise HTTPException(
            status_code=422,
            detail=f"جنسیتِ مدرسه نامعتبر است. مقادیر مجاز: {sorted(SCHOOL_GENDERS)}",
        )

    school = School(
        name=body.name.strip(),
        province=body.province.strip(),
        city=body.city.strip(),
        school_type=body.school_type,
        gender=body.gender,
        creator_id=user.id,
    )
    db.add(school)
    # سازندهٔ مدرسه مدیرِ مدرسه می‌شود (مگر اینکه از قبل مدیرِ کل باشد).
    if user.role != ROLE_SUPER_ADMIN:
        user.role = ROLE_SCHOOL_ADMIN
    db.commit()
    db.refresh(school)
    return school.to_public_dict()


@router.get("/api/schools/my")
def my_schools(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """مدرسه‌های تحتِ مدیریتِ کاربرِ جاری."""
    schools = (
        db.query(School)
        .filter(School.creator_id == user.id)
        .order_by(School.created_at.asc())
        .all()
    )
    return {"schools": [s.to_public_dict() for s in schools]}


@router.post("/api/schools/{school_id}/classrooms", status_code=201)
def create_classroom(
    school_id: str,
    body: ClassroomCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """افزودنِ کلاس به مدرسه + تولیدِ ``join_code`` یکتا."""
    _get_owned_school(db, school_id, user)
    if body.major not in CLASSROOM_MAJORS:
        raise HTTPException(
            status_code=422,
            detail=f"رشتهٔ کلاس نامعتبر است. مقادیر مجاز: {sorted(CLASSROOM_MAJORS)}",
        )

    classroom = Classroom(
        school_id=school_id,
        name=body.name.strip(),
        grade=body.grade,
        major=body.major,
        join_code=_generate_join_code(db),
    )
    db.add(classroom)
    db.commit()
    db.refresh(classroom)
    return classroom.to_public_dict()


@router.get("/api/schools/{school_id}/classrooms")
def list_classrooms(
    school_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """کلاس‌های مدرسه همراهِ شمارشِ دانش‌آموزان و معلمان."""
    _get_owned_school(db, school_id, user)
    classrooms = (
        db.query(Classroom)
        .filter(Classroom.school_id == school_id)
        .order_by(Classroom.grade.asc(), Classroom.created_at.asc())
        .all()
    )
    return {"classrooms": [_classroom_with_counts(db, c) for c in classrooms]}


@router.get("/api/schools/{school_id}/classrooms/{classroom_id}/students")
def list_classroom_students(
    school_id: str,
    classroom_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """دانش‌آموزانِ ثبت‌نام‌شده در یک کلاسِ مدرسه — همراهِ آمارِ فهم‌سنجی و میانگینِ نمره."""
    _get_owned_school(db, school_id, user)
    classroom = _get_school_classroom(db, school_id, classroom_id)

    students = (
        db.query(User)
        .filter(User.classroom_id == classroom.id, User.role == "student")
        .order_by(User.full_name.asc(), User.username.asc())
        .all()
    )
    metrics = _student_metrics(db, [s.id for s in students])
    return {
        "classroom": classroom.to_public_dict(),
        "count": len(students),
        "students": [_student_dict(s, metrics.get(s.id, {})) for s in students],
    }


@router.get("/api/schools/{school_id}/students")
def list_school_students(
    school_id: str,
    classroom_id: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """همهٔ دانش‌آموزانِ مدرسه در همهٔ کلاس‌ها؛ با فیلترِ کلاس و جست‌وجوی نام/نام‌کاربری."""
    _get_owned_school(db, school_id, user)

    classroom_ids = [
        row[0]
        for row in db.query(Classroom.id).filter(Classroom.school_id == school_id).all()
    ]
    if not classroom_ids:
        return {"count": 0, "students": []}

    query = db.query(User).filter(
        User.role == "student", User.classroom_id.in_(classroom_ids)
    )

    if classroom_id:
        _get_school_classroom(db, school_id, classroom_id)
        query = query.filter(User.classroom_id == classroom_id)

    if q and q.strip():
        term = f"%{q.strip().lower()}%"
        query = query.filter(
            or_(
                func.lower(User.full_name).like(term),
                func.lower(User.username).like(term),
            )
        )

    students = query.order_by(User.full_name.asc(), User.username.asc()).all()
    classroom_map = {
        c.id: c
        for c in db.query(Classroom).filter(Classroom.id.in_(classroom_ids)).all()
    }
    metrics = _student_metrics(db, [s.id for s in students])
    return {
        "count": len(students),
        "students": [
            _student_dict(s, metrics.get(s.id, {}), classroom_map.get(s.classroom_id))
            for s in students
        ],
    }


@router.delete("/api/schools/{school_id}/classrooms/{classroom_id}/students/{student_id}")
def remove_classroom_student(
    school_id: str,
    classroom_id: str,
    student_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """لغوِ عضویتِ دانش‌آموز از کلاس (``classroom_id`` را خالی می‌کند)."""
    _get_owned_school(db, school_id, user)
    classroom = _get_school_classroom(db, school_id, classroom_id)

    student = (
        db.query(User)
        .filter(
            User.id == student_id,
            User.role == "student",
            User.classroom_id == classroom.id,
        )
        .first()
    )
    if student is None:
        raise HTTPException(status_code=404, detail="دانش‌آموز در این کلاس یافت نشد.")

    student.classroom_id = None
    db.commit()
    return {
        "success": True,
        "message": "عضویتِ دانش‌آموز از کلاس لغو شد.",
        "student_id": student_id,
        "classroom_id": classroom.id,
    }


@router.get("/api/schools/{school_id}/teachers")
def list_school_teachers(
    school_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """فهرستِ تخصیص‌های معلم به کلاس‌های مدرسه (برای پنلِ مدیرِ مدرسه)."""
    _get_owned_school(db, school_id, user)
    rows = (
        db.query(ClassroomTeacher, Classroom, User)
        .join(Classroom, ClassroomTeacher.classroom_id == Classroom.id)
        .join(User, ClassroomTeacher.teacher_id == User.id)
        .filter(Classroom.school_id == school_id)
        .order_by(Classroom.grade.asc(), User.full_name.asc())
        .all()
    )
    return {
        "teachers": [
            {
                "id": link.id,
                "teacher_id": teacher.id,
                "teacher_name": teacher.full_name or teacher.username,
                "username": teacher.username,
                "classroom_id": classroom.id,
                "classroom_name": classroom.name,
                "grade": classroom.grade,
                "major": classroom.major,
                "subject": link.subject,
            }
            for link, classroom, teacher in rows
        ]
    }


@router.post("/api/schools/{school_id}/assign-teacher", status_code=201)
def assign_teacher(
    school_id: str,
    body: AssignTeacherIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """پیوندِ معلم به کلاس در ``ClassroomTeacher``."""
    _get_owned_school(db, school_id, user)

    classroom = (
        db.query(Classroom)
        .filter(Classroom.id == body.classroom_id, Classroom.school_id == school_id)
        .first()
    )
    if classroom is None:
        raise HTTPException(status_code=404, detail="کلاس در این مدرسه یافت نشد.")

    teacher: Optional[User] = None
    if body.teacher_id is not None:
        teacher = db.query(User).filter(User.id == body.teacher_id).first()
    elif body.teacher_username_or_email:
        identifier = body.teacher_username_or_email.strip()
        teacher = (
            db.query(User)
            .filter(func.lower(User.username) == identifier.lower())
            .first()
        )
    if teacher is None:
        raise HTTPException(status_code=404, detail="معلم یافت نشد.")

    existing = (
        db.query(ClassroomTeacher)
        .filter(
            ClassroomTeacher.teacher_id == teacher.id,
            ClassroomTeacher.classroom_id == classroom.id,
            ClassroomTeacher.subject == body.subject,
        )
        .first()
    )
    if existing is not None:
        return existing.to_public_dict()

    link = ClassroomTeacher(
        teacher_id=teacher.id,
        classroom_id=classroom.id,
        subject=body.subject,
    )
    db.add(link)
    db.commit()
    db.refresh(link)
    return link.to_public_dict()


# ──────────────── ۲) endpointهای معلمِ چندمدرسه‌ای ────────────────
@router.get("/api/teacher/classrooms")
def teacher_classrooms(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    """همهٔ کلاس‌های تخصیص‌یافته به معلم، در همهٔ مدرسه‌ها."""
    rows = (
        db.query(ClassroomTeacher, Classroom, School)
        .join(Classroom, ClassroomTeacher.classroom_id == Classroom.id)
        .join(School, Classroom.school_id == School.id)
        .filter(ClassroomTeacher.teacher_id == user.id)
        .order_by(School.name.asc(), Classroom.grade.asc())
        .all()
    )
    # دبیر ممکن است به چند درس از یک کلاسِ فیزیکی تخصیص یافته باشد؛
    # خروجی باید به ازای هر کلاس فقط یک ردیف باشد تا در انتخاب‌گر تکرار نشود.
    grouped: dict = {}
    order: list = []
    for link, classroom, school in rows:
        row = grouped.get(classroom.id)
        if row is None:
            row = {
                "classroom_id": classroom.id,
                "classroom_name": classroom.name,
                "school_id": school.id,
                "school_name": school.name,
                "grade": classroom.grade,
                "major": classroom.major,
                # سازگاری: نخستین درسِ تخصیص‌یافته؛ فهرست کامل در subjects.
                "subject": link.subject,
                "subjects": [],
                "join_code": classroom.join_code,
                "student_count": (
                    db.query(func.count(User.id))
                    .filter(User.classroom_id == classroom.id)
                    .scalar()
                    or 0
                ),
            }
            grouped[classroom.id] = row
            order.append(classroom.id)
        if link.subject and link.subject not in row["subjects"]:
            row["subjects"].append(link.subject)
    return {"classrooms": [grouped[cid] for cid in order]}


@router.get("/api/teacher/classrooms/{classroom_id}/students")
def teacher_classroom_students(
    classroom_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """دانش‌آموزانِ کلاسی که به همین معلم تخصیص یافته است."""
    assigned = (
        db.query(ClassroomTeacher.id)
        .filter(
            ClassroomTeacher.teacher_id == user.id,
            ClassroomTeacher.classroom_id == classroom_id,
        )
        .first()
    )
    if assigned is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این کلاس به شما تخصیص نیافته است.",
        )

    students = (
        db.query(User)
        .filter(User.classroom_id == classroom_id, User.role == "student")
        .order_by(User.full_name.asc())
        .all()
    )
    return {
        "students": [
            {
                "id": s.id,
                "name": s.full_name or s.username,
                "username": s.username,
                "grade": s.grade,
            }
            for s in students
        ]
    }


# ───────────── فاز ۵۰ — ماتریسِ شناختی و رادارِ ۵ مرحله‌ایِ کلاس ─────────────
#: پنج مرحلهٔ زنجیرهٔ تشخیصی — عنوانِ فارسیِ دانش‌آموزپسند (همان چیزی که در
#: داشبوردِ معلم نمایش داده می‌شود، نه نامِ داخلیِ مهارت).
COGNITIVE_STAGES: tuple[tuple[str, int, str], ...] = (
    ("stage1", 1, "شهود و شروط لازم"),
    ("stage2", 2, "پایداری در برابر متغیر انحرافی"),
    ("stage3", 3, "رفتار پویا و شرایط مرزی"),
    ("stage4", 4, "شکار مغالطه مفهومی"),
    ("stage5", 5, "مدل‌سازی فاینمن"),
)

#: وزنِ هر حکم — دقیقاً هم‌راستا با امتیازِ کلِ آزمون (فاز ۴۹).
COGNITIVE_POINTS: dict[str, float] = {
    "CORRECT": 1.0,
    "HALF_CORRECT": 0.5,
    "WRONG": 0.0,
    "INSUFFICIENT_EVIDENCE": 0.0,
}

#: توصیهٔ تدریسِ هدفمند برای جلسهٔ آینده، به تفکیکِ ضعیف‌ترین مرحلهٔ کلاس.
TEACHING_RECOMMENDATIONS: dict[int, str] = {
    1: (
        "جلسهٔ بعد را با پرسشِ «چرا این مفهوم اصلاً لازم شد؟» شروع کنید؛ پیش از "
        "تعریفِ رسمی، از دانش‌آموزان بخواهید با یک مثالِ روزمره و یک حدسِ شهودی، "
        "تصویرِ کلیِ مفهوم را بسازند."
    ),
    2: (
        "تمرین‌های جلسهٔ بعد را عمداً با داده‌های اضافی و فریبنده طراحی کنید و از "
        "دانش‌آموزان بخواهید نخست «کدام اطلاعات به پرسش مربوط است» را علامت بزنند "
        "و بعد محاسبه کنند."
    ),
    3: (
        "کلاس را به تغییرِ شرایط و مرزها ببرید: مقدارِ متغیر را به صفر، بی‌نهایت یا "
        "حدِ مجاز برسانید و از دانش‌آموزان بخواهید پیش‌بینی کنند رفتارِ پدیده چه "
        "می‌شود و چرا."
    ),
    4: (
        "جلسهٔ بعد را با استدلال‌های نادرستِ رایج شروع کنید؛ از دانش‌آموزان بخواهید "
        "در قالبِ «شکارِ مغالطه»، گامِ اشتباه را پیدا و با یک مثالِ نقض "
        "(counter-example) ردش کنند."
    ),
    5: (
        "از هر دانش‌آموز بخواهید مفهوم را بدونِ اصطلاحِ تخصصی، در سه جمله و با یک "
        "مثالِ روزمره برای یک دانش‌آموزِ کوچک‌تر توضیح دهد؛ اگر مجبور به استفاده از "
        "اصطلاح شد، یعنی مدل‌سازیِ فاینمن کامل نشده است."
    ),
}

_EMPTY_STATE_RECOMMENDATION = (
    "هنوز هیچ فهم‌سنجیِ تکمیل‌شده‌ای برای دانش‌آموزانِ این کلاس ثبت نشده است؛ "
    "پس از اولین آزمون، توصیهٔ تدریسِ هدفمند در همین کارت نمایش داده می‌شود."
)


def _cognitive_pct(values: list[float]) -> Optional[float]:
    """درصدِ ۰..۱۰۰ از روی وزن‌های پاسخ‌ها؛ اگر هیچ پاسخی نباشد ``None``."""
    if not values:
        return None
    return round(sum(values) / len(values) * 100.0, 1)


def _cognitive_tier(score: Optional[float]) -> tuple[str, str]:
    """(کلیدِ رنگ، برچسبِ فارسیِ وضعیتِ کلی) بر اساسِ درصدِ دانش‌آموز."""
    if score is None:
        return "nodata", "بدون داده"
    if score >= 75:
        return "emerald", "قوی"
    if score >= 50:
        return "indigo", "خوب"
    if score >= 30:
        return "amber", "متوسط / نیازمند توجه"
    return "rose", "بحرانی / پاشنه آشیل"


def _student_cognitive_points(
    db: Session, student_id: int
) -> tuple[dict[int, list[float]], int]:
    """وزن‌های پنج مرحله + شمارِ جلسه‌های تشخیصیِ تکمیل‌شدهٔ یک دانش‌آموز."""
    from ai.stage_chain import stage_of_order  # جلوگیری از import چرخشی

    sessions = (
        db.query(AssessmentSession)
        .filter(
            AssessmentSession.student_id == student_id,
            AssessmentSession.status == "completed",
        )
        .all()
    )
    buckets: dict[int, list[float]] = {order: [] for _, order, _ in COGNITIVE_STAGES}
    for session in sessions:
        for entry in session.evidence_log or []:
            if not isinstance(entry, dict):
                continue
            try:
                order = int(entry.get("order"))
            except (TypeError, ValueError):
                continue
            stage = stage_of_order(order)
            if stage not in buckets:
                continue
            evidence = entry.get("evidence")
            record = (
                evidence[0]
                if isinstance(evidence, list) and evidence and isinstance(evidence[0], dict)
                else {}
            )
            verdict = str(record.get("status") or "").upper().strip()
            if verdict not in COGNITIVE_POINTS:
                continue
            buckets[stage].append(COGNITIVE_POINTS[verdict])
    return buckets, len(sessions)


@router.get("/api/teacher/classrooms/{classroom_id}/cognitive-matrix")
def teacher_classroom_cognitive_matrix(
    classroom_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """ماتریسِ شناختیِ کلاس: میانگینِ پنج مرحله، پاشنهٔ آشیل و نقشهٔ حرارتیِ دانش‌آموزان.

    دسترسی: معلمِ تخصیص‌یافته به همین کلاس (``ClassroomTeacher``) یا مدیرِ
    مدرسهٔ مالکِ کلاس. بقیه ۴۰۳ می‌گیرند.
    """
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if classroom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کلاس یافت نشد.")

    assigned = (
        db.query(ClassroomTeacher.id)
        .filter(
            ClassroomTeacher.teacher_id == user.id,
            ClassroomTeacher.classroom_id == classroom_id,
        )
        .first()
    )
    school = db.query(School).filter(School.id == classroom.school_id).first()
    is_school_admin = school is not None and (
        school.creator_id == user.id or user.role in {ROLE_SUPER_ADMIN, "admin"}
    )
    if assigned is None and not is_school_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این کلاس به شما تخصیص نیافته است.",
        )

    students = (
        db.query(User)
        .filter(User.classroom_id == classroom_id, User.role == "student")
        .order_by(User.full_name.asc(), User.username.asc())
        .all()
    )

    stage_values: dict[int, list[float]] = {order: [] for _, order, _ in COGNITIVE_STAGES}
    student_rows: list[dict] = []
    for student in students:
        buckets, completed_count = _student_cognitive_points(db, student.id)
        row: dict = {
            "student_id": student.id,
            "name": student.full_name or student.username,
            "username": student.username,
            "completed_diagnostics_count": completed_count,
        }
        all_points: list[float] = []
        for key, order, _title in COGNITIVE_STAGES:
            values = buckets.get(order) or []
            pct = _cognitive_pct(values)
            row[key] = pct
            if pct is not None:
                stage_values[order].append(pct)
                all_points.extend(values)
        overall = _cognitive_pct(all_points)
        status_key, status_fa = _cognitive_tier(overall)
        row["overall_score"] = overall
        row["status"] = status_fa
        row["status_key"] = status_key
        student_rows.append(row)

    # دانش‌آموزی که هیچ داده‌ای ندارد اولِ صف نیست؛ پیش‌فرض صعودی بر اساسِ
    # ضعیف‌ترین امتیاز تا دانش‌آموزانِ نیازمندِ مداخلهٔ فوری دیده شوند.
    student_rows.sort(
        key=lambda r: (r["overall_score"] is None, r["overall_score"] or 0.0)
    )

    stage_averages: dict[str, float] = {}
    scored_stages: list[tuple[str, int, str, float]] = []
    for key, order, title in COGNITIVE_STAGES:
        values = stage_values[order]
        average = round(sum(values) / len(values), 1) if values else 0.0
        stage_averages[key] = average
        if values:
            scored_stages.append((key, order, title, average))

    has_data = bool(scored_stages)
    if scored_stages:
        weakest = min(scored_stages, key=lambda item: item[3])
        strongest = max(scored_stages, key=lambda item: item[3])
        recommendation = TEACHING_RECOMMENDATIONS[weakest[1]]
    else:
        weakest = strongest = (COGNITIVE_STAGES[0][0], COGNITIVE_STAGES[0][1], COGNITIVE_STAGES[0][2], 0.0)
        recommendation = _EMPTY_STATE_RECOMMENDATION

    def _stage_payload(item: tuple[str, int, str, float]) -> dict:
        return {"stage_key": item[0], "title": item[2], "score": item[3]}

    return {
        "classroom": classroom.to_public_dict(),
        "school_id": classroom.school_id,
        "school_name": school.name if school else "",
        "student_count": len(students),
        "has_data": has_data,
        "stages": [
            {"stage_key": key, "order": order, "title": title}
            for key, order, title in COGNITIVE_STAGES
        ],
        "stage_averages": stage_averages,
        "strongest_stage": _stage_payload(strongest),
        "weakest_stage": _stage_payload(weakest),
        "teaching_recommendation": recommendation,
        "students": student_rows,
    }


# ───────────── فاز ۵۰-ب — پروندهٔ شناختیِ تک‌دانش‌آموز (میانگین + سشن‌ها) ─────────────

#: برچسبِ فارسیِ حکم‌ها برای بخشِ «وضعیتِ پاسخ‌ها» در مودالِ پروندهٔ شناختی.
COGNITIVE_VERDICT_FA: dict[str, str] = {
    "CORRECT": "درست",
    "HALF_CORRECT": "نیمه‌درست",
    "WRONG": "نادرست",
    "INSUFFICIENT_EVIDENCE": "نامشخص",
}


def _exam_meta(session: AssessmentSession) -> dict:
    """بلوکِ ``meta`` (type=exam_meta) از current_hypotheses — یا دیکشنریِ خالی.

    ``_persist_analysis`` همیشه بلوکِ تحلیل را در خانهٔ اول می‌نشاند؛ اما
    سشن‌های قدیمی یا ناقص ممکن است ساختارِ متفاوتی داشته باشند.
    """
    for item in session.current_hypotheses or []:
        if isinstance(item, dict) and item.get("type") == "exam_meta":
            return item
    return {}


def _session_stage_points(
    session: AssessmentSession,
) -> tuple[dict[int, list[float]], list[dict]]:
    """وزنِ پنج مرحله + رکوردِ وضعیتِ پاسخ‌ها برای «یک» سشنِ تکمیل‌شده.

    خروجی: ``(buckets: {order: [وزن‌ها]}, verdicts: [رکوردِ هر پاسخ])``.
    """
    from ai.stage_chain import stage_of_order  # جلوگیری از import چرخشی

    buckets: dict[int, list[float]] = {order: [] for _, order, _ in COGNITIVE_STAGES}
    verdicts: list[dict] = []
    for entry in session.evidence_log or []:
        if not isinstance(entry, dict):
            continue
        try:
            order = int(entry.get("order"))
        except (TypeError, ValueError):
            continue
        stage = stage_of_order(order)
        evidence = entry.get("evidence")
        record = (
            evidence[0]
            if isinstance(evidence, list) and evidence and isinstance(evidence[0], dict)
            else {}
        )
        verdict = str(record.get("status") or "").upper().strip()
        if verdict in COGNITIVE_POINTS and stage in buckets:
            buckets[stage].append(COGNITIVE_POINTS[verdict])
        verdict_fa = COGNITIVE_VERDICT_FA.get(verdict)
        if verdict_fa:
            verdicts.append(
                {
                    "order": order,
                    "stage": stage,
                    "stage_title": str(entry.get("stage_title") or ""),
                    "question_text": str(entry.get("question_text") or "")[:180],
                    "verdict": verdict,
                    "verdict_fa": verdict_fa,
                    "response": str(entry.get("response") or "")[:300],
                }
            )
    verdicts.sort(key=lambda v: v["order"])
    return buckets, verdicts


def _dimension_scores(buckets: dict[int, list[float]]) -> dict[str, Optional[float]]:
    """دیکشنریِ پنج بُعدِ فهم با کلیدِ قراردادیِ انگلیسی — قراردادِ اندپوینتِ پرونده.

    ترتیبِ کلیدها همان ترتیبِ رسمیِ کارنامه است (شهود ← … ← کالبدشکافی) و
    مراحلِ بدونِ داده ``None`` برمی‌گردانند (نه صفرِ گمراه‌کننده).
    """
    return {
        "intuition": _cognitive_pct(buckets.get(1) or []),        # شهود و درک تصویر کلان
        "representation": _cognitive_pct(buckets.get(5) or []),   # ساده‌سازی و انتقال
        "causality": _cognitive_pct(buckets.get(3) or []),        # علت و معلولی
        "variables": _cognitive_pct(buckets.get(2) or []),        # متغیر اصلی
        "error_analysis": _cognitive_pct(buckets.get(4) or []),   # کالبدشکافی خطا
    }


def _session_profile_payload(session: AssessmentSession, concept_title: str) -> dict:
    """خلاصهٔ کاملِ یک سشنِ تکمیل‌شده برای سوییچر و بدنهٔ مودالِ پرونده."""
    meta = _exam_meta(session)
    buckets, verdicts = _session_stage_points(session)

    stage_scores: dict[str, Optional[float]] = {}
    all_points: list[float] = []
    for key, order, _title in COGNITIVE_STAGES:
        values = buckets.get(order) or []
        pct = _cognitive_pct(values)
        stage_scores[key] = pct
        if pct is not None:
            all_points.extend(values)
    dimensions = _dimension_scores(buckets)

    # اولویت با درصدِ رسمیِ تحلیل است؛ برای سشن‌های بدونِ meta، از وزنِ
    # پاسخ‌ها محاسبه می‌شود — همان منطقِ ماتریسِ کلاس.
    meta_score = meta.get("score_percent")
    try:
        score = round(float(meta_score), 1) if meta_score is not None else None
    except (TypeError, ValueError):
        score = None
    if score is None:
        score = _cognitive_pct(all_points)
    status_key, status_fa = _cognitive_tier(score)

    verdict_counts = {verdict: 0 for verdict in COGNITIVE_POINTS}
    for item in verdicts:
        verdict_counts[item["verdict"]] += 1

    return {
        "id": session.id,
        "concept_id": session.concept_id,
        "concept_title": concept_title or str(session.trigger_detail or "فهم‌سنجی"),
        "created_at": (
            session.started_at.isoformat() if session.started_at else None
        ),
        "score": score,
        "overall_score": score,
        "status": status_fa,
        "status_key": status_key,
        # عنوانِ سطح — اولویت با tier_titleِ تحلیلِ رسمی؛ در نبودش برچسبِ وضعیت.
        "tier": meta.get("tier_title") or status_fa,
        "dimensions": dimensions,
        "stage_scores": stage_scores,
        "executive_summary": meta.get("executive_summary") or "",
        "answered_count": len(verdicts),
        "total_questions": meta.get("total_questions") or len(session.evidence_log or []),
        "verdict_counts": verdict_counts,
        "verdicts": verdicts,
        "has_report": session.status == "completed",
    }


@router.get("/api/teacher/classrooms/{classroom_id}/students/{student_id}/cognitive-profile")
def teacher_student_cognitive_profile(
    classroom_id: str,
    student_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """پروندهٔ شناختیِ یک دانش‌آموز: میانگینِ تجمیعی + آرایهٔ کاملِ سشن‌ها.

    دسترسی: معلمِ تخصیص‌یافته به همین کلاس (``ClassroomTeacher``) یا مدیرِ
    مدرسهٔ مالکِ کلاس. دانش‌آموز باید عضوِ همین کلاس باشد وگرنه ۴۰۴.
    """
    classroom = db.query(Classroom).filter(Classroom.id == classroom_id).first()
    if classroom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="کلاس یافت نشد.")

    assigned = (
        db.query(ClassroomTeacher.id)
        .filter(
            ClassroomTeacher.teacher_id == user.id,
            ClassroomTeacher.classroom_id == classroom_id,
        )
        .first()
    )
    school = db.query(School).filter(School.id == classroom.school_id).first()
    is_school_admin = school is not None and (
        school.creator_id == user.id or user.role in {ROLE_SUPER_ADMIN, "admin"}
    )
    if assigned is None and not is_school_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="این کلاس به شما تخصیص نیافته است.",
        )

    student = (
        db.query(User)
        .filter(
            User.id == student_id,
            User.classroom_id == classroom_id,
            User.role == "student",
        )
        .first()
    )
    if student is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="دانش‌آموز در این کلاس یافت نشد.",
        )

    sessions = (
        db.query(AssessmentSession)
        .filter(
            AssessmentSession.student_id == student_id,
            AssessmentSession.status == "completed",
        )
        .order_by(AssessmentSession.started_at.desc(), AssessmentSession.id.desc())
        .all()
    )

    # عنوانِ مفهومِ هر سشن — یک کوئریِ جمعی برای همهٔ concept_idها.
    concept_ids = {s.concept_id for s in sessions if s.concept_id}
    concept_titles: dict[int, str] = {}
    if concept_ids:
        rows = (
            db.query(Concept.id, Concept.name).filter(Concept.id.in_(concept_ids)).all()
        )
        concept_titles = {cid: (name or "") for cid, name in rows}

    session_payloads = [
        _session_profile_payload(s, concept_titles.get(s.concept_id, ""))
        for s in sessions
    ]

    # میانگینِ تجمیعی — دقیقاً با همان منطقِ ماتریسِ کلاس.
    buckets, completed_count = _student_cognitive_points(db, student.id)
    stage_scores: dict[str, Optional[float]] = {}
    all_points: list[float] = []
    for key, order, _title in COGNITIVE_STAGES:
        values = buckets.get(order) or []
        pct = _cognitive_pct(values)
        stage_scores[key] = pct
        if pct is not None:
            all_points.extend(values)
    overall = _cognitive_pct(all_points)
    status_key, status_fa = _cognitive_tier(overall)

    return {
        "student": {
            "id": student.id,
            "full_name": student.full_name or student.username,
            "username": student.username,
            "classroom_id": classroom.id,
            "classroom_name": classroom.name,
            "grade": classroom.grade,
            "major": classroom.major or "math",
        },
        # نمایِ پیش‌فرضِ مودال — میانگینِ تجمیعیِ همهٔ فهم‌سنجی‌های تکمیل‌شده.
        "aggregated": {
            "overall_score": overall,
            "dimensions": _dimension_scores(buckets),
            "sessions_count": completed_count,
            "status": status_fa,
            "status_key": status_key,
            "stage_scores": stage_scores,
        },
        "sessions": session_payloads,
    }


# ────────────────────── ۳) endpointِ دانش‌آموز ──────────────────────
@router.get("/api/student/classroom")
def get_my_classroom(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """وضعیتِ عضویتِ دانش‌آموز در کلاس — برای نمایشِ نشانِ کلاس در پنل."""
    if not user.classroom_id:
        return {"enrolled": False}
    classroom = db.query(Classroom).filter(Classroom.id == user.classroom_id).first()
    if classroom is None:
        return {"enrolled": False}
    school = db.query(School).filter(School.id == classroom.school_id).first()
    return {
        "enrolled": True,
        "school_id": classroom.school_id,
        "classroom_id": classroom.id,
        "school_name": school.name if school else "",
        "classroom_name": classroom.name,
        "grade": classroom.grade,
        "major": classroom.major,
    }


@router.post("/api/student/join-classroom")
def join_classroom(
    body: JoinClassroomIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """عضویتِ دانش‌آموز در کلاس با ``join_code`` (بی‌توجه به بزرگی/کوچکیِ حروف)."""
    code = body.join_code.strip().upper()
    classroom = (
        db.query(Classroom).filter(func.upper(Classroom.join_code) == code).first()
    )
    if classroom is None:
        raise HTTPException(status_code=404, detail="کدِ عضویت نامعتبر است.")

    school = db.query(School).filter(School.id == classroom.school_id).first()

    user.classroom_id = classroom.id
    user.school_id = classroom.school_id
    user.grade = classroom.grade
    db.commit()

    return {
        "success": True,
        "school_id": classroom.school_id,
        "classroom_id": classroom.id,
        "school_name": school.name if school else "",
        "classroom_name": classroom.name,
        "grade": classroom.grade,
        "major": classroom.major,
    }

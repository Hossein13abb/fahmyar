"""لاگ استفاده از هوش مصنوعی — همهٔ فراخوانی‌ها ثبت می‌شوند:

model_name, token_count, cost_usd, task_type, timestamp (+ provider, success)
و از فازِ آمارِ سوپرادمین: user_id و school_idِ کاربرِ فراخوانی‌کننده.
"""
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String, Text

from models.database import Base


class AIUsageLog(Base):
    __tablename__ = "ai_usage_logs"

    id = Column(Integer, primary_key=True)
    timestamp = Column(DateTime, default=datetime.utcnow, index=True)
    provider = Column(String(50), default="")
    model_name = Column(String(100), default="")
    task_type = Column(String(50), default="", index=True)  # generate_question | analyze_response | ...
    token_count = Column(Integer, default=0)
    cost_usd = Column(Float, default=0.0)
    success = Column(Boolean, default=True)
    error = Column(Text, nullable=True)
    # فاز سوپرادمین — انتسابِ فراخوانی به کاربر/مدرسه برای آمارِ مصرفِ هر مدرسه
    user_id = Column(Integer, nullable=True, index=True)
    school_id = Column(String(36), nullable=True, index=True)


# انواعِ وظیفهٔ مربوط به ساختِ آزمون (پیش‌نمایش/تولید در ExamBuilder) —
# در backfill برای پیوندِ لاگ‌های بی‌صاحب با آزمون‌های هم‌زمانه به‌کار می‌رود.
EXAM_TASK_TYPES = {
    "generate_konkur_preview",
    "exam_generation",
    "exam_builder",
}


def backfill_school_attribution(db: Session) -> dict[str, int]:
    """سینکِ یک‌بارهٔ لاگ‌های مصرفِ هوش مصنوعی با کاربر/مدرسه (فاز سوپرادمین).

    چهار اصلاحِ idempotent انجام می‌دهد:

    ۱) لاگ‌هایی که ``user_id`` دارند ولی ``school_id`` ندارند → school_id از
       کاربرِ متناظر پر می‌شود.
    ۲) لاگ‌های قدیمیِ بی‌صاحب (بدونِ user_id و school_id) که مدل و زمانِشان با
       تولیدِ فهم‌سنجِ یک دبیر هم‌خوانی دارد (پنجرهٔ ±۱۰ دقیقه) → به همان
       دبیر/مدرسه منتسب می‌شوند.
    ۲ب) لاگ‌های بی‌صاحبِ ساختِ آزمون (پیش‌نمایش/تولید در ExamBuilder) که زمان‌شان
       با ساختِ یک آزمون هم‌خوانی دارد → به دبیرِ همان آزمون منتسب می‌شوند.
    ۳) فهم‌سنج‌هایی که هزینهٔ ثبت‌شده دارند ولی هیچ لاگِ هم‌زمانی ندارند →
       یک ردیفِ لاگِ نماینده با کاربر/مدرسهٔ دبیر درج می‌شود تا آمارِ
       سوپرادمین صفرِ گمراه‌کننده نشان ندهد.
    ۴) اگر فقط یک مدرسه در کلِ دیتابیس وجود داشته باشد، لاگ‌های بی‌صاحبِ
       باقی‌مانده ناگزیر متعلق به همان مدرسه‌اند و به آن منظور می‌شوند.

    خروجی: شمارشِ اصلاحات برای لاگِ کنسول. اجرای دوباره کاری نمی‌کند.
    """
    from models.assignment import TeacherDiagnostic
    from models.exam import Exam
    from models.school import School
    from models.user import User

    updated_from_user = 0
    attributed_legacy = 0
    inserted_missing = 0
    single_school_fallback = 0

    # ۱) school_id از کاربر
    logs_missing_school = (
        db.query(AIUsageLog)
        .filter(AIUsageLog.school_id.is_(None), AIUsageLog.user_id.isnot(None))
        .all()
    )
    for log in logs_missing_school:
        user = db.query(User).filter(User.id == log.user_id).first()
        if user and user.school_id:
            log.school_id = user.school_id
            updated_from_user += 1

    def _naive(dt: datetime | None) -> datetime | None:
        if dt is not None and dt.tzinfo is not None:
            return dt.replace(tzinfo=None)
        return dt

    window = timedelta(minutes=10)

    # ۲ و ۳) پیوند با فهم‌سنج‌های دبیران — بر اساسِ مدل و پنجرهٔ زمانی
    diagnostics = (
        db.query(TeacherDiagnostic, User)
        .outerjoin(User, User.id == TeacherDiagnostic.teacher_id)
        .filter(TeacherDiagnostic.created_at.isnot(None))
        .all()
    )
    for diagnostic, teacher in diagnostics:
        teacher_id = teacher.id if teacher else None
        teacher_school = teacher.school_id if teacher else None
        if not teacher_id or not teacher_school:
            continue
        diag_model = (diagnostic.model_name or "").strip()
        diag_created = _naive(diagnostic.created_at)
        if diag_created is None:
            continue

        time_filter = [
            AIUsageLog.timestamp >= diag_created - window,
            AIUsageLog.timestamp <= diag_created + window,
        ]
        model_filter = [AIUsageLog.model_name == diag_model] if diag_model else []

        # ۲) لاگِ بی‌صاحبِ هم‌مدل و هم‌زمانه → منتسب به دبیر/مدرسه
        legacy_log = (
            db.query(AIUsageLog)
            .filter(
                AIUsageLog.school_id.is_(None),
                AIUsageLog.user_id.is_(None),
                *time_filter,
                *model_filter,
            )
            .first()
        )
        if legacy_log is not None:
            legacy_log.user_id = teacher_id
            legacy_log.school_id = teacher_school
            attributed_legacy += 1
            # با sessionهای autoflush=False، کوئریِ بعدیِ همین حلقه تغییرات را
            # نمی‌بیند و همان لاگ دوباره منتسب می‌شود؛ flush آن را قطعی می‌کند.
            db.flush()
            continue

        # اگر لاگِ منتسب‌شده‌ای در پنجره هست، این فهم‌سنج لاگِ خودش را دارد.
        attributed_log = (
            db.query(AIUsageLog.id)
            .filter(*time_filter, *model_filter)
            .first()
        )
        if attributed_log is not None:
            continue

        # ۳) هزینهٔ ثبت‌شده ولی لاگِ غایب → ردیفِ نماینده درج می‌شود
        cost = float(diagnostic.generation_cost_usd or 0.0)
        if cost > 0.0:
            db.add(
                AIUsageLog(
                    provider="openrouter",
                    model_name=diag_model,
                    task_type="generate_test_booklet",
                    token_count=0,
                    cost_usd=cost,
                    success=True,
                    error=None,
                    timestamp=diag_created,
                    user_id=teacher_id,
                    school_id=teacher_school,
                )
            )
            inserted_missing += 1

    # ۲ب) لاگ‌های بی‌صاحبِ ساختِ آزمون → آزمونِ هم‌زمانه (پنجرهٔ ±۱۰ دقیقه) —
    # پیش‌نمایش/تولیدِ ExamBuilder قبل از رکوردِ آزمون رخ می‌دهد؛ هر فراخوانیِ
    # بی‌صاحبِ هم‌زمانه با یک آزمون به دبیرِ همان آزمون برمی‌گردد.
    exam_events = [
        (exam, teacher)
        for exam, teacher in db.query(Exam, User)
        .outerjoin(User, User.id == Exam.teacher_id)
        .filter(Exam.created_at.isnot(None))
        .all()
        if teacher is not None and teacher.school_id
    ]
    if exam_events:
        ownerless_exam_logs = (
            db.query(AIUsageLog)
            .filter(
                AIUsageLog.school_id.is_(None),
                AIUsageLog.user_id.is_(None),
                AIUsageLog.task_type.in_(EXAM_TASK_TYPES),
                AIUsageLog.timestamp.isnot(None),
            )
            .all()
        )
        for log in ownerless_exam_logs:
            log_ts = _naive(log.timestamp)
            if log_ts is None:
                continue
            matched_teacher = next(
                (
                    teacher
                    for exam, teacher in exam_events
                    if abs((log_ts - _naive(exam.created_at)).total_seconds())
                    <= window.total_seconds()
                ),
                None,
            )
            if matched_teacher is not None:
                log.user_id = matched_teacher.id
                log.school_id = matched_teacher.school_id
                attributed_legacy += 1
        db.flush()

    # ۴) fallbackِ تک‌مدرسه‌ای — وقتی فقط یک مدرسه وجود دارد، هر لاگِ بی‌صاحبی
    # متعلق به همان مدرسه است (هیچ کاربرِ دیگری برای فراخوانی نبوده است).
    school_ids = [school.id for school in db.query(School.id).all()]
    if len(school_ids) == 1:
        remaining = (
            db.query(AIUsageLog).filter(AIUsageLog.school_id.is_(None)).all()
        )
        for log in remaining:
            log.school_id = school_ids[0]
            single_school_fallback += 1

    db.commit()
    return {
        "school_from_user": updated_from_user,
        "attributed_legacy": attributed_legacy,
        "inserted_missing": inserted_missing,
        "single_school_fallback": single_school_fallback,
    }

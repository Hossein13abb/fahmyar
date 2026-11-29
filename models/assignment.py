"""تکلیفِ فهم‌سنجیِ معلم — پلِ میان «انتخاب مبحث توسط معلم» و «آزمون ۱۰ سؤالیِ دانش‌آموز».

مدل عمداً ساده است: معلم یک مبحث را برای یک دانش‌آموز تعیین می‌کند
(``pending``)، دانش‌آموز آزمون را می‌دهد، و با ثبتِ نتیجه جلسه
(``session_id``) تکلیف ``completed`` می‌شود. هیچ نمره یا درصدی این‌جا نیست؛
وضعیت فقط «انجام‌شده / در انتظار» است.
"""
from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from sqlalchemy import JSON, Column, DateTime, Float, ForeignKey, Integer, String, Text

from models.database import Base


def _new_id() -> str:
    return str(uuid4())


class TeacherDiagnostic(Base):
    """قالبِ مشترکِ تشخیصیِ معلم — سؤال‌ها **یک‌بار** تولید و برای کلِ کلاس توزیع می‌شوند.

    چرا وجود دارد: اگر برای هر دانش‌آموز جداگانه سؤال تولید شود، نه هزینهٔ مدل
    قابل کنترل است و نه مقایسهٔ کلاسی معنا دارد. این‌جا یک ``stages_payload``
    می‌ماند و همهٔ تکالیف فقط به آن ارجاع می‌دهند.
    """

    __tablename__ = "teacher_diagnostics"

    id = Column(String(36), primary_key=True, default=_new_id)

    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(300), nullable=False, default="")
    subject = Column(String(64), nullable=False, default="")
    grade = Column(Integer, nullable=True)
    topic_id = Column(String(64), nullable=False, default="", index=True)
    topic_title = Column(String(300), nullable=False, default="")
    concept_id = Column(Integer, ForeignKey("concepts.id"), nullable=True, index=True)

    # snapshot کاملِ ۱۰ سؤالِ ۵ مرحله‌ای: متن، گزینه‌ها، کلید، کلمات ممنوعه و rubric.
    stages_payload = Column(JSON, nullable=False, default=dict)
    model_name = Column(String(120), nullable=True)
    generation_cost_usd = Column(Float, nullable=False, default=0.0)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "teacher_id": self.teacher_id,
            "title": self.title or "",
            "subject": self.subject or "",
            "grade": self.grade,
            "topic_id": self.topic_id or "",
            "topic_title": self.topic_title or "",
            "concept_id": self.concept_id,
            "model_name": self.model_name,
            "question_count": len((self.stages_payload or {}).get("questions") or []),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class DiagnosticAssignment(Base):
    __tablename__ = "diagnostic_assignments"

    # شناسهٔ رشته‌ای (UUID) تا لینک‌های اشتراکی/چاپی معلم قابل حدس نباشند.
    id = Column(String(36), primary_key=True, default=_new_id)

    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    student_name = Column(String(200), nullable=False, default="")

    subject = Column(String(64), nullable=False, default="")
    grade = Column(Integer, nullable=True)
    topic_id = Column(String(64), nullable=False, default="")
    topic_title = Column(String(300), nullable=False, default="")
    # مفهومِ متناظر در بانک (اختیاری) — برای تولید مستقیم دفترچه از همین تکلیف.
    concept_id = Column(Integer, ForeignKey("concepts.id"), nullable=True, index=True)

    # قالبِ مشترکی که این تکلیف از آن ساخته شده (اگر از مسیرِ معلم آمده باشد).
    teacher_diagnostic_id = Column(
        String(36), ForeignKey("teacher_diagnostics.id"), nullable=True, index=True
    )

    # pending | in_progress | completed
    status = Column(String(20), nullable=False, default="pending", index=True)
    session_id = Column(Integer, ForeignKey("assessment_sessions.id"), nullable=True)
    # فقط وقتی ``completed`` است پر می‌شود؛ در سیستم نمره/رتبه‌محور نیست،
    # ولی برای مقایسهٔ کلاسیِ معلم، عددِ خامِ تحلیل (۰ تا ۱۰۰) و tier نگه داشته می‌شود.
    score = Column(Float, nullable=True)
    tier = Column(String(40), nullable=True)

    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    completed_at = Column(DateTime, nullable=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "teacher_id": self.teacher_id,
            "student_id": self.student_id,
            "student_name": self.student_name or "",
            "subject": self.subject or "",
            "grade": self.grade,
            "topic_id": self.topic_id or "",
            "topic_title": self.topic_title or "",
            "concept_id": self.concept_id,
            "teacher_diagnostic_id": self.teacher_diagnostic_id,
            "status": self.status,
            "session_id": self.session_id,
            "score": self.score,
            "tier": self.tier,
            "note": self.note or "",
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
        }

"""تکلیفِ فهم‌سنجیِ معلم — پلِ میان «انتخاب مبحث توسط معلم» و «آزمون ۱۰ سؤالیِ دانش‌آموز».

مدل عمداً ساده است: معلم یک مبحث را برای یک دانش‌آموز تعیین می‌کند
(``pending``)، دانش‌آموز آزمون را می‌دهد، و با ثبتِ نتیجه جلسه
(``session_id``) تکلیف ``completed`` می‌شود. هیچ نمره یا درصدی این‌جا نیست؛
وضعیت فقط «انجام‌شده / در انتظار» است.
"""
from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from models.database import Base


def _new_id() -> str:
    return str(uuid4())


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

    # pending | completed
    status = Column(String(20), nullable=False, default="pending", index=True)
    session_id = Column(Integer, ForeignKey("assessment_sessions.id"), nullable=True)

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
            "status": self.status,
            "session_id": self.session_id,
            "note": self.note or "",
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
        }

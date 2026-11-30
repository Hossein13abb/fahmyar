"""آزمون تستیِ آنلاین معلم + پاسخنامه‌های دانش‌آموزان.

این آزمون **متفاوت** از زنجیرهٔ فهم‌سنجی ۵ مرحله‌ای است: چهارگزینه‌ای، با تایمر،
و هر گزینهٔ نادرست یک «دام مفهومی» دارد. نتیجه‌اش نمره و فهرست بدفهمی‌های
شناسایی‌شده است، نه حکمِ فهم — و همین بدفهمی‌ها ورودیِ تجویزِ فهم‌سنجی می‌شوند.
"""
from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from sqlalchemy import JSON, Column, DateTime, Float, ForeignKey, Integer, String

from models.database import Base


def _new_id() -> str:
    return str(uuid4())


class Exam(Base):
    __tablename__ = "exams"

    id = Column(String(36), primary_key=True, default=_new_id)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    title = Column(String(300), nullable=False, default="")
    subject = Column(String(64), nullable=False, default="", index=True)
    grade = Column(Integer, nullable=True, index=True)
    duration_minutes = Column(Integer, nullable=False, default=30)

    # [{id, text, options: [4], correct_option_index, distractors_misconception: {"1": {...}}}]
    questions = Column(JSON, nullable=False, default=list)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_teacher_dict(self) -> dict:
        return {
            "id": self.id,
            "teacher_id": self.teacher_id,
            "title": self.title or "",
            "subject": self.subject or "",
            "grade": self.grade,
            "duration_minutes": self.duration_minutes,
            "question_count": len(self.questions or []),
            "questions": self.questions or [],
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

    def to_student_dict(self) -> dict:
        """بدونِ کلیدِ پاسخ و بدونِ نقشهٔ دام‌ها — امنیتِ آزمون."""
        return {
            "id": self.id,
            "title": self.title or "",
            "subject": self.subject or "",
            "grade": self.grade,
            "duration_minutes": self.duration_minutes,
            "question_count": len(self.questions or []),
            "questions": [
                {
                    "id": q.get("id"),
                    "text": q.get("text"),
                    "options": list(q.get("options") or []),
                }
                for q in (self.questions or [])
                if isinstance(q, dict)
            ],
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class ExamSubmission(Base):
    __tablename__ = "exam_submissions"

    id = Column(String(36), primary_key=True, default=_new_id)
    exam_id = Column(String(36), ForeignKey("exams.id"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    student_name = Column(String(200), nullable=False, default="")

    answers = Column(JSON, nullable=False, default=dict)  # {question_id: selected_index}
    score = Column(Float, nullable=False, default=0.0)  # درصد ۰ تا ۱۰۰
    total_questions = Column(Integer, nullable=False, default=0)
    correct_count = Column(Integer, nullable=False, default=0)

    # [{question_id, selected_option, misconception_text, topic_id, topic_title}]
    detected_misconceptions = Column(JSON, nullable=False, default=list)

    submitted_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "exam_id": self.exam_id,
            "student_id": self.student_id,
            "student_name": self.student_name or "",
            "answers": self.answers or {},
            "score": self.score,
            "total_questions": self.total_questions,
            "correct_count": self.correct_count,
            "detected_misconceptions": self.detected_misconceptions or [],
            "submitted_at": self.submitted_at.isoformat() if self.submitted_at else None,
        }

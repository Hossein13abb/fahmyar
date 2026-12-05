"""بانکِ دائمیِ سؤال — آرشیوی ماندگار از سؤال‌های تولیدشده در کلِ سامانه.

پیش از این مدل، بانکِ سؤال فقط در لحظه از ``Exam.questions`` و
``TeacherDiagnostic.stages_payload`` ساخته می‌شد؛ یعنی هیچ ردیفِ ماندگاری
وجود نداشت و اگر آزمون/فهم‌سنجی حذف می‌شد، سؤال هم از دست می‌رفت. این جدول
هر سؤالِ تولیدشده (چه با هوش مصنوعی، چه دستی، چه کنکوری) را با فیلدهای
پایه/درس/مفهوم/صورتِ سؤال/گزینه‌ها/پاسخ/طراح نگه می‌دارد.

یکپارچگی (idempotency) با ``source_ref`` تضمین می‌شود: کلیدِ یکتایِ منبع
(مثلاً ``mcq:<exam_id>:<qid>`` یا ``diag:<diag_id>:<order>``). هر بار که
سینک اجرا شود، ردیف‌های تکراری ساخته نمی‌شوند.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String, Text

from models.database import Base

# انواعِ منبع (برای تفکیک در فیلتر و نمایش)
SOURCE_KINDS = ("mcq", "diagnostic", "session", "konkur")


class QuestionBankItem(Base):
    __tablename__ = "question_bank_items"

    id = Column(Integer, primary_key=True, autoincrement=True)

    # ── طبقه‌بندی ──
    grade = Column(Integer, nullable=True, index=True)
    subject = Column(String(64), nullable=False, default="", index=True)
    field = Column(String(80), nullable=True)  # رشته (ریاضی/تجربی/انسانی)
    concept_id = Column(Integer, ForeignKey("concepts.id"), nullable=True, index=True)
    concept_title = Column(String(300), nullable=True)
    topic_title = Column(String(300), nullable=True)

    # ── بدنهٔ سؤال ──
    question_text = Column(Text, nullable=False, default="")
    options = Column(JSON, nullable=True)  # list[str] یا None (سؤالِ تشریحی)
    correct_option_index = Column(Integer, nullable=True)
    correct_answer = Column(Text, nullable=True)  # متنِ پاسخ یا کلیدِ تشریحی
    question_type = Column(String(60), nullable=True)  # تستی/تشریحی/مرحله

    # ── طراح و منبع ──
    author_teacher_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    author_name = Column(String(200), nullable=True)
    source_tag = Column(String(120), nullable=True)
    source_kind = Column(String(20), nullable=False, default="mcq", index=True)
    # کلیدِ یکتایِ منبع برای جلوگیری از تکرار در سینک
    source_ref = Column(String(220), nullable=False, unique=True, index=True)

    # فرادادهٔ کمکی (stage_title، بدفهمی‌ها، عنوانِ آزمون/فهم‌سنجی و ...)
    meta = Column(JSON, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "grade": self.grade,
            "subject": self.subject or "",
            "field": self.field,
            "concept_id": self.concept_id,
            "concept_title": self.concept_title or "",
            "topic_title": self.topic_title or "",
            "question_text": self.question_text or "",
            "options": self.options,
            "correct_option_index": self.correct_option_index,
            "correct_answer": self.correct_answer,
            "question_type": self.question_type,
            "author_teacher_id": self.author_teacher_id,
            "author_name": self.author_name or "",
            "source_tag": self.source_tag or "",
            "source_kind": self.source_kind,
            "source_ref": self.source_ref,
            "meta": self.meta or {},
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

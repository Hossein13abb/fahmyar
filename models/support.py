"""تیکت‌های پشتیبانی و گزارشِ اشکالِ سؤال.

دو مسیرِ ورودی دارد:
  • «ارتباط با ما» — پیامِ عمومی (انتقاد، پیشنهاد، همکاری، خطا).
  • «گزارش اشکالِ سؤال» — از کنارِ هر سؤال؛ متن و شناسهٔ سؤال خودکار پیوست
    می‌شود تا کارشناس بدونِ جست‌وجو بداند کدام سؤال مشکل داشته.

وضعیتِ تیکت: ``pending`` → ``investigating`` → ``resolved``.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from models.database import Base

TICKET_TYPES = ("bug", "question_issue", "cooperation", "suggestion", "other")
TICKET_STATUSES = ("pending", "investigating", "resolved")

TICKET_TYPE_FA = {
    "bug": "خطای فنی",
    "question_issue": "اشکال در سؤال",
    "cooperation": "درخواست همکاری",
    "suggestion": "پیشنهاد",
    "other": "سایر",
}

TICKET_STATUS_FA = {
    "pending": "در انتظار بررسی",
    "investigating": "در حال بررسی",
    "resolved": "حل‌شده",
}


class UserFeedbackTicket(Base):
    __tablename__ = "user_feedback_tickets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    # کاربرِ مهمان هم می‌تواند پیام بفرستد؛ پس نال‌پذیر است.
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)

    ticket_type = Column(String(32), nullable=False, default="other", index=True)
    title = Column(String(300), nullable=False, default="")
    message = Column(Text, nullable=False, default="")

    # گزارشِ اشکالِ سؤال: شناسه و متنِ سؤال برای بازتولیدِ سریع.
    question_id = Column(String(120), nullable=True, index=True)
    question_context = Column(Text, nullable=True)

    contact_info = Column(String(200), nullable=True)
    status = Column(String(32), nullable=False, default="pending", index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "ticket_type": self.ticket_type,
            "ticket_type_fa": TICKET_TYPE_FA.get(self.ticket_type, self.ticket_type),
            "title": self.title or "",
            "message": self.message or "",
            "question_id": self.question_id,
            "question_context": self.question_context,
            "contact_info": self.contact_info,
            "status": self.status,
            "status_fa": TICKET_STATUS_FA.get(self.status, self.status),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

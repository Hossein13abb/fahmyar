"""ارتباط با ما و گزارشِ اشکالِ سؤال.

هر دو اندپوینت عمومی‌اند: کاربرِ واردشده شناسه‌اش ثبت می‌شود و کاربرِ مهمان
هم می‌تواند پیام بفرستد (توکنِ نامعتبر نادیده گرفته می‌شود، نه ۴۰۱).
"""
from __future__ import annotations

from typing import Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from api.routes_auth import _bearer
from config import settings
from models.database import get_db
from models.support import TICKET_TYPES, UserFeedbackTicket
from models.user import User

router = APIRouter(prefix="/api/support", tags=["support"])


def _optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """اگر توکنِ معتبر بود کاربر را برمی‌گرداند؛ وگرنه None (مهمان)."""
    if credentials is None:
        return None
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.JWT_SECRET,
            algorithms=[settings.JWT_ALGORITHM],
        )
        user_id = int(payload.get("sub", "0"))
    except Exception:  # noqa: BLE001
        return None
    return db.query(User).filter(User.id == user_id).first()


class SupportTicketIn(BaseModel):
    ticket_type: str = Field(default="other", max_length=32)
    title: str = Field(default="", max_length=300)
    message: str = Field(min_length=3, max_length=4000)
    contact_info: Optional[str] = Field(default=None, max_length=200)


class ReportQuestionIn(BaseModel):
    question_id: str = Field(min_length=1, max_length=120)
    title: str = Field(default="", max_length=300)
    message: str = Field(min_length=3, max_length=2000)
    question_context: Optional[str] = Field(default=None, max_length=8000)
    contact_info: Optional[str] = Field(default=None, max_length=200)


def _clean(value: Optional[str], limit: int) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] if text else None


@router.post("/ticket", status_code=status.HTTP_201_CREATED)
def create_ticket(
    body: SupportTicketIn,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(_optional_user),
):
    """ثبتِ پیامِ عمومیِ «ارتباط با ما»."""
    ticket_type = (body.ticket_type or "other").strip().lower()
    if ticket_type not in TICKET_TYPES:
        ticket_type = "other"

    ticket = UserFeedbackTicket(
        user_id=user.id if user else None,
        ticket_type=ticket_type,
        title=_clean(body.title, 300) or "پیام ارتباط با ما",
        message=body.message.strip(),
        contact_info=_clean(body.contact_info, 200),
        status="pending",
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return {
        "ok": True,
        "ticket": ticket.to_public_dict(),
        "message": "پیام شما ثبت شد؛ کارشناسانِ فهم‌یار در اولین فرصت بررسی می‌کنند.",
    }


@router.post("/report-question", status_code=status.HTTP_201_CREATED)
def report_question(
    body: ReportQuestionIn,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(_optional_user),
):
    """گزارشِ سریعِ اشکالِ یک سؤال؛ متن و شناسهٔ سؤال خودکار پیوست می‌شود."""
    ticket = UserFeedbackTicket(
        user_id=user.id if user else None,
        ticket_type="question_issue",
        title=_clean(body.title, 300) or "گزارش اشکال سؤال",
        message=body.message.strip(),
        question_id=body.question_id.strip()[:120],
        question_context=_clean(body.question_context, 8000),
        contact_info=_clean(body.contact_info, 200),
        status="pending",
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return {
        "ok": True,
        "ticket": ticket.to_public_dict(),
        "message": "گزارشِ شما ثبت شد؛ سؤال برای بازبینی به کارشناس ارسال شد.",
    }

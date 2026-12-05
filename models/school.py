"""فاز ۴۶ — معماریِ چندمستأجری: مدرسه، کلاس و معلمِ کلاس.

سه لایهٔ اصلی:

* ``School`` — هر مدرسه یک مستأجرِ مستقل است؛ سازندهٔ آن ``school_admin`` می‌شود.
* ``Classroom`` — کلاسِ هر مدرسه با یک ``join_code`` یکتا که دانش‌آموز با آن عضو می‌شود.
* ``ClassroomTeacher`` — پیوندِ چند‌به‌چندِ معلم و کلاس به‌ازای هر درس؛ یک معلم
  می‌تواند در چند مدرسه و چند کلاس درس بدهد.

ایزوله‌سازیِ داده در سطحِ همین سه جدول انجام می‌شود: معلم فقط دانش‌آموزانِ
کلاس‌هایی را می‌بیند که در ``ClassroomTeacher`` به او تخصیص یافته‌اند، و
مدیرِ مدرسه فقط مدرسهٔ خودش را مدیریت می‌کند.
"""
from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from models.database import Base

SCHOOL_TYPES = {"public", "private", "sampad", "nemooneh"}
SCHOOL_GENDERS = {"boys", "girls", "mixed"}
CLASSROOM_MAJORS = {"math", "empirical"}


def _new_id() -> str:
    return str(uuid4())


class School(Base):
    __tablename__ = "schools"

    id = Column(String(36), primary_key=True, default=_new_id)
    name = Column(String(200), nullable=False, default="")
    province = Column(String(100), nullable=False, default="")
    city = Column(String(100), nullable=False, default="")
    # public | private | sampad (تیزهوشان) | nemooneh
    school_type = Column(String(20), nullable=False, default="public")
    # boys | girls | mixed
    gender = Column(String(10), nullable=False, default="mixed")
    creator_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name or "",
            "province": self.province or "",
            "city": self.city or "",
            "school_type": self.school_type or "public",
            "gender": self.gender or "mixed",
            "creator_id": self.creator_id,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Classroom(Base):
    __tablename__ = "classrooms"
    __table_args__ = (UniqueConstraint("join_code", name="uq_classrooms_join_code"),)

    id = Column(String(36), primary_key=True, default=_new_id)
    school_id = Column(String(36), ForeignKey("schools.id"), nullable=False, index=True)
    name = Column(String(200), nullable=False, default="")
    grade = Column(Integer, nullable=False, default=10)
    # math (ریاضی) | empirical (تجربی)
    major = Column(String(20), nullable=False, default="math")
    # کدِ یکتای ۶ کاراکتریِ صعودی برای عضویتِ دانش‌آموز — مثل FAH101
    join_code = Column(String(12), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "school_id": self.school_id,
            "name": self.name or "",
            "grade": self.grade,
            "major": self.major or "math",
            "join_code": self.join_code or "",
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class ClassroomTeacher(Base):
    __tablename__ = "classroom_teachers"
    __table_args__ = (
        UniqueConstraint(
            "teacher_id", "classroom_id", "subject", name="uq_classroom_teacher_subject"
        ),
    )

    id = Column(String(36), primary_key=True, default=_new_id)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    classroom_id = Column(String(36), ForeignKey("classrooms.id"), nullable=False, index=True)
    subject = Column(String(64), nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "teacher_id": self.teacher_id,
            "classroom_id": self.classroom_id,
            "subject": self.subject or "",
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

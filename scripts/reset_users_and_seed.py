"""Phase 47 — wipe demo data and seed the three known accounts.

Usage (from the repository root):

    python scripts/reset_users_and_seed.py

What it does:

1. Deletes every row from ``exam_submissions``, ``diagnostic_assignments``,
   ``exams``, ``teacher_diagnostics``, ``classroom_teachers``, ``classrooms``,
   ``schools`` and ``users`` (child tables first, so foreign keys stay valid).
2. Seeds four accounts with known passwords:
   * ``student / student123`` — role ``student``
   * ``teacher / teacher123`` — role ``teacher``
   * ``admin / admin123``     — role ``school_admin``
   * ``superadmin / superadmin123`` — role ``super_admin``
3. Seeds one demo school, one classroom (``RSH101``), assigns the teacher to
   the classroom for ``geometry`` and enrolls the student.

The script is idempotent: running it again gives the exact same clean slate.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.routes_auth import hash_password  # noqa: E402
from models.assignment import DiagnosticAssignment, TeacherDiagnostic  # noqa: E402
from models.database import SessionLocal, init_db  # noqa: E402
from models.exam import Exam, ExamSubmission  # noqa: E402
from models.question import AssessmentSession, Question  # noqa: E402
from models.school import Classroom, ClassroomTeacher, School  # noqa: E402
from models.user import (  # noqa: E402
    ROLE_SCHOOL_ADMIN,
    ROLE_STUDENT,
    ROLE_SUPER_ADMIN,
    ROLE_TEACHER,
    User,
)

# Child tables first; ``users`` last because schools/classrooms point at it.
# ``AssessmentSession`` را قبل از ``User`` پاک می‌کنیم چون به آن اشاره دارد.
WIPE_ORDER = [
    ExamSubmission,
    DiagnosticAssignment,
    Exam,
    TeacherDiagnostic,
    AssessmentSession,
    Question,
    ClassroomTeacher,
    Classroom,
    School,
    User,
]

DEMO_SCHOOL_NAME = "دبیرستان نمونه رشد"
DEMO_CLASSROOM_NAME = "کلاس ۱۰۱ ریاضی"
DEMO_JOIN_CODE = "RSH101"


def wipe(db) -> None:
    for model in WIPE_ORDER:
        db.query(model).delete(synchronize_session=False)
    db.commit()


def seed(db) -> None:
    student = User(
        username="student",
        password_hash=hash_password("student123"),
        role=ROLE_STUDENT,
        grade=10,
        major="math",
        full_name="علی رضایی (دانش‌آموز)",
    )
    teacher = User(
        username="teacher",
        password_hash=hash_password("teacher123"),
        role=ROLE_TEACHER,
        full_name="استاد احمدی (دبیر)",
    )
    admin = User(
        username="admin",
        password_hash=hash_password("admin123"),
        role=ROLE_SCHOOL_ADMIN,
        full_name="مدیریت دبیرستان",
    )
    superadmin = User(
        username="superadmin",
        password_hash=hash_password("superadmin123"),
        role=ROLE_SUPER_ADMIN,
        full_name="مدیر کل پلتفرم فهم‌یار",
    )
    db.add_all([student, teacher, admin, superadmin])
    db.flush()

    school = School(
        name=DEMO_SCHOOL_NAME,
        province="تهران",
        city="تهران",
        school_type="sampad",
        gender="mixed",
        creator_id=admin.id,
    )
    db.add(school)
    db.flush()

    classroom = Classroom(
        school_id=school.id,
        name=DEMO_CLASSROOM_NAME,
        grade=10,
        major="math",
        join_code=DEMO_JOIN_CODE,
    )
    db.add(classroom)
    db.flush()

    db.add(
        ClassroomTeacher(
            teacher_id=teacher.id,
            classroom_id=classroom.id,
            subject="geometry",
        )
    )

    # Teacher membership + student enrollment (mirrors the join_classroom flow).
    teacher.school_id = school.id
    student.school_id = school.id
    student.classroom_id = classroom.id
    db.commit()

    print("✅ Clean slate ready.")
    print(f"   👤 student / student123  → {student.full_name}")
    print(f"   👨‍🏫 teacher / teacher123  → {teacher.full_name}")
    print(f"   🏫 admin   / admin123    → {admin.full_name}")
    print(f"   🛡️ superadmin / superadmin123 → {superadmin.full_name}")
    print(
        f"   🏫 school «{school.name}» · classroom «{classroom.name}» · "
        f"join_code={classroom.join_code} · teacher subject=geometry"
    )


def main() -> None:
    init_db()
    db = SessionLocal()
    try:
        wipe(db)
        seed(db)
    finally:
        db.close()


if __name__ == "__main__":
    main()

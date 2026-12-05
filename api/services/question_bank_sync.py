"""همگام‌سازیِ بانکِ دائمیِ سؤال با منابعِ تولیدِ سؤال.

منابع:
  * ``Exam.questions`` — سؤال‌های تستیِ آزمون‌های ذخیره‌شده (هوش مصنوعی یا دستی).
  * ``TeacherDiagnostic.stages_payload`` — سؤال‌های فهم‌سنجیِ ۵ مرحله‌ای.
  * ``Question`` — سؤال‌های تولیدشده برای سشن‌های فهم‌سنجیِ دانش‌آموز.
  * خروجیِ PDFِ کنکوریِ تأییدشده (از طریقِ ``add_konkur_questions``).

``sync_question_bank`` idempotent است: کلیدِ یکتایِ ``source_ref`` مانع از
ساختِ ردیفِ تکراری می‌شود. این تابع هم به‌صورتِ خودکار پس از تولیدِ آزمون/
فهم‌سنجی صدا زده می‌شود، هم از اندپوینتِ صریحِ ``POST .../sync``.
"""
from __future__ import annotations

import hashlib
from typing import Iterable, Optional

from sqlalchemy.orm import Session

from models.assignment import TeacherDiagnostic
from models.concept import Concept
from models.exam import Exam
from models.question import Question
from models.question_bank import QuestionBankItem
from models.user import User

# ─────────────────────────── کمک‌تابع‌ها ───────────────────────────
def _norm_subject(value: Optional[str]) -> str:
    return str(value or "").strip().lower()


def _author_name(user: Optional[User]) -> str:
    if user is None:
        return ""
    return (user.full_name or "").strip() or user.username or f"معلم #{user.id}"


def _distractor_titles(question: dict) -> list[str]:
    titles: list[str] = []
    distractors = question.get("distractors_misconception") or {}
    if isinstance(distractors, dict):
        for entry in distractors.values():
            if not isinstance(entry, dict):
                continue
            title = str(entry.get("topic_title") or "").strip()
            if title and title not in titles:
                titles.append(title)
    return titles


def _distractor_detail(question: dict) -> dict[str, dict]:
    correct = str(question.get("correct_option_index"))
    detail: dict[str, dict] = {}
    distractors = question.get("distractors_misconception") or {}
    if isinstance(distractors, dict):
        for k, entry in distractors.items():
            key = str(k)
            if key not in {"0", "1", "2", "3"} or key == correct:
                continue
            data = entry if isinstance(entry, dict) else {}
            detail[key] = {
                "misconception_text": str(data.get("misconception_text") or "").strip(),
                "topic_title": str(data.get("topic_title") or "").strip(),
            }
    return detail


def _answer_text(options, correct_index) -> Optional[str]:
    if isinstance(options, list) and isinstance(correct_index, int) and 0 <= correct_index < len(options):
        return str(options[correct_index]).strip()
    return None


def _existing_refs(db: Session) -> set[str]:
    return {row[0] for row in db.query(QuestionBankItem.source_ref).all() if row[0]}


def _author_map(db: Session, teacher_ids: Iterable[int]) -> dict[int, str]:
    ids = {int(t) for t in teacher_ids if t is not None}
    if not ids:
        return {}
    rows = db.query(User.id, User.full_name, User.username).filter(User.id.in_(ids)).all()
    return {
        int(uid): ((full_name or "").strip() or username or f"معلم #{uid}")
        for uid, full_name, username in rows
    }


# ─────────────────────── سازندهٔ ردیف از منابع ───────────────────────
def _from_exam(exam: Exam, question: dict, index: int, names: dict[int, str]) -> Optional[dict]:
    text = str(question.get("text") or "").strip()
    if not text:
        return None
    qid = str(question.get("id") or f"q{index + 1}")
    options = question.get("options")
    correct_index = question.get("correct_option_index")
    try:
        correct_index = int(correct_index) if correct_index is not None else None
    except (TypeError, ValueError):
        correct_index = None
    distractors = _distractor_titles(question)
    return {
        "grade": exam.grade,
        "subject": exam.subject or "",
        "concept_title": None,
        "topic_title": distractors[0] if distractors else (exam.title or ""),
        "question_text": text,
        "options": list(options) if isinstance(options, list) else None,
        "correct_option_index": correct_index,
        "correct_answer": _answer_text(options, correct_index),
        "question_type": "mcq",
        "author_teacher_id": exam.teacher_id,
        "author_name": names.get(int(exam.teacher_id or 0), ""),
        "source_tag": str(question.get("source_tag") or "").strip()[:120] or None,
        "source_kind": "mcq",
        "source_ref": f"mcq:{exam.id}:{qid}",
        "meta": {
            "exam_title": exam.title or "",
            "distractors": distractors,
            "distractors_detail": _distractor_detail(question),
        },
    }


def _from_diagnostic(
    diag: TeacherDiagnostic, snap: dict, index: int, names: dict[int, str]
) -> Optional[dict]:
    text = str(snap.get("text") or "").strip()
    if not text:
        return None
    order = snap.get("order") or (index + 1)
    options = snap.get("options")
    correct_index = snap.get("correct_option_index")
    try:
        correct_index = int(correct_index) if correct_index is not None else None
    except (TypeError, ValueError):
        correct_index = None
    misconceptions = [
        str(m.get("text") or m.get("misconception_text") or "").strip()
        if isinstance(m, dict)
        else str(m or "").strip()
        for m in (snap.get("mapped_misconceptions") or [])
    ]
    return {
        "grade": diag.grade,
        "subject": diag.subject or "",
        "concept_id": diag.concept_id,
        "concept_title": diag.topic_title or None,
        "topic_title": diag.topic_title or (diag.title or ""),
        "question_text": text,
        "options": list(options) if isinstance(options, list) else None,
        "correct_option_index": correct_index,
        "correct_answer": _answer_text(options, correct_index),
        "question_type": str(snap.get("stage_title") or snap.get("stage") or "diagnostic")[:60],
        "author_teacher_id": diag.teacher_id,
        "author_name": names.get(int(diag.teacher_id or 0), ""),
        "source_tag": None,
        "source_kind": "diagnostic",
        "source_ref": f"diag:{diag.id}:{order}",
        "meta": {
            "title": diag.title or "",
            "stage": snap.get("stage"),
            "stage_title": snap.get("stage_title"),
            "stage_count": (diag.stages_payload or {}).get("stage_count") if isinstance(diag.stages_payload, dict) else None,
            "misconceptions": [m for m in misconceptions if m],
        },
    }


def _from_question(q: Question, concept: Optional[Concept], names: dict[int, str]) -> Optional[dict]:
    text = str(q.text or "").strip()
    if not text:
        return None
    rubric = q.rubric if isinstance(q.rubric, dict) else {}
    options = rubric.get("options")
    correct_index = rubric.get("correct_option_index")
    try:
        correct_index = int(correct_index) if correct_index is not None else None
    except (TypeError, ValueError):
        correct_index = None
    return {
        "grade": concept.grade if concept else None,
        "subject": concept.subject if concept else "",
        "concept_id": q.concept_id,
        "concept_title": concept.name if concept else None,
        "topic_title": concept.name if concept else None,
        "question_text": text,
        "options": list(options) if isinstance(options, list) else None,
        "correct_option_index": correct_index,
        "correct_answer": _answer_text(options, correct_index) or str(rubric.get("correct_reasoning") or "").strip() or None,
        "question_type": str(q.question_type or "session")[:60],
        "author_teacher_id": None,
        "author_name": "",
        "source_tag": None,
        "source_kind": "session",
        "source_ref": f"session:{q.id}",
        "meta": {"difficulty": q.difficulty, "cognitive_type": q.cognitive_type},
    }


# ─────────────────── سازندهٔ ردیف برای یک منبعِ تازه ───────────────────
def items_for_exam(db: Session, exam: Exam) -> list[dict]:
    """ردیف‌های بانک برای همهٔ سؤال‌های یک آزمونِ ذخیره‌شده."""
    names = _author_map(db, [exam.teacher_id])
    items: list[dict] = []
    for index, question in enumerate(exam.questions or []):
        if not isinstance(question, dict):
            continue
        item = _from_exam(exam, question, index, names)
        if item:
            items.append(item)
    return items


def items_for_diagnostic(db: Session, diag: TeacherDiagnostic) -> list[dict]:
    """ردیف‌های بانک برای همهٔ سؤال‌های یک فهم‌سنجیِ ۵ مرحله‌ای."""
    names = _author_map(db, [diag.teacher_id])
    payload = diag.stages_payload if isinstance(diag.stages_payload, dict) else {}
    items: list[dict] = []
    for index, snap in enumerate(payload.get("questions") or []):
        if not isinstance(snap, dict):
            continue
        item = _from_diagnostic(diag, snap, index, names)
        if item:
            items.append(item)
    return items


# ─────────────────────────── درج / سینک ───────────────────────────
def add_bank_items(db: Session, items: Iterable[dict]) -> int:
    """ردیف‌های تازه را اضافه می‌کند (بدونِ commit) و تعدادِ افزوده‌شده را برمی‌گرداند.

    برای هوک‌های داخلِ تراکنشِ سازندهٔ آزمون/فهم‌سنجی استفاده می‌شود تا با
    ``db.commit()`` والد یک‌جا ذخیره شوند.
    """
    existing = _existing_refs(db)
    added = 0
    for item in items:
        if not item:
            continue
        ref = str(item.get("source_ref") or "").strip()
        if not ref or ref in existing:
            continue
        existing.add(ref)
        db.add(QuestionBankItem(**item))
        added += 1
    return added


def _collect_exam_items(db: Session, names: dict[int, str], refs: set[str]) -> list[dict]:
    items: list[dict] = []
    for exam in db.query(Exam).all():
        for index, question in enumerate(exam.questions or []):
            if not isinstance(question, dict):
                continue
            item = _from_exam(exam, question, index, names)
            if item and item["source_ref"] not in refs:
                refs.add(item["source_ref"])
                items.append(item)
    return items


def _collect_diagnostic_items(db: Session, names: dict[int, str], refs: set[str]) -> list[dict]:
    items: list[dict] = []
    for diag in db.query(TeacherDiagnostic).all():
        payload = diag.stages_payload if isinstance(diag.stages_payload, dict) else {}
        for index, snap in enumerate(payload.get("questions") or []):
            if not isinstance(snap, dict):
                continue
            item = _from_diagnostic(diag, snap, index, names)
            if item and item["source_ref"] not in refs:
                refs.add(item["source_ref"])
                items.append(item)
    return items


def _collect_session_items(db: Session, names: dict[int, str], refs: set[str]) -> list[dict]:
    items: list[dict] = []
    concept_ids = {q.concept_id for q in db.query(Question.concept_id).all() if q.concept_id}
    concepts = {
        c.id: c for c in db.query(Concept).filter(Concept.id.in_(concept_ids)).all()
    } if concept_ids else {}
    for q in db.query(Question).all():
        item = _from_question(q, concepts.get(q.concept_id), names)
        if item and item["source_ref"] not in refs:
            refs.add(item["source_ref"])
            items.append(item)
    return items


def sync_question_bank(db: Session) -> dict:
    """کلِ منابع را می‌گردد و ردیف‌های غایب را به بانک اضافه می‌کند.

    خروجی: شمارشِ ردیف‌های افزوده‌شده به تفکیکِ منبع.
    """
    refs = _existing_refs(db)

    teacher_ids = [row[0] for row in db.query(Exam.teacher_id).all()]
    teacher_ids += [row[0] for row in db.query(TeacherDiagnostic.teacher_id).all()]
    names = _author_map(db, teacher_ids)

    exam_items = _collect_exam_items(db, names, refs)
    diag_items = _collect_diagnostic_items(db, names, refs)
    session_items = _collect_session_items(db, names, refs)

    for item in exam_items + diag_items + session_items:
        db.add(QuestionBankItem(**item))

    if exam_items or diag_items or session_items:
        db.commit()

    return {
        "added": {
            "mcq": len(exam_items),
            "diagnostic": len(diag_items),
            "session": len(session_items),
            "konkur": 0,
        },
        "total_added": len(exam_items) + len(diag_items) + len(session_items),
    }


def add_konkur_questions(db: Session, questions: Iterable[dict], *, grade=None, field=None, author: Optional[User] = None) -> int:
    """سؤال‌های تأییدشدهٔ PDFِ کنکوری را در بانک ثبت می‌کند (idempotent با هشِ متن)."""
    refs = _existing_refs(db)
    author_name = _author_name(author)
    added = 0
    for q in questions:
        if not isinstance(q, dict):
            continue
        text = str(q.get("text") or "").strip()
        if not text:
            continue
        digest = hashlib.sha1(text.encode("utf-8")).hexdigest()[:20]
        ref = f"konkur:{digest}"
        if ref in refs:
            continue
        refs.add(ref)
        options = q.get("options")
        correct_answer = q.get("correct_answer")  # 1..4
        correct_index = None
        try:
            if correct_answer is not None and 1 <= int(correct_answer) <= 4:
                correct_index = int(correct_answer) - 1
        except (TypeError, ValueError):
            correct_index = None
        db.add(
            QuestionBankItem(
                grade=grade,
                subject=str(q.get("subject") or "").strip() or "",
                field=field,
                topic_title=str(q.get("topic") or "").strip() or None,
                question_text=text,
                options=list(options) if isinstance(options, list) else None,
                correct_option_index=correct_index,
                correct_answer=_answer_text(options, correct_index),
                question_type="konkur",
                author_teacher_id=author.id if author else None,
                author_name=author_name,
                source_tag=str(q.get("source_tag") or "").strip()[:120] or None,
                source_kind="konkur",
                source_ref=ref,
                meta={
                    "explanation": str(q.get("explanation") or "").strip(),
                    "difficulty": str(q.get("difficulty") or "").strip(),
                },
            )
        )
        added += 1
    return added

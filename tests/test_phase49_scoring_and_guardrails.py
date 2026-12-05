"""فاز ۴۹ — امتیازدهیِ منصفانه، سطح‌های هم‌راستا با درصد، و گاردریلِ کتابِ درسیِ ۱۴۰۵.

سه چیز این‌جا تضمین می‌شود:
  ۱. وزن‌های امتیاز: درست ۱٫۰، نیمه‌درست ۰٫۵، نادرست و شواهدِ ناکافی ۰٫۰.
  ۲. سطح از درصد مشتق می‌شود؛ ۶۰٪ همیشه آبی/ایندیگو است و هرگز قرمز نمی‌شود.
     اگر هیچ پاسخِ نادرستی وجود نداشته باشد، سطحِ قرمز ممنوع است.
  ۳. برچسبِ تحقیرآمیز در هیچ خروجیِ کارنامه (حتی اگر مدل نوشته باشد) دیده نمی‌شود
     و قانونِ تخلف‌ناپذیرِ کتابِ درسی (چاپ ۱۴۰۵) در پرامپت‌ها تزریق شده است.

همهٔ تست‌ها mock هستند — هیچ فراخوانیِ واقعیِ مدل انجام نمی‌شود.
"""
from __future__ import annotations

import asyncio
import json

import pytest

from ai.cross_check import (
    STAGE_STATUS_CORRECT,
    STAGE_STATUS_HALF,
    STAGE_STATUS_INSUFFICIENT,
    STAGE_STATUS_WRONG,
    TIER_TITLES,
)
from ai.exam_generator import CURRICULUM_LAW_1405, SYSTEM_SYLLABUS_WARNING
from ai.stage_chain import (
    TOTAL_QUESTIONS,
    QUESTIONS_PER_STAGE,
    build_booklet_prompt,
    stage_key,
    stage_of_order,
)

#: برچسبِ ممنوعه — با escape نوشته می‌شود تا این فایل خودش در جست‌وجوی
#: سراسریِ مخزن آلوده نشود، ولی تست همان عبارتِ واقعی را بسازد.
_BANNED_LABEL = "\u062A\u0648\u0647\u0645\u0650 \u062F\u0627\u0646\u0627\u06CC\u06CC"
_BANNED_WORD = "\u062F\u0627\u0646\u0627\u06CC\u06CC"


class _Resp:
    def __init__(self, text: str):
        self.text = text
        self.model_name = "fake-model"
        self.total_cost_usd = 0.0
        self.total_tokens = 100
        self.prompt_tokens = 80
        self.completion_tokens = 20
        self.attempts = 1


class _Concept:
    name = "قانون اهم"
    subject = "فیزیک"
    grade = "11"
    topic = ""
    chapter = ""
    core_propositions = ["رابطهٔ ولتاژ، جریان و مقاومت"]
    common_misconceptions = ["مقاومت با ولتاژ عوض می‌شود"]


def _ten_rows() -> list[dict]:
    rows = []
    for order in range(1, TOTAL_QUESTIONS + 1):
        exam_type = stage_key(order)
        row = {
            "order": order,
            "stage": stage_of_order(order),
            "stage_slot": (order - 1) % QUESTIONS_PER_STAGE + 1,
            "exam_type": exam_type,
            "stage_title": f"مرحله {stage_of_order(order)}",
            "text": f"سؤال شمارهٔ {order}",
            "options": [],
            "correct_option_index": None,
            "forbidden_words": [],
            "expected_logic": "منطقِ آزمون",
        }
        if exam_type == "mask_mcq":
            row["options"] = ["۰٫۳۳", "۳", "۱۶", "۴۸"]
            row["correct_option_index"] = 1
        rows.append(row)
    return rows


def _answers_all(text: str = "پاسخِ کامل و درست") -> dict[int, str]:
    return {o: text for o in range(1, TOTAL_QUESTIONS + 1)}


def _per_question(statuses: list[str]) -> list[dict]:
    return [
        {
            "order": order,
            "status": status,
            "cognitive_verdict": "تحلیلِ این سؤال ثبت شد.",
            "qualitative_feedback": "تحلیلِ این سؤال ثبت شد.",
            "evidence_type": "weak_confirming",
            "confidence": 0.5,
        }
        for order, status in enumerate(statuses, start=1)
    ]


def _run_analysis(monkeypatch, payload: dict) -> dict:
    import ai.cross_check as cc

    class _Router:
        async def generate(self, *a, **k):
            return _Resp(json.dumps(payload, ensure_ascii=False))

    monkeypatch.setattr(cc, "get_router", lambda: _Router())
    return asyncio.run(
        cc.analyze_stage_chain("قانون اهم", _ten_rows(), _answers_all())
    )


# ═══════════════════════════════════════════════════════════════════════════
# بند ۲ — امتیازِ منصفانه و سطح‌بندی
# ═══════════════════════════════════════════════════════════════════════════
def test_five_correct_two_partial_three_insufficient_is_sixty_indigo(monkeypatch):
    """۵ درست + ۲ نیمه‌درست + ۳ شواهدِ ناکافی از ۱۰ ⇒ ۶۰٪ و ایندیگو، هرگز قرمز."""
    statuses = (
        [STAGE_STATUS_CORRECT] * 5
        + [STAGE_STATUS_HALF] * 2
        + [STAGE_STATUS_INSUFFICIENT] * 3
    )
    payload = {
        "mastery_status": "ILLUSION_OF_COMPETENCE",
        "per_question": _per_question(statuses),
        "cross_check_findings": [],
        "improvement_suggestions": [],
    }
    result = _run_analysis(monkeypatch, payload)

    assert result["score_percent"] == pytest.approx(60.0)
    assert result["earned_points"] == pytest.approx(6.0)
    assert result["total_questions"] == 10
    assert result["tier"] == "indigo"
    assert result["tier"] != "rose"
    assert result["tier_title"] == TIER_TITLES["indigo"]


def test_tier_bands_follow_score_exactly(monkeypatch):
    """مرزهای سطح‌ها: ۱۰۰⇒سبز، ۷۵⇒سبز، ۷۰⇒آبی، ۵۰⇒آبی، ۴۰⇒کهربایی، ۲۰⇒قرمز."""
    cases = [
        ([STAGE_STATUS_CORRECT] * 10, "emerald"),
        ([STAGE_STATUS_CORRECT] * 7 + [STAGE_STATUS_HALF] * 1 + [STAGE_STATUS_WRONG] * 2, "emerald"),
        ([STAGE_STATUS_CORRECT] * 7 + [STAGE_STATUS_WRONG] * 3, "indigo"),
        ([STAGE_STATUS_CORRECT] * 5 + [STAGE_STATUS_WRONG] * 5, "indigo"),
        ([STAGE_STATUS_CORRECT] * 4 + [STAGE_STATUS_WRONG] * 6, "amber"),
        ([STAGE_STATUS_CORRECT] * 2 + [STAGE_STATUS_WRONG] * 8, "rose"),
    ]
    for statuses, expected_tier in cases:
        payload = {
            "mastery_status": "PARTIAL_FRAGMENTED",
            "per_question": _per_question(statuses),
            "cross_check_findings": [],
            "improvement_suggestions": [],
        }
        result = _run_analysis(monkeypatch, payload)
        assert result["tier"] == expected_tier, (result["score_percent"], result["tier"])


def test_zero_incorrect_never_red(monkeypatch):
    """اگر هیچ پاسخِ نادرستی نباشد، سطحِ قرمز ممنوع است — حتی با ۰٪ امتیاز."""
    statuses = [STAGE_STATUS_INSUFFICIENT] * 10
    payload = {
        "mastery_status": "PARTIAL_FRAGMENTED",
        "per_question": _per_question(statuses),
        "cross_check_findings": [],
        "improvement_suggestions": [],
    }
    result = _run_analysis(monkeypatch, payload)

    assert result["score_percent"] == pytest.approx(0.0)
    assert result["tier"] != "rose"


# ═══════════════════════════════════════════════════════════════════════════
# بند ۲ — ممنوعیتِ مطلقِ برچسبِ تحقیرآمیز
# ═══════════════════════════════════════════════════════════════════════════
def test_banned_label_never_survives_in_report_payload(monkeypatch):
    """حتی اگر مدل خودش برچسبِ تحقیرآمیز را بنویسد، کارنامه آن را نشان نمی‌دهد."""
    payload = {
        "mastery_status": "ILLUSION_OF_COMPETENCE",
        "persona_title": _BANNED_LABEL,
        "executive_summary": f"این دانش‌آموز دچارِ {_BANNED_LABEL} است.",
        "per_question": _per_question(
            [STAGE_STATUS_CORRECT] * 5
            + [STAGE_STATUS_HALF] * 2
            + [STAGE_STATUS_INSUFFICIENT] * 3
        ),
        "cross_check_findings": [],
        "improvement_suggestions": [f"مراقبِ {_BANNED_LABEL} باش."],
    }
    result = _run_analysis(monkeypatch, payload)
    dumped = json.dumps(result, ensure_ascii=False)

    assert _BANNED_WORD not in dumped
    assert result["tier"] == "indigo"


def test_exam_report_payload_has_no_banned_label_and_matches_score():
    """کارنامهٔ نهاییِ آزمون: نه برچسبِ ممنوعه، نه سطحِ ناسازگار با درصد."""
    from reports.exam_report import build_exam_report

    statuses = (
        [STAGE_STATUS_CORRECT] * 5
        + [STAGE_STATUS_HALF] * 2
        + [STAGE_STATUS_INSUFFICIENT] * 3
    )
    evidence_log = [
        {
            "question_id": f"q{order}",
            "order": order,
            "exam_type": "conceptual",
            "question_text": f"سؤال {order}",
            "evidence": [
                {
                    "status": status,
                    "confidence": 0.5,
                    "reasoning": "تحلیلِ این سؤال ثبت شد.",
                    "qualitative_feedback": "تحلیلِ این سؤال ثبت شد.",
                }
            ],
        }
        for order, status in enumerate(statuses, start=1)
    ]

    class _Session:
        id = 1
        student_id = 1
        concept_id = None
        status = "completed"
        evidence_log = None  # در __init__ پر می‌شود
        current_hypotheses = [
            {
                "type": "exam_meta",
                "mastery_status": "ILLUSION_OF_COMPETENCE",
                "persona_title": _BANNED_LABEL,
                "executive_summary": f"این دانش‌آموز دچارِ {_BANNED_LABEL} است.",
                "dimensions": [],
                "suggestions": [f"مراقبِ {_BANNED_LABEL} باش."],
                "cross_check_findings": [],
            }
        ]

    session = _Session()
    session.evidence_log = evidence_log

    report = build_exam_report(None, session)
    dumped = json.dumps(report, ensure_ascii=False)

    assert _BANNED_WORD not in dumped
    assert report["score_percent"] == pytest.approx(60.0)
    assert report["tier"] == "indigo"
    assert report["tier_title"] == TIER_TITLES["indigo"]


# ═══════════════════════════════════════════════════════════════════════════
# بند ۱ — تزریقِ قانونِ تخلف‌ناپذیرِ کتابِ درسیِ ۱۴۰۵
# ═══════════════════════════════════════════════════════════════════════════
def test_curriculum_law_is_first_in_booklet_prompt():
    """قانونِ ۱۴۰۵ باید در ابتدایِ پرامپتِ دفترچه (هر ۵ مرحله) باشد."""
    prompt = build_booklet_prompt(
        _Concept(),
        ["رابطهٔ ولتاژ، جریان و مقاومت"],
        ["مقاومت با ولتاژ عوض می‌شود"],
    )
    assert prompt.startswith(CURRICULUM_LAW_1405)
    assert "چاپ ۱۴۰۵" in prompt


def test_curriculum_law_is_inside_system_syllabus_warning():
    """پرامپتِ سیستمیِ آزمون و طراحیِ آزمون هم همان قانون را حمل می‌کنند."""
    assert CURRICULUM_LAW_1405 in SYSTEM_SYLLABUS_WARNING
    assert SYSTEM_SYLLABUS_WARNING.startswith(CURRICULUM_LAW_1405)

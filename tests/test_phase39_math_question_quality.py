"""فاز ۳۹ — کیفیتِ نگارشِ سؤالِ ریاضی: نمادها، تک‌پرسشی و کلماتِ ممنوعه.

باگ‌های قفل‌شده:
  ۱. جفت‌حرف‌های لاتک دو بار پشتِ هم می‌آمدند (``ABAB``، ``$AB$$AB$``).
  ۲. صورتِ مرحلهٔ ۱ گاهی دو پرسشِ چسبیده داشت (بیش از یک «؟»).
  ۳. مرحلهٔ ۵ اجزای اولیهٔ هندسی (وتر/کمان/زاویه/…) را ممنوع می‌کرد و
     توصیفِ هندسی ناممکن می‌شد؛ ممنوعیت باید فقط فرمولی باشد.
"""
from __future__ import annotations

import asyncio
import json

import pytest

import ai.stage_chain as sc
from ai.booklet_cache import clear_cache
from ai.stage_chain import (
    MATH_FORBIDDEN_WORDS,
    TOTAL_QUESTIONS,
    _dedupe_math_symbols,
    _single_question,
    fallback_stages,
    normalize_stage_items,
)


class MathConcept:
    id = 7
    name = "قضیهٔ تالس"
    subject = "geometry"
    grade = "یازدهم"
    topic = "geom11-c2"
    chapter = "دایره"
    core_propositions = ["زاویهٔ محاطیِ مقابلِ قطر قائمه است"]
    common_misconceptions = ["همهٔ وترها از مرکز می‌گذرند"]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("ضلع ABAB و CDCD برابرند.", "ضلع AB و CD برابرند."),
        ("در مثلث $AB$$AB$ رسم شده.", "در مثلث $AB$ رسم شده."),
        ("$CDCD$ یک وتر است.", "$CD$ یک وتر است."),
        ("زاویهٔ $A$ و $B$ برابرند.", "زاویهٔ $A$ و $B$ برابرند."),
        ("$x^2 + 1$", "$x^2 + 1$"),
    ],
)
def test_dedupe_math_symbols(raw: str, expected: str):
    assert _dedupe_math_symbols(raw) == expected


def test_single_question_keeps_first_challenge_only():
    text = "چرا شرطِ مماس بودن لازم است؟ اگر حذف شود چه اتفاقی می‌افتد؟"
    assert _single_question(text) == "چرا شرطِ مماس بودن لازم است؟"
    assert _single_question("یک پرسش تنها؟") == "یک پرسش تنها؟"


def test_normalize_applies_symbol_cleanup_and_single_question():
    raw = [
        {
            "order": 1,
            "exam_type": "philosophy",
            "text": "چرا شرط لازم است؟ و چرا ABAB تکرار شده؟",
        },
        {"order": 2, "exam_type": "philosophy", "text": "تفاوت کمان و وتر چیست؟"},
    ]
    items = normalize_stage_items(raw)
    assert items[0]["text"] == "چرا شرط لازم است؟"

    raw_mcq = [
        {
            "order": 3,
            "exam_type": "mask_mcq",
            "text": "در شکل، $AB$$AB$ چیست؟",
            "options": ["$AB$", "$CD$", "$AC$", "$BD$"],
            "correct_option_index": 0,
        }
    ]
    mcq = normalize_stage_items(raw_mcq)[0]
    assert "$AB$$AB$" not in mcq["text"]


def test_quality_fixes_replace_heavy_philosophical_wording():
    from ai.stage_chain import apply_quality_fixes

    item = {
        "order": 1,
        "exam_type": "philosophy",
        "stage_title": "کالبدشکافی قیود و فرضیات",
        "text": "چرا این شرط لازم است؟",
        "expected_logic": "تباین دو حالت",
    }
    fixed = apply_quality_fixes(item)
    assert "کالبدشکافی" not in fixed["stage_title"]
    assert fixed["stage_title"] == "بررسی قیود و فرضیات"
    assert "تباین" not in fixed["expected_logic"]
    assert "تفاوت" in fixed["expected_logic"]


def test_math_fallback_forbidden_words_are_formula_only():
    items = fallback_stages(MathConcept())
    for item in items:
        if item["exam_type"] == "feynman_synthesis":
            assert item["forbidden_words"] == list(MATH_FORBIDDEN_WORDS)
            for primitive in ("وتر", "کمان", "قطر", "زاویه", "دایره", "راس", "ضلع", "خط", "نقطه"):
                assert primitive not in item["forbidden_words"]


def test_math_prompt_states_the_quality_rules():
    prompt = sc.build_booklet_prompt(MathConcept(), MathConcept.core_propositions, [])
    assert "قاعدهٔ تک‌پرسشی" in prompt
    assert "تناقضِ مفهومی" in prompt
    assert "ABAB" in prompt  # در بخشِ ممنوعیتِ نگارشی
    assert "نام قضیه" in prompt
    assert "اجزای اولیهٔ هندسی" in prompt
    assert "زبانِ ساده و روانِ کتابِ درسی" in prompt
    assert "خط، نقطه" in prompt


class _Resp:
    def __init__(self, text: str):
        self.text = text
        self.model_name = "fake-math"
        self.total_cost_usd = 0.0


def _ten_questions() -> list[dict]:
    types = [
        "philosophy", "philosophy", "mask_mcq", "mask_mcq", "perturbation",
        "perturbation", "debugging", "debugging", "feynman_synthesis", "feynman_synthesis",
    ]
    out = []
    for order, exam_type in enumerate(types, 1):
        q = {
            "order": order,
            "exam_type": exam_type,
            "text": f"سؤال {order} دربارهٔ «قضیهٔ تالس».",
            "expected_logic": "منطق",
        }
        if exam_type == "mask_mcq":
            q["options"] = ["$AB$", "$CD$", "$AC$", "$BD$"]
            q["correct_option_index"] = 0
        if exam_type == "feynman_synthesis":
            q["forbidden_words"] = ["وتر", "کمان", "قطر", "زاویه", "دایره"]
        out.append(q)
    return out


def test_generation_replaces_geometry_primitives_with_formula_words(monkeypatch):
    payload = json.dumps({"questions": _ten_questions()}, ensure_ascii=False)

    class _Router:
        async def generate(self, *a, **k):
            return _Resp(payload)

    monkeypatch.setattr(sc, "get_router", lambda: _Router())
    monkeypatch.setenv("FAHMYAR_BOOKLET_CACHE", "0")
    clear_cache()

    rows, model, _cost = asyncio.run(sc.generate_stage_chain(MathConcept()))
    assert len(rows) == TOTAL_QUESTIONS
    assert model == "fake-math"
    feynman = [r for r in rows if r.question_type == "feynman_synthesis"]
    assert feynman, "مرحلهٔ ۵ باید وجود داشته باشد"
    for row in feynman:
        assert row.rubric["forbidden_words"] == list(MATH_FORBIDDEN_WORDS)
        for primitive in ("وتر", "کمان", "قطر", "زاویه", "دایره"):
            assert primitive not in row.rubric["forbidden_words"]
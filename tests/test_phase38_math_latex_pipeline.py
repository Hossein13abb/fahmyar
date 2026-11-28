"""فاز ۳۸ — خطِ لولهٔ ریاضی: پارسِ JSONِ لاتک‌دار و سقوطِ امنِ تولید.

سه ریسکی که این تست‌ها قفل می‌کنند:
  ۱. مدل، LaTeX را تک‌بک‌اسلشی می‌نویسد و ``json.loads`` ساختار را می‌خورد.
  ۲. مدل اسکیمای قدیمی (``stages`` + ``type: open_ended``) برمی‌گرداند و کلِ
     خروجی دور ریخته می‌شد.
  ۳. خطای مدل باعثِ استثنا و ۵۰۰/۴۲۲ می‌شد؛ حالا زنجیرهٔ قطعیِ ۱۰ سؤالی
     جایگزین می‌شود.
"""
from __future__ import annotations

import asyncio

from ai.booklet_cache import clear_cache
import ai.stage_chain as sc
from ai.stage_chain import (
    TOTAL_QUESTIONS,
    _clean_latex_json,
    _extract_questions,
    _safe_parse_json,
    fallback_item_for_order,
    fallback_stages,
    items_to_questions,
)


class MathConcept:
    id = 42
    name = "قضیهٔ تالس در دایره"
    subject = "geometry"
    grade = "یازدهم"
    topic = "geom11-c2"
    chapter = "دایره"
    core_propositions = ["زاویهٔ محاطیِ مقابلِ قطر، قائمه است"]
    common_misconceptions = ["هر وتر از مرکز می‌گذرد"]


def test_clean_latex_json_doubles_single_backslashes_and_keeps_pairs():
    raw = r'{"questions": [{"text": "زاویه $\angle ABC$ و $\frac{a}{b}$ و مسیر \\frac{جفت}"}]}'
    cleaned = _clean_latex_json(raw)
    assert r"\\angle" in cleaned
    assert r"\\frac{a}{b}" in cleaned
    # بک‌اسلشِ از قبل دوگانه نباید چهارگانه شود
    assert r"\\\\frac" not in cleaned

    obj = _safe_parse_json(raw)
    assert obj["questions"][0]["text"].count("angle") == 1


def test_extract_questions_handles_fenced_json_and_latex():
    raw = r'''```json
    {"questions": [
      {"order": 1, "exam_type": "philosophy", "text": "چرا شرطِ $b \neq 0$ در $\frac{a}{b}$ لازم است؟"},
      {"order": 2, "exam_type": "philosophy", "text": "تفاوت کمان و وتر چیست؟"}
    ]}
    ```'''
    items = _extract_questions(raw)
    assert len(items) == 2
    assert r"\frac" in items[0]["text"] or r"\\frac" in items[0]["text"]


def test_extract_questions_maps_legacy_stages_schema_to_stage_order():
    """اسکیمای قدیمی ریاضی (type: open_ended) باید به ۵ مرحله نگاشت شود، نه دور ریخته."""
    payload = {
        "stages": [
            {"order": i, "stage": (i - 1) // 2 + 1, "type": "open_ended", "question_text": f"سؤال {i}"}
            for i in range(1, TOTAL_QUESTIONS + 1)
        ]
    }
    import json

    items = _extract_questions(json.dumps(payload, ensure_ascii=False))
    assert [i["exam_type"] for i in items] == [
        "philosophy", "philosophy", "mask_mcq", "mask_mcq", "perturbation",
        "perturbation", "debugging", "debugging", "feynman_synthesis", "feynman_synthesis",
    ]


def test_math_fallback_mcq_has_four_options_and_valid_key():
    rows = items_to_questions(MathConcept(), fallback_stages(MathConcept()), "tmpl", 0.0)
    assert len(rows) == TOTAL_QUESTIONS
    mcqs = [r for r in rows if r.question_type == "mask_mcq"]
    assert len(mcqs) == 2
    for row in mcqs:
        assert len(row.rubric["options"]) == 4
        assert 0 <= row.rubric["correct_option_index"] <= 3


def test_math_fallback_item_uses_math_text_for_partial_fill():
    item = fallback_item_for_order(MathConcept(), 3)
    assert item is not None
    assert len(item["options"]) == 4
    assert "تاریخ" not in item["text"]


class _BadResp:
    text = "متأسفم، نمی‌توانم JSON بدهم."
    model_name = "bad-model"
    total_cost_usd = 0.0


def test_generation_never_raises_and_falls_back_to_ten_questions(monkeypatch):
    class _Router:
        async def generate(self, *a, **k):
            return _BadResp()

    monkeypatch.setattr(sc, "get_router", lambda: _Router())
    monkeypatch.setenv("FAHMYAR_BOOKLET_CACHE", "0")
    clear_cache()

    rows, model, cost = asyncio.run(sc.generate_stage_chain(MathConcept()))
    assert len(rows) == TOTAL_QUESTIONS
    assert model == "template-fallback"
    assert cost == 0.0
    # هیچ سؤالِ ناقصی تحویل نمی‌شود
    assert all(r.text.strip() for r in rows)


def test_math_prompt_bans_history_and_child_analogy():
    prompt = sc.build_booklet_prompt(MathConcept(), MathConcept.core_propositions, [])
    # تاریخِ علم فقط در بخشِ «ممنوعیت» آمده و به‌عنوان دستورِ تولید نیست
    assert "«انسانِ قدیم به چه بن‌بستِ علمی می‌خورد»" in prompt
    assert "دقیقاً ۱۰ سؤال" in prompt
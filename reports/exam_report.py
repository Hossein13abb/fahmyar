"""گزارش تفصیلی آزمون جامع تشخیصی (Detailed Diagnostic Report) — کیفی، بدون نمره/رتبه/درصد.

ساختار ورودی (همان چیزی که submit-test ذخیره می‌کند):
  evidence_log: [{question_id, order?, exam_type?, question_text?, response, answered_at, evidence: [record]}]
  current_hypotheses:
      [{type: "exam_meta", dimensions: [{dimension, status, finding}], suggestions: [str]},
       {type: "root_cause", concept_name, status, reasoning, cross_subject}, ...]
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any, Optional

from sqlalchemy.orm import Session

from curriculum_bridge import subject_display_name
from models.concept import Concept, ConceptDependency
from models.question import AssessmentSession, EvidenceStatus, STATUS_FA
from ai.brand_terms import PUBLIC_STAGE_TITLES, scrub_deep
from ai.cross_check import TIER_SUBTITLES, TIER_TITLES, normalize_suggestions
from reports.dimensions import build_stage_dimensions, DIMENSION_STATUS_FA
from reports.fa_map import (
    normalize_dimension,
    normalize_exam_type,
    fa_text,
    dimension_fallback,
    feedback_fallback,
)

def _model_name(meta: dict[str, Any], ai_usage: dict[str, Any]) -> str:
    """نامِ دقیقِ مدلی که این کارنامه را ارزیابی کرده است (بندِ ۳).

    ترتیبِ اولویت:
      ۱) مدلی که واقعاً فراخوانی شده (از usage واقعیِ OpenRouter) —
         صادقانه‌ترین منبع، چون همان مدل پول خورده است.
      ۲) مدلِ پین‌شدهٔ ارزیابی از تنظیمات.
    هرگز رشتهٔ ساختگی برنمی‌گرداند؛ اگر هیچ‌کدام نبود، «نامشخص» — نه نامِ مدلِ دیگر.
    """
    models = [str(m).strip() for m in (ai_usage.get("models") or []) if str(m).strip()]
    if models:
        # مدلِ غالب = پرارتباط‌ترین؛ اگر یکی بود همان.
        return models[0]
    pinned = str(meta.get("assessment_model") or "").strip()
    if pinned:
        return pinned
    try:
        from config import settings

        return str(settings.OPENROUTER_ASSESSMENT_MODEL or "").strip() or "نامشخص"
    except Exception:  # noqa: BLE001
        return "نامشخص"




# نشانگرهای خروجی خامِ مدل (دانش‌آموز فارسی‌زبان هرگز این‌ها را تایپ نمی‌کند)
_MODEL_MARKERS = (
    "<<<",
    '"per_question"', '"dimension_findings"', '"root_cause_hypotheses"', '"improvement_suggestions"',
)


def _looks_like_model_output(text: str) -> bool:
    """آیا این رشته شبیه خروجی خام/JSONِ مدل است؟ (برای اینکه آن را اشتباهی به‌عنوان پاسخ دانش‌آموز نشان ندهیم)"""
    t = (text or "").strip()
    if not t:
        return False
    if any(m in t for m in _MODEL_MARKERS):
        return True
    if t.startswith("{") and t.endswith("}"):
        try:
            obj = json.loads(t)
        except Exception:
            return False
        # کلیدهای اختصاصیِ تحلیل‌گر: اگر یکی از این‌ها در JSON بود، این رشته
        # خروجیِ مدل است، نه چیزی که دانش‌آموز تایپ کرده.
        return isinstance(obj, dict) and any(
            k in obj
            for k in (
                "per_question",
                "dimension_findings",
                "root_cause_hypotheses",
                "improvement_suggestions",
                "cognitive_verdict",
                "qualitative_feedback",
                "missing_gear",
                "mastery_status",
                "evidence_type",
                "expected_logic",
            )
        )
    return False


#: وضعیتِ پنج‌گانهٔ ابعاد → وضعیتِ شاهد (همان واژگانی که نرمال‌سازِ گزارش می‌فهمد)
_EVIDENCE_STATUS_FOR_DIM = {
    "mastered": EvidenceStatus.CONFIRMED.value,
    "developing": EvidenceStatus.LIKELY_UNDERSTOOD.value,
    "needs_work": EvidenceStatus.NEEDS_REVIEW.value,
    "not_assessed": EvidenceStatus.INSUFFICIENT_EVIDENCE.value,
}


def _coerce_options_for_report(raw: Any) -> list[str]:
    """گزینه‌ها برای نمایش در کارنامه — بدونِ کلیدِ صحیح."""
    if not isinstance(raw, list):
        return []
    return [str(o) for o in raw if str(o or "").strip()]


def _coerce_selected(raw: Any) -> Optional[int]:
    """اندیسِ انتخاب‌شده را سالم می‌کند؛ فقط ۰..۳ معتبر است، بقیه None."""
    if raw is None or isinstance(raw, bool):
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if 0 <= value <= 3 else None


_TUTOR_KEYS = ("misconception_root", "intuitive_explanation", "golden_tip")


_RESOLUTION_KEYS = ("why_it_happened", "how_to_connect_bridge", "exam_shield_tip")


def _public_stage_title(order: Any) -> str:
    """«سؤال ۷ از ۱۰» → «بررسی استدلال علمی». هرگز نامِ متدولوژی.

    آزمونِ جامع ۱۰ سؤال دارد (۲ سؤال در هر مرحله)، پس تقسیم بر ۲ لازم است.
    ورودیِ نامعتبر به «سؤال تحلیلی» می‌افتد تا هیچ مصرف‌کننده‌ای ``None`` نگیرد.
    """
    try:
        n = int(order)
    except (TypeError, ValueError):
        return "سؤال تحلیلی"
    if n < 1:
        return "سؤال تحلیلی"
    stage = (n - 1) // 2 + 1
    return PUBLIC_STAGE_TITLES.get(stage, "سؤال تحلیلی")


def _contradiction_tutor_for_report(finding: dict[str, Any]) -> dict[str, Any]:
    """فیلدهای «معلمِ تناقض» را برای یک یافتهٔ کارنامه آماده می‌کند.

    فقط یافتهٔ ``CONTRADICTION`` دکمهٔ معلم می‌گیرد؛ برای بقیهٔ انواع،
    کلیدهای اضافه صادر نمی‌شوند تا فرانت مجبور نباشد حالتِ خالی را هم
    مدیریت کند. اگر مدل آموزش را نداد، متنی از توضیحِ خودِ یافته ساخته
    می‌شود — دکمه هرگز به پنجرهٔ خالی نمی‌رسد.
    """
    ftype = str(finding.get("type") or "").upper().strip()
    if ftype != "CONTRADICTION":
        return {}

    raw = finding.get("tutor_resolution")
    src = raw if isinstance(raw, dict) else {}
    resolution = {k: str(src.get(k) or "").strip() for k in _RESOLUTION_KEYS}
    for key, value in list(resolution.items()):
        if value and _looks_like_model_output(value):
            resolution[key] = ""

    title = str(finding.get("contradiction_title") or finding.get("title") or "").strip()
    description = str(finding.get("description") or "").strip()

    if not resolution["why_it_happened"]:
        resolution["why_it_happened"] = (
            f"بین دو جوابت فاصله افتاد: {description}"
            if description
            else "دو جوابت یک حرف را نمی‌زنند — و این یعنی یکی‌شان از حفظ "
            "آمده و آن یکی از شهودِ خودت."
        )
    if not resolution["how_to_connect_bridge"]:
        resolution["how_to_connect_bridge"] = (
            "هر دو پاسخ را کنارِ هم بگذار و ببین کدام‌شان با قانونِ اصلیِ "
            "مفهوم هم‌خوان است؛ همان یکی حرفِ آخر را می‌زند و آن یکی باید "
            "اصلاح شود."
        )
    if not resolution["exam_shield_tip"]:
        resolution["exam_shield_tip"] = (
            "قبل از زدنِ گزینه، یک بار با خودت بگو: «اگر همین را می‌خواستم "
            "تشریح کنم، همین جواب را می‌دادم؟» همان یک جمله، تناقض را لو می‌دهد."
        )

    return {
        "contradiction_title": title or "این دو حرفت با هم نمی‌خوانند",
        "tutor_resolution": resolution,
    }


def _coerce_tutor_for_report(record: dict[str, Any]) -> dict[str, str]:
    """``tutor_teaching`` را برای کارنامه آماده می‌کند.

    سه ضمانت:
      ۱. همیشه سه کلیدِ غیرخالی دارد (دکمهٔ معلم هرگز پنجرهٔ خالی باز نمی‌کند).
      ۲. متنِ خامِ مدل/JSONِ نشت‌کرده نمایش داده نمی‌شود.
      ۳. برای دادهٔ قدیمی (بدونِ فیلد) از متنِ تشخیصیِ موجود ساخته می‌شود.
    """
    raw = record.get("tutor_teaching")
    src = raw if isinstance(raw, dict) else {}
    out: dict[str, str] = {}
    for key in _TUTOR_KEYS:
        value = str(src.get(key) or "").strip()
        if not value or _looks_like_model_output(value):
            value = ""
        out[key] = value

    verdict = str(record.get("cognitive_verdict") or "").strip()
    feedback = str(record.get("qualitative_feedback") or "").strip()
    missed = str(record.get("expected_logic_missed") or "").strip()
    wrong = str(record.get("wrong_claim") or "").strip()
    status = str(record.get("status") or "").upper()

    # همهٔ متن‌ها با لحنِ دومِ‌شخصِ معلم نوشته می‌شوند (قراردادِ فاز ۱۳).
    if not out["misconception_root"]:
        if status == EvidenceStatus.CONFIRMED.value or status == "CORRECT":
            out["misconception_root"] = (
                "این‌جا لغزشی نداشتی؛ استدلالت کامل بود. بیا یک قدم عمیق‌ترش کنیم."
            )
        elif wrong:
            out["misconception_root"] = (
                f"ببین دوست من! تو روی این فرض ایستادی: «{wrong}» — و همین "
                "فرض، بقیهٔ استدلالت را با خودش برد."
            )
        else:
            out["misconception_root"] = (
                verdict or "استدلالت در میانهٔ راه لنگ زد — بیا کاملش کنیم."
            )

    if not out["intuitive_explanation"]:
        out["intuitive_explanation"] = feedback or (
            f"بیا قدم‌به‌قدم برویم: {missed}"
            if missed
            else "بیا این مفهوم را از پایه با هم بسازیم — بی‌آنکه فرمولی حفظ "
            "کنی. یک مثالِ روزمره‌اش را برایم تصور کن و از همان‌جا شروع کنیم."
        )

    if not out["golden_tip"]:
        out["golden_tip"] = (
            "رمزِ طلایی: قبل از هر محاسبه از خودت بپرس «کدام کمیت واقعاً "
            "این‌جا نقش دارد و کدام یکی فقط تماشاچی است؟»"
        )
    return out


def _diagnostic_fallback(record: dict[str, Any]) -> str:
    """تشخیصِ یک‌خطی برای دادهٔ قدیمی که فیلدِ ``diagnostic_insight`` ندارد."""
    status = str(record.get("status") or "").upper()
    if status in ("CORRECT", EvidenceStatus.CONFIRMED.value):
        return "استدلالت در این بخش با منطقِ موردانتظار هم‌خوان بود."
    if status == "HALF_CORRECT":
        return "هستهٔ استدلالت درست بود، اما حلقهٔ تعیین‌کننده‌اش کامل گفته نشد."
    if status == "WRONG":
        return "استدلالت به نتیجه‌ای می‌رسد که با رفتارِ واقعیِ سیستم نمی‌خواند."
    return "برای این سؤال شاهدی ثبت نشد؛ داوری ممکن نبود."


def _selected_text_for_report(entry: dict[str, Any]) -> Optional[str]:
    """متنِ گزینهٔ انتخاب‌شده — ذخیره‌شده در evidence_log، با بازسازی از options.

    اگر متنِ ذخیره‌شده نبود (دادهٔ قدیمی)، از همان اندیس و لیستِ گزینه‌ها
    بازسازی می‌شود تا کارنامه هرگز «گزینهٔ ۲: » با متنِ خالی نشان ندهد.
    """
    stored = str(entry.get("selected_option_text") or "").strip()
    if stored:
        return stored
    index = _coerce_selected(entry.get("selected_option_index"))
    options = _coerce_options_for_report(entry.get("options"))
    if index is not None and 0 <= index < len(options):
        return options[index]
    return None


def _raw_student_answer(entry: dict[str, Any]) -> str:
    """فقط و فقط متنِ خامی که دانش‌آموز تایپ کرده برمی‌گرداند.

    - هیچ‌گاه خروجی JSONِ مدل، متون فال‌بکِ تحلیل‌گر یا reasoning/feedback را در فیلد response کپی نمی‌کند.
    - اگر به‌هر دلیلی (مثلاً دادهٔ قدیمی) رشته‌ای شبیهِ خروجی مدل در entry["response"] نشسته باشد،
      به‌جای نمایشِ آن، پاسخ خالی برمی‌گرداند تا UI «پاسخی ثبت نشده بود» نشان دهد.
    """
    resp = entry.get("response", "")
    if resp is None:
        return ""
    resp = str(resp).strip()
    if _looks_like_model_output(resp):
        return ""
    return resp


_TYPE_ORDER = {"conceptual": 1, "real_world": 2, "diagram": 3, "misconception_trap": 4, "computational": 5, "definitional": 6}


# ── فاز ۲۲: پلِ آخر — اگر مدل زنجیره/گره نداد، کارنامه خالی نماند ────────
# درسِ فاز ۲۰: کارنامه‌ای که بخشش ناپدید می‌شود، بدتر از بخشِ ناقص است، چون
# دانش‌آموز فکر می‌کند سیستم چیزی برای گفتن نداشته. ولی درسِ این‌جا مکملِ
# آن است: متنِ **ساختگی** هم دروغ است. اسپکِ فاز ۲۲ می‌خواست یک نمونهٔ ثابتِ
# فیزیک (کارِ نیروی متغیر) به‌جای دادهٔ خالی نشان داده شود؛ برای دانش‌آموزی که
# از «قانون اهم» امتحان داده، آن متن یعنی «ریشهٔ خطای تو چیزِ دیگری بود».
#
# راهِ درست: fallback از **خودِ شواهدِ همین آزمون** ساخته می‌شود — بدترین
# سؤال (با تشخیص) به‌عنوان خطای فعلی، و misconceptions ثبت‌شدهٔ همین آزمون
# به‌عنوان گره‌ها. اگر هیچ شاهدِ واقعی نبود، آرایهٔ خالی برمی‌گردد و UI بخش
# را رندر نمی‌کند (قراردادِ فاز ۲۱).

def _with_source(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """هر آیتم منبعش را اعلام می‌کند: از مدل آمده یا از شواهدِ خودِ آزمون.

    بدونِ این مهر، «تحلیلِ هوشمند» و «بازسازیِ ساده از داده» در UI یک‌شکل
    دیده می‌شدند — و این تفاوت برای معلم مهم است.
    """
    for item in items:
        if isinstance(item, dict):
            item.setdefault("generated_by", "model")
    return items


def _subject_grade_short(concept: Concept | None) -> str:
    """همان برچسب، بدونِ نامِ فصل — برای گره‌های میانیِ زنجیره.

    وقتی سه گره از یک فصل‌اند، تکرارِ «فصل جریان الکتریکی» در هر سه،
    تفاوتِ موردِ نظر را می‌پوشاند: دانش‌آموز باید «پایه» را ببیند، نه فصل را.
    """
    full = _subject_grade_label(concept)
    return full.split("•")[0].strip() or full


def _subject_grade_label(concept: Concept | None) -> str:
    """«فیزیک یازدهم • فصل جریان الکتریکی» — از متادیتای مفهوم."""
    if concept is None:
        return "مبحثِ فعلی"
    # نگاشتِ مرکزی (curriculum_bridge) — نه یک دیکشنریِ محلی که «geometry»
    # و «calculus» را نمی‌شناخت و اسلاگِ خام را در کارنامه/PDF چاپ می‌کرد.
    subject = subject_display_name(concept.subject)
    grade = str(concept.grade or "").strip()
    grade_fa = {str(i): g for i, g in zip(range(1, 13), [
        "اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم",
        "نهم", "دهم", "یازدهم", "دوازدهم",
    ])}.get(grade)
    tail = str(concept.chapter or "").strip()
    label = " ".join(x for x in (subject, f"پایهٔ {grade_fa}" if grade_fa else "") if x)
    return f"{label} • {tail}" if tail and label else (tail or label or "مبحثِ فعلی")


def _misconception_pool(concept: Concept | None) -> list[dict[str, Any]]:
    """misconceptions ثبت‌شدهٔ همین مفهوم — منبعِ گره‌های جایگزین."""
    raw = getattr(concept, "common_misconceptions", None) or []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (ValueError, TypeError):
            return []
    out = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        title = str(item.get("misconception") or "").strip()
        root = str(item.get("root_cause") or "").strip()
        # عنوانِ کارت باید یک «اسمِ گره» باشد؛ توضیحِ داخلِ پرانتز و
        # دونقطهٔ انتهایی، عنوان را به یک پاراگرافِ نیمه‌کاره تبدیل می‌کند.
        clean = re.sub(r"\s*[(（][^)）]*[)）]\s*", " ", title).strip(" :،؛.")
        clean = re.sub(r"\s{2,}", " ", clean)
        if clean:
            out.append({"misconception": clean, "root_cause": root or title})
    return out


def _dependency_rows(db: Session, concept: Concept | None) -> list[dict[str, Any]]:
    """پیش‌نیازهای واقعیِ همین مفهوم از گرافِ ``concept_dependencies``.

    چرا این منبع و نه فهرستِ misconceptions: زنجیرهٔ ریشه‌یابی باید
    **بین‌پایه‌ای** باشد («کدام گره در پایهٔ پایین‌تر مانع شد»)، و آن رابطه
    فقط در همین گراف ثبت شده است. misconceptions هر مفهوم، خطاهای *همین*
    مبحث را می‌گوید، نه ریشهٔ آن را.
    """
    if concept is None or db is None:
        return []
    rows = (
        db.query(ConceptDependency)
        .filter(ConceptDependency.target_concept_id == concept.id)
        .all()
    )
    out = []
    for dep in rows:
        prerequisite = (
            db.query(Concept).filter(Concept.id == dep.source_concept_id).first()
        )
        if prerequisite is None:
            continue
        out.append(
            {
                "concept": prerequisite,
                "dependency_type": str(dep.dependency_type or "").strip(),
                "cross_subject": bool(dep.cross_subject),
            }
        )
    # ترتیب: پیش‌نیازِ درسی، بعد ابزارِ بین‌درسی، بعد مرتبط. «لازم است برای
    # فهمیدن» مهم‌تر از «کمک می‌کند» است و باید نزدیکِ ریشه بنشیند.
    rank = {"prerequisite": 0, "tool": 1, "related": 2}
    out.sort(key=lambda d: (rank.get(d["dependency_type"], 3), d["concept"].grade or 99))
    return out


def _is_cross_grade(prerequisite: Concept, concept: Concept) -> bool:
    """آیا این گره واقعاً در مقطعِ پایین‌تری ساخته می‌شود؟"""
    try:
        return int(prerequisite.grade or 0) < int(concept.grade or 0)
    except (TypeError, ValueError):
        return False


def _fallback_chains(
    db: Session,
    concept: Concept | None,
    per_question: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """زنجیرهٔ جایگزین: پیش‌نیازهای واقعیِ همین مفهوم + وضعیتِ همین آزمون.

    قاعدهٔ صداقت: اگر گرهی در مقطعِ پایین‌تر نداشته باشیم، زنجیره ساخته
    **نمی‌شود**. زنجیرهٔ تک‌مقطعی همان «خطای فعلی» است با ظاهرِ تحلیلِ ریشه‌ای
    — و این از نبودنش بدتر است، چون به دانش‌آموز می‌گوید ریشه‌اش پیدا شده
    درحالی‌که فقط سؤالِ اشتباهش تکرار شده است.
    """
    if concept is None or db is None:
        return []
    bad = [
        q for q in per_question
        if str(q.get("status") or "").upper() in ("WRONG", "HALF_CORRECT")
    ]
    bad.sort(
        key=lambda q: (str(q.get("status") or "").upper() != "WRONG", q.get("order") or 999)
    )
    if not bad:
        return []

    deps = _dependency_rows(db, concept)
    cross_grade = [d for d in deps if _is_cross_grade(d["concept"], concept)]
    if not cross_grade:
        return []

    worst = bad[0]
    claim = str(worst.get("wrong_claim") or "").strip().strip("«»\"' ")
    question = str(worst.get("question_text") or "").strip()
    if claim:
        error_title = f"در این باور: «{claim[:110]}»"
    elif question:
        snippet = question.split(":")[-1].strip() if ":" in question else question
        error_title = f"لغزش روی این پرسش: «{snippet[:90]}»"
    else:
        return []

    # نزدیک‌ترین پیش‌نیازِ بین‌پایه‌ای = ریشه؛ بقیه پلِ میانی تا مبحثِ فعلی.
    picked = cross_grade[:3]
    nodes = [
        {
            "concept_name": dep["concept"].name,
            # ریشه برچسبِ کامل می‌گیرد (کجا را باز کنم؟)؛ بقیه فقط پایه.
            "grade_and_subject": (
                _subject_grade_label(dep["concept"])
                if i == 0
                else _subject_grade_short(dep["concept"])
            ),
            "role": "root_origin" if i == 0 else "bridge",
        }
        for i, dep in enumerate(picked)
    ]
    nodes.append(
        {
            "concept_name": concept.name,
            "grade_and_subject": _subject_grade_short(concept),
            "role": "bridge",
        }
    )

    insight = str(worst.get("diagnostic_insight") or "").strip()
    missed = str(worst.get("expected_logic_missed") or "").strip()
    lead = f"«{picked[0]['concept'].name}» در {_subject_grade_label(picked[0]['concept'])} ساخته می‌شود"
    summary = f"{lead}، و خطای امروز روی همین پایه ایستاده است. "
    if insight:
        summary += insight
    if missed:
        summary += f" نقطهٔ جاافتاده: {missed}"
    return [{
        "current_error_title": error_title,
        "diagnosis_summary": summary.strip(),
        "chain_nodes": nodes,
        "generated_by": "fallback",
    }]


# ── bankِ «نگاه درست» برای fallback ────────────────────────────────────────
# چرا bankِ دستی این‌جا مجاز است، ولی متنِ نمونهٔ ثابت در فاز ۲۲ ممنوع بود؟
#   • آن متن، دربارهٔ مبحثی بود که دانش‌آموز امتحان نداده → **دروغ**.
#   • این bank با کلیدِ همان misconception انتخاب می‌شود و فقط **جملهٔ حقیقتِ
#     علمی** است: خبری، بدونِ دستور، بدونِ اشاره به آزمون. اگر کلیدی نبود،
#     اصلاً چیزی گفته نمی‌شود (خطِ آخرِ تابع) — از قالبِ خالی بهتر است.
_INSIGHT_BANK: dict[str, str] = {
    "مقاومت را تابعی از ولتاژ": (
        "مقاومت، ویژگیِ خودِ رساناست — جنس، طول، سطحِ مقطع و دما آن را تعیین "
        "می‌کند، نه ولتاژ. رابطهٔ I=V/R یک‌طرفه نیست؛ ولتاژ همان چیزی است که "
        "روی این ویژگی می‌افتد."
    ),
    "رابطه را برعکس می‌فهمد": (
        "در رابطهٔ عکس، افزایشِ یکی کاهشِ دیگری است: مقاومتِ بیشتر یعنی جریانِ "
        "کمتر، به شرطی که ولتاژ ثابت بماند."
    ),
    "اکسایش": (
        "اکسایش یعنی از دست دادنِ الکترون و بالا رفتنِ عددِ اکسایش — چه اکسیژن "
        "در کار باشد، چه نباشد."
    ),
    "کار": (
        "کارِ یک نیرو برابر است با حاصل‌ضربِ مؤلفهٔ نیرو در راستای جابه‌جایی و "
        "خودِ جابه‌جایی؛ نیروی عمود بر مسیر هیچ کاری انجام نمی‌دهد."
    ),
    "توان": (
        "توان از ولتاژ و جریان هر دو ساخته می‌شود (P=VI)؛ تغییرِ یکی بدونِ "
        "در نظر گرفتنِ دیگری، تصویرِ ناقصی می‌دهد."
    ),
}


def _as_belief(misconception: str, root_cause: str) -> str:
    """برداشتِ ذهنی را به لحنِ دوم‌شخصِ صمیمانه درمی‌آورد.

    سکشنِ تازه دو ستون دارد: «گره ذهنی» و «نگاه درست». ستونِ اول باید
    **باورِ دانش‌آموز** باشد («فکر می‌کردی…»)، نه گزارشِ عملکردش. تفاوت
    کوچک است ولی همان چیزی است که کارت را از برگهٔ نمره جدا می‌کند.
    """
    text = str(misconception or "").strip().rstrip("،؛:.")
    cause = str(root_cause or "").strip()
    if not text:
        return cause
    # اگر از قبل دوم‌شخص است، دست نزن
    if any(w in text for w in ("می‌کردی", "می‌دانی", "می‌دیدی", "فرض می‌کردی")):
        return text if text.endswith(".") else f"{text}."
    # «می‌داند» سوم‌شخص است؛ بعد از «فکر می‌کردی» باید دوم‌شخص شود
    text = text.replace("می‌داند", "می‌دانستی").replace("می‌فهمد", "می‌فهمیدی")
    text = text.replace("می‌پندارد", "می‌پنداشتی").replace("می‌کند", "می‌کردی")
    # بدونِ دنبالهٔ تکرارشونده: این جمله روی هر کارت می‌آمد و بعد از کارتِ
    # دوم، تبدیل به امضای چاپیِ بی‌اثر می‌شد.
    return f"فکر می‌کردی {text}."


def _insight_for(misconception: str, fallback_text: str = "") -> str:
    """جملهٔ حقیقتِ علمی برای یک misconception — یا رشتهٔ خالی."""
    for key, insight in _INSIGHT_BANK.items():
        if key in misconception:
            return insight
    # هیچ حقیقتِ تأییدشده‌ای برای این کلید نداریم: به‌جای جملهٔ ساختگی،
    # ریشهٔ مفهومیِ ثبت‌شده در خودِ دیتابیس را برمی‌گردانیم (اگر باشد).
    return ""


def _fallback_gaps(
    concept: Concept | None, per_question: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """گره‌های جایگزین از همان استخر، با شدت بر اساسِ وضعیتِ سؤال‌ها."""
    pool = _misconception_pool(concept)
    if not pool:
        return []
    wrong = sum(
        1 for q in per_question if str(q.get("status") or "").upper() == "WRONG"
    )
    half = sum(
        1 for q in per_question if str(q.get("status") or "").upper() == "HALF_CORRECT"
    )
    label = _subject_grade_label(concept)
    out = []
    for i, item in enumerate(pool[:4]):
        # فقط مهم‌ترین گره «نیازمند یادگیری عمیق» است؛ بقیه «نیازمند تثبیت».
        # اگر همه critical شوند، نشانِ هشدار ارزشش را از دست می‌دهد و دانش‌آموز
        # هیچ اولویتی نمی‌بیند.
        severity = "critical" if (i == 0 and wrong > 0) else "shaky"
        out.append({
            "id": f"gap-{i + 1}",
            "gap_title": item["misconception"],
            "source_topic": label,
            "severity": severity,
            # «چه فکر می‌کردی»، نه «چه کارِ غلطی کردی». اگر متنِ misconception
            # خودش دوم‌شخص باشد همان می‌ماند؛ وگرنه با یک قالبِ صمیمانه
            # بازنویسی می‌شود تا کارت لحنِ گزارشِ خطا نگیرد.
            "why_you_slipped": _as_belief(item["misconception"], item["root_cause"]),
            # حقیقتِ علمی، نه تکلیف. و اگر چیزی برای گفتن نبود، کارت با
            # جعبهٔ خالی رندر نمی‌شود (UI آن را پنهان می‌کند).
            "quick_fix_tip": _insight_for(
                item["misconception"], item.get("root_cause", "")
            ),
            "generated_by": "fallback",
        })
    if wrong == 0 and half == 0:
        # آزمون یکدست بوده: گره‌ها «تثبیت» می‌شوند، نه «ترمیمِ فوری».
        for g in out:
            g["severity"] = "shaky"
    return out


def _report_identity(
    db: Session, session: AssessmentSession, concept: Concept | None
) -> dict[str, Any]:
    """هویتِ آموزشیِ دانش‌آموز برای سربرگِ رسمیِ کارنامه (فاز ۵۱).

    چاپِ کارنامه پیش از این «بی‌صاحب» بود: نامِ دانش‌آموز، پایه، رشته، مدرسه
    و کدِ رهگیری در پیلود نبودند. اگر فرانت این‌ها را از نشستِ کاربر حدس
    می‌زد، در نمای معلم هویتِ خودِ معلم چاپ می‌شد. منبعِ درست، پروندهٔ
    دانش‌آموزِ صاحبِ همین جلسهٔ آزمون است.
    """
    from models.school import Classroom, School
    from models.user import User

    # در آزمون‌های واحد (db=None) فقط کدِ رهگیری و تاریخ در دسترس است؛
    # نبودِ پایگاه‌داده نباید ساختِ کارنامه را بشکند.
    student = (
        db.query(User).filter(User.id == session.student_id).first()
        if db is not None
        else None
    )
    school = (
        db.query(School).filter(School.id == student.school_id).first()
        if db is not None and student is not None and student.school_id
        else None
    )
    classroom = (
        db.query(Classroom).filter(Classroom.id == student.classroom_id).first()
        if db is not None and student is not None and student.classroom_id
        else None
    )
    grade_fa = {10: "دهم", 11: "یازدهم", 12: "دوازدهم"}
    major_fa = {
        "math": "ریاضی و فیزیک",
        "experimental": "علوم تجربی",
        "empirical": "علوم تجربی",
        "general": "علوم عمومی",
    }
    grade_num = student.grade if student is not None and student.grade else None
    if grade_num is None and classroom is not None:
        grade_num = classroom.grade
    major_key = (
        classroom.major
        if classroom is not None and classroom.major
        else (student.major if student is not None else None)
    )
    evaluated_on = getattr(session, "started_at", None) or datetime.utcnow()
    return {
        "student_name": ((student.full_name or student.username) if student else ""),
        "student_grade": grade_fa.get(int(grade_num), "") if grade_num else "",
        "student_major": major_fa.get(str(major_key or ""), ""),
        "school_name": (school.name if school else "") or "",
        "classroom_name": (classroom.name if classroom else "") or "",
        "concept_subject": subject_display_name(concept.subject) if concept and concept.subject else "",
        "subject_and_topic": _subject_grade_label(concept) if concept else "",
        "tracking_code": f"FHM-1405-{int(session.id or 0):06d}",
        "evaluated_on": evaluated_on.date().isoformat(),
    }


def build_exam_report(db: Session, session: AssessmentSession) -> dict[str, Any]:
    concept = db.query(Concept).filter(Concept.id == session.concept_id).first() if session.concept_id else None
    concept_name = concept.name if concept else "نامشخص"

    per_question: list[dict[str, Any]] = []
    for entry in (session.evidence_log or []):
        record = (entry.get("evidence") or [{}])[0] if isinstance(entry.get("evidence"), list) else {}
        per_question.append({
            "question_id": entry.get("question_id"),
            "order": entry.get("order"),
            "exam_type": normalize_exam_type(entry.get("exam_type") or record.get("exam_type")),
            "exam_type_raw": entry.get("exam_type") or record.get("exam_type"),
            "question_text": entry.get("question_text") or record.get("question_text") or "",
            "status": record.get("status", EvidenceStatus.UNCLEAR.value),
            "evidence_type": record.get("evidence_type"),
            "error_type": record.get("error_type", "none"),
            # پاسخِ دانش‌آموز — فقط متنِ واقعیِ خودش (هرگز حکم/بازخوردِ مدل).
            "response": _raw_student_answer(entry),
            # انتخابِ گزینه در MCQ: صفرمبنا ذخیره، یک‌مبنا نمایش.
            "selected_option_index": _coerce_selected(entry.get("selected_option_index")),
            # متنِ گزینهٔ انتخاب‌شده، صریح و مستقل از گزینه‌ها (بندِ ۱-الف)
            "selected_option_text": _selected_text_for_report(entry),
            # متنِ گزینه‌ها لازم است تا کارنامه بتواند «گزینهٔ ۲: ۳ آمپر» را
            # نشان دهد. خودِ correct_option_index هرگز به فرانت نمی‌رود.
            "options": _coerce_options_for_report(entry.get("options")),
            # شکلِ وکتوری — سشن‌های قدیمی این کلید را ندارند (None، بدونِ خطا).
            "figure_svg": entry.get("diagram_svg"),
            "reasoning": fa_text(record.get("reasoning", ""), feedback_fallback(record.get("status", ""))),
            "qualitative_feedback": fa_text(
                record.get("qualitative_feedback") or record.get("reasoning") or "",
                feedback_fallback(record.get("status", "")),
            ),
            "confidence": record.get("confidence", 0.0),
            "needs_teacher_review": bool(record.get("needs_teacher_review", False)),
            # فاز ۷ — کارنامهٔ X-Ray
            # فاز ۱۷: عنوانِ مرحله همیشه برچسبِ عمومی است، از شمارهٔ ترتیب
            # ساخته می‌شود — نه از ``stage_title`` ذخیره‌شده که در آزمون‌های
            # قدیمی نامِ متدولوژیِ داخلی دارد. (رقمِ فارسی هم همین‌جا درست
            # می‌شود؛ «مرحله 1» با رقمِ لاتین در تصاویر دیده شده بود.)
            "stage_title": _public_stage_title(entry.get("order")),
            "cognitive_verdict": record.get("cognitive_verdict"),
            # فاز ۲۰: missing_gear حذف شد — کارنامه دیگر بجِ 「گره‌های کلیدی」
            # را رندر نمی‌کند و این فیلد مصرف‌کننده‌ای ندارد.
            # ── معلمِ هوشمند (فاز ۱۲) ──
            # این آبجکت در همان فراخوانیِ اولِ ارزیابی ساخته می‌شود؛ کارنامه
            # فقط آن را منتقل می‌کند و هیچ کالِ اضافه‌ای به مدل نمی‌زند.
            "student_answer_summary": record.get("student_answer_summary") or "",
            "diagnostic_insight": record.get("diagnostic_insight")
            or _diagnostic_fallback(record),
            "tutor_teaching": _coerce_tutor_for_report(record),
        })
    per_question.sort(key=lambda q: (q.get("order") or 999))

    # ── فاز ۱۰: پنج بُعدِ استاندارد، از شواهدِ واقعیِ پنج مرحله ──
    # دیگر از dimension_findings آزادِ مدل ساخته نمی‌شود؛ کلیدها ثابت‌اند
    # (conceptual_knowledge … simple_communication) و هیچ بعدی «نامشخص»
    # نمی‌ماند مگر آن مرحله واقعاً بی‌پاسخ باشد.
    stage_dimensions = build_stage_dimensions(per_question)

    hypotheses = list(session.current_hypotheses or [])
    meta = next((h for h in hypotheses if h.get("type") == "exam_meta"), {})
    dimensions = list(meta.get("dimensions") or [])
    suggestions = list(meta.get("suggestions") or [])
    cross_check_findings = [
        {
            "title": str(f.get("title") or "").strip(),
            "type": str(f.get("type") or "SYNERGY").upper().strip(),
            "description": str(f.get("description") or "").strip(),
            "resolution": f.get("resolution"),
            **_contradiction_tutor_for_report(f),
        }
        for f in (meta.get("cross_check_findings") or [])
        if isinstance(f, dict) and str(f.get("title") or "").strip()
    ]
    mastery_status = meta.get("mastery_status")
    persona_title = meta.get("persona_title")
    executive_summary = meta.get("executive_summary")
    needs_clarification = bool(meta.get("needs_clarification"))
    # مصرفِ مدل: مجموعِ هزینه/توکنِ همین آزمون (از usage واقعیِ OpenRouter)
    ai_usage = meta.get("ai_usage") if isinstance(meta.get("ai_usage"), dict) else {}
    clarification_data = meta.get("clarification_data") if needs_clarification else None

    # ── امتیاز و سطحِ هم‌راستا با درصد (فاز ۴۹) ──
    # کارنامه‌های قدیمی این فیلدها را در meta ندارند؛ از شواهدِ همان آزمون
    # بازسازی می‌شوند تا بنرِ بالای کارنامه هرگز با درصد ناسازگار نباشد.
    _POINTS = {
        "CORRECT": 1.0,
        "HALF_CORRECT": 0.5,
        "WRONG": 0.0,
        "INSUFFICIENT_EVIDENCE": 0.0,
    }
    total_questions = meta.get("total_questions") or len(per_question)
    earned_points = meta.get("earned_points")
    if earned_points is None:
        earned_points = sum(
            _POINTS.get(str(q.get("status") or "").upper().strip(), 0.0)
            for q in per_question
        )
    score_percent = meta.get("score_percent")
    if score_percent is None:
        score_percent = (
            round((earned_points / total_questions) * 100, 1)
            if total_questions
            else 0.0
        )
    tier = meta.get("tier")
    if not tier:
        if score_percent >= 75:
            tier = "emerald"
        elif score_percent >= 50:
            tier = "indigo"
        elif score_percent >= 30:
            tier = "amber"
        else:
            tier = "rose"
        wrong_count = sum(
            1 for q in per_question
            if str(q.get("status") or "").upper().strip() == "WRONG"
        )
        if wrong_count == 0 and tier == "rose":
            tier = "amber"
    tier_title = meta.get("tier_title") or TIER_TITLES.get(tier, "")
    tier_subtitle = meta.get("tier_subtitle") or TIER_SUBTITLES.get(tier, "")

    if not dimensions:
        # گزارش بدون تحلیلِ آزادِ مدل: پنج بُعدِ استاندارد جای خالی را پر می‌کنند.
        # وضعیت‌ها با کلیدِ *انگلیسیِ* شناخته‌شده داده می‌شوند تا نرمال‌سازِ
        # پایین‌دست آن‌ها را به «نامشخص» برنگرداند (برچسبِ فارسی این‌جا
        # شناخته نمی‌شود و به UNCLEAR می‌افتاد — همان باگِ «همه نامشخص»).
        dimensions = [
            {
                "dimension": d["label"],
                "status": _EVIDENCE_STATUS_FOR_DIM[d["status"]],
                "finding": d["finding"],
            }
            for d in stage_dimensions
        ]
    if not suggestions:
        suggestions = ["معلم باید بر اساس پاسخ‌ها مسیر مرور را شخصاً تعیین کند."]

    norm_dimensions = []
    for d in dimensions:
        if not isinstance(d, dict):
            continue
        st = str(d.get("status") or EvidenceStatus.UNCLEAR.value).upper()
        norm_dimensions.append({
            "dimension": normalize_dimension(d.get("dimension")),
            "status": st if st in STATUS_FA else EvidenceStatus.UNCLEAR.value,
            "finding": fa_text(d.get("finding"), dimension_fallback(st)),
        })
    dimensions = norm_dimensions
    # فاز ۲۰: root_causes حذف شد. گرافِ وابستگی از کارنامه رفت و این فهرست
    # مصرف‌کننده‌ای نداشت؛ نگه‌داشتنش یعنی محاسبه و انتقالِ دادهٔ مرده.
    # دادهٔ خامِ hypotheses در meta می‌ماند (برای معلم و دیباگ).

    dimension_lines = [
        f"«{d['dimension']}» — {STATUS_FA.get(d['status'], d['status'])}: {d['finding']}" for d in dimensions
    ]
    per_question_lines = [
        f"سؤال {q.get('order') or i + 1} ({q.get('exam_type') or '—'}): {STATUS_FA.get(q['status'], q['status'])} — {q['qualitative_feedback']}"
        for i, q in enumerate(per_question)
    ]
    # فاز ۲۰: بخشِ «ریشه‌ها» از PDF حذف شد؛ همان اطلاعات در dimension_lines
    # با زبانِ ساده‌تر آمده است. (نگه‌داشتنِ این متغیر، مرجعِ مرده می‌ساخت.)

    report = {
        "exam": True,
        "session_id": session.id,
        "student_id": session.student_id,
        "concept_id": session.concept_id,
        "concept_name": concept_name,
        # فاز ۵۱ — هویتِ رسمیِ کارنامهٔ چاپی (دانش‌آموز، مدرسه، کدِ رهگیری)
        "identity": _report_identity(db, session, concept),
        "status": session.status,
        "questions_answered": len(session.evidence_log or []),
        "dimensions": dimensions,
        "per_question": per_question,
        "suggestions": suggestions,
        # فاز ۲۱: زنجیرهٔ ریشه‌یابی و گره‌های پیش‌نیاز. اگر کلید در متادیتا
        # نباشد، آرایهٔ خالی می‌ماند و UI بخش را رندر نمی‌کند — باکسِ خالی
        # «یافت نشد» نباید ساخته شود.
        # فاز ۲۲: اگر مدل چیزی نداد، از شواهدِ همین آزمون ساخته می‌شود؛
        # اگر شاهدِ واقعی هم نبود، آرایهٔ خالی می‌ماند و UI بخش را رندر نمی‌کند.
        "root_cause_chains": _with_source(
            list(meta.get("root_cause_chains") or []) or _fallback_chains(db, concept, per_question)
        ),
        "learning_gaps": _with_source(
            list(meta.get("learning_gaps") or []) or _fallback_gaps(concept, per_question)
        ),
        "sections": {
            "موضوع بررسی": concept_name,
            "زمینه": "زنجیرهٔ فهم‌سنجی ۵ مرحله‌ای (کل به جزء و شکار تناقض) — بدون بازخورد لحظه‌ای",
            "شکارِ تناقض (Cross-Check)": [
                f"[{f['type']}] {f['title']}: {f['description']}" for f in cross_check_findings
            ] or ["تناقضِ روشنی میان پاسخ‌ها پیدا نشد."],
            "نمای کلی وضعیت": dimension_lines,
            "تحلیل تک‌تک سوالات": per_question_lines,
            # فاز ۲۰: «تحلیل ریشه‌ای» و «موارد هنوز روشن‌نشده» حذف شدند.
            # ترتیبِ PDF حالا آینهٔ کارنامه است: تحلیل سؤال‌ها، بعد پیشنهادهای
            # عملی به‌عنوان جمع‌بندیِ نهایی.
            "پیشنهادهای بهبود": suggestions,
        },
        # --- فاز ۷: کارنامهٔ X-Ray ---
        "ai_usage": {
            "models": ai_usage.get("models") or [],
            "call_count": ai_usage.get("call_count") or 0,
            "total_tokens": ai_usage.get("total_tokens") or 0,
            "prompt_tokens": ai_usage.get("prompt_tokens") or 0,
            "completion_tokens": ai_usage.get("completion_tokens") or 0,
            "total_cost_usd": ai_usage.get("total_cost_usd") or 0.0,
        },
        # پنج بُعدِ استاندارد — منبعِ «ابعاد فهم — تحلیل کلی» در فرانت
        "stage_dimensions": stage_dimensions,
        # نامِ دقیقِ مدلِ ارزیاب (بندِ ۳) — برای بجِ بالای کارنامه
        "model_name": _model_name(meta, ai_usage),
        "mastery_status": mastery_status,
        "tier": tier,
        "tier_title": tier_title,
        "tier_subtitle": tier_subtitle,
        "score_percent": score_percent,
        "earned_points": round(float(earned_points), 2),
        "total_questions": total_questions,
        "persona_title": persona_title,
        "executive_summary": executive_summary,
        "cross_check_findings": cross_check_findings,
        "needs_clarification": needs_clarification,
        "clarification_data": clarification_data,
        "mastery_note": meta.get("mastery_note"),
        "exam_score_note": "توجه: درصدِ این کارنامه یک شاخصِ تشخیصی برای پیگیریِ رشد است، نه نمرهٔ رسمی؛ درست ۱، نیمه‌درست ۰٫۵ و بقیه ۰ امتیاز دارد.",
        "generated_at": datetime.utcnow().isoformat(),
        # درصد عمداً «تشخیصی» است، نه نمرهٔ رسمی یا رتبه؛ هیچ مقایسه‌ای با دیگران وجود ندارد.
    }
    # ── دروازهٔ زبانِ عمومی (فاز ۱۷) ──
    # این تابع از ``cognitive_report`` ذخیره‌شده در DB می‌خواند، پس گزارش‌های
    # قدیمی هنوز نامِ متدولوژیِ داخلی را داخل خلاصه دارند. سانسور در
    # ``build_exam_report`` تنها مسیرِ تولید نیست؛ پس همین‌جا هم لازم است.
    # scrub_deep فقط رشته‌ها را عوض می‌کند و ساختار دست‌نخورده می‌ماند.
    return scrub_deep(report)

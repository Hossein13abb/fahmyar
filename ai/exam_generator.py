"""ماژول اختصاصی تولید آزمون کنکوری و شبیه‌سازی بانک سؤالات — منطبق با سرفصل‌های رسمی ایران.

این ماژول:
۱. پرامپت سیستم را با قید اکیدِ سرفصل‌های نظام جدید ایران و بخش BANNED TOPICS (بدون مباحث حذف‌شده مانند انتگرال در حسابان و معادلهٔ بیضی در هندسه دوازدهم) می‌سازد.
۲. نسبتِ «سؤالات بانک آزمون استاندارد» (`100 - ai_ratio`) به «سؤالات تشخیصی هوش مصنوعی» (`ai_ratio`) را اعمال می‌کند.
۳. قاعدهٔ اکیدِ Double-Escape برای بک‌اسلش‌های LaTeX درون رشته‌های JSON، منطق هوشمند/اختیاری برای `diagram_svg` و کالیبراسیون دقیق سطح سختی (`DIFFICULTY CALIBRATION`) را در پرامپت سیستم قرار می‌دهد.
۴. با حلقهٔ تلاش مجدد دوبخشی (`for attempt in range(2):`) و `safe_parse_json`؛ هر دو تلاش دقیقاً روی مدلِ پین‌شدهٔ تسک (`google/gemini-3.8-flash` از طریق نگاشتِ `_TASK_PINNED_MODEL` در `model_abstraction`) ارسال می‌شوند — بدونِ هیچ پسوندی — و در صورت پاسخِ ناقص (کمتر از تعداد درخواستی) کل تلاش تکرار می‌شود.
۵. پیش از ارسال پاسخ JSON به فرانت‌اند، تمام ارقام انگلیسی (`0123456789`) را با `to_persian_numbers` به ارقام فارسی (`۰۱۲۳۴۵۶۷۸۹`) تبدیل می‌کند.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any, Callable, Optional

from ai.json_sanitize import extract_json_array, restore_latex_commands, safe_parse_json
from ai.prompt_safe import fill
from ai.model_abstraction import get_router, pinned_model_for_task

logger = logging.getLogger(__name__)

# فهرست مدل‌های رایگان جایگزین برای حلقهٔ تلاش مجددِ `question_generator`
# (تسکِ `generate_question`). پیش‌نمایشِ آزمون (`generate_konkur_preview`)
# دیگر از این فهرست استفاده نمی‌کند و دقیقاً روی پینِ gemini می‌ماند.
# مدل‌های قبلی (gemma-4-*:free) با 429 (Google AI Studio) و nemotron-3.5-lightning با
# finish_reason=length (content خالی) شکست می‌خوردند و زنجیرهٔ fallback را بی‌اثر می‌کردند.
FALLBACK_FREE_MODELS = [
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
]


def to_persian_numbers(text: Any) -> str:
    return str(text).translate(str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹'))


def persianize_svg_texts(svg: str) -> str:
    """درون تگ‌های <text> در SVG، همهٔ ارقام را فارسی می‌کند و خصیصه‌های مختصاتی SVG را سالم نگه می‌دارد."""
    if not svg:
        return svg
    return re.sub(
        r"(<text\b[^>]*>)([^<]*)(</text>)",
        lambda m: m.group(1) + to_persian_numbers(m.group(2)) + m.group(3),
        svg,
        flags=re.IGNORECASE,
    )


def persianize_json_values(obj: Any) -> Any:
    """تبدیل بازگشتی تمام رشته‌های موجود در خروجی JSON به ارقام فارسی و حفظ بک‌اسلش‌های LaTeX پیش از ارسال به فرانت‌اند."""
    obj = restore_latex_commands(obj)
    if isinstance(obj, str):
        if "<svg" in obj.lower():
            return persianize_svg_texts(obj)
        return to_persian_numbers(obj)
    if isinstance(obj, list):
        return [persianize_json_values(item) for item in obj]
    if isinstance(obj, dict):
        return {
            k: (persianize_svg_texts(v) if k == "diagram_svg" and isinstance(v, str) else persianize_json_values(v))
            for k, v in obj.items()
        }
    return obj


DIFFICULTY_MAP_FA = {
    "easy": "آسان",
    "medium": "متوسط",
    "hard": "سخت",
    "challenging": "کنکوری",
    "konkuri": "کنکوری",
    "آسان": "آسان",
    "متوسط": "متوسط",
    "سخت": "سخت",
    "کنکوری": "کنکوری",
}


#: قانونِ تخلف‌ناپذیرِ محدودهٔ کتاب‌های درسیِ رسمی (چاپ ۱۴۰۵).
#:
#: یک منبعِ واحدِ حقیقت است که در **هر** فراخوانیِ مدل تزریق می‌شود:
#:   * ``ai.stage_chain.build_booklet_prompt`` (هر ۵ مرحله و تولیدِ دفترچه)
#:   * ``api.routes_exams.generate_ai_draft`` (طراحیِ آزمون با هوش مصنوعی)
#:   * ``ai.exam_generator`` (پرامپتِ سیستمیِ آزمونِ کنکوری)
#: تغییرِ متن فقط از همین‌جا انجام می‌شود تا هیچ پرامپتی از قلم نیفتد.
CURRICULUM_LAW_1405 = (
    "قانون تخلف‌ناپذیر و خط قرمز مطلق — محدوده کتب درسی مصوب آموزش و پرورش (چاپ ۱۴۰۵):\n"
    "تو در نقش طراح ارشد سازمان پژوهش و برنامه‌ریزی آموزشی و دبیرخانه کشوری سنجش امتحانات نهایی ایران هستی.\n"
    "۱. محتوای سوالات، گزینه‌ها، واژگان و مفاهیم باید منحصراً و بدون کوچک‌ترین استثنا، منطبق بر متن صریح، فعالیت‌ها و تمرین‌های کتاب‌های درسی رسمی دوره دوم متوسطه (چاپ ۱۴۰۵) باشد.\n"
    "۲. هرگونه استفاده از مفاهیم، قضایا، تعاریف و اصطلاحات دانشگاهی، المپیادی، کتب کمک‌آموزشی یا مقاطع بالاتر که در کتاب درسی دانش‌آموز وجود ندارد، خطای فاحش است و آزمون را به کلی باطل می‌کند.\n"
    "۳. قانون طلایی عدم قطعیت: اگر حتی ۱ درصد تردید داری که واژه‌ای یا مفهومی در متن کتاب درسی پایه مربوطه تدریس شده یا نه، اکیداً و مطلقاً حق استفاده از آن را نداری!\n"
    "۴. فرض کن مخاطب تو دانش‌آموزی است که فقط و فقط صفحات رسمی کتاب وزارتی را خوانده و هیچ منبع اضافه‌ای ندیده است. سوال مفهومی یعنی به چالش کشیدن همان مطالب صریح کتاب، نه آوردن مفاهیم خارج از کتاب!"
)


SYSTEM_SYLLABUS_WARNING = (
    CURRICULUM_LAW_1405 + "\n\n"
    "CRITICAL SYLLABUS RULE (Nezam Jadid — آخرین ویرایش کتاب‌های درسی ۱۴۰۵):\n"
    "You MUST generate questions exclusively compliant with the updated Iranian 6-3-3 high school textbooks (latest 1405 editions).\n\n"
    "BANNED NEZAM-GHADIM TOPICS (STRICTLY FORBIDDEN):\n"
    "- Integrals (انتگرال) in Hesaban 2.\n"
    "- General & Standard Equations of Ellipse/Hyperbola (معادله بیضی و هذلولی) in Geometry 3 - Only focus on the definition/focal properties.\n"
    "- Matrix Inverses of 3x3 matrices (معکوس ماتریس 3x3).\n"
    "- Euclidean Algorithm (الگوریتم اقلیدس) and Linear Diophantine Equations (معادلهٔ سیال دیوفانتی) in Discrete Mathematics 12 — removed from the current textbook.\n"
    "- Obsolete physics topics removed post-1397.\n\n"
    "Only include topics explicitly present in current 10th, 11th, and 12th grade Iranian textbooks.\n"
    "Do NOT use these banned concepts under any circumstances."
)

JSON_LATEX_ESCAPING_RULE = (
    r"CRITICAL JSON ESCAPING RULE: You MUST double-escape all LaTeX commands in the JSON. "
    r"Write \\begin{bmatrix}, \\frac, \\sqrt, \\theta, \\vec. Never use a single backslash for LaTeX commands, and NEVER escape the $ delimiter itself (write $ ... $, not \$). "
    r"For example, write \\begin{bmatrix} instead of \begin{bmatrix}, write \\frac{a}{b} instead of \frac{a}{b}, "
    r"and write \\cdot instead of \cdot. Failure to do this breaks JSON syntax."
)

LATEX_MATH_INSTRUCTION = (
    "CRITICAL MATH FORMATTING RULE:\n"
    "Every single mathematical symbol, formula, vector, power, matrix, variable, or inverse function "
    "MUST be enclosed in inline math `$ ... $` or block math `$$ ... $$`.\n"
    "Examples of CORRECT formatting:\n"
    "- Inverse trig / functions: `$\\cos^{-1}\\left(\\frac{4}{9}\\right)$` (NOT `cos^-1(4/9)`)\n"
    "- Matrix inverses & powers: `$T^{-1}$`, `$x^2$` (NOT `T^-1`)\n"
    "- Vectors & subscripts: `$\\vec{n}_1 = (1, 2, 2)$` (NOT `n_1=(1,2,2)`)\n"
    "- Matrices: `$$\\begin{bmatrix} 2 & 1 \\\\ 1 & 3 \\end{bmatrix}$$`\n"
    "Never output raw LaTeX commands outside of `$` or `$$` delimiters!\n"
    "NEVER DESCRIBE A FORMULA IN WORDS (STRICTLY FORBIDDEN):\n"
    "Do NOT write words like 'be rooy', 'radikal', 'ta tavan', 'barabar ba', or their Persian equivalents "
    "(«به روی»، «رادیکال»، «به توان»، «تتا»، «بردار») inside question text, options, or explanations. "
    "The PDF and web renderer draw real fractions, radicals and roots from LaTeX — so write the LaTeX itself "
    "and let the renderer handle visual formatting.\n"
    "Examples: write `$\\frac{41}{5}$` (NOT '41 be rooy 5'), `$\\sqrt{14}$` (NOT 'radikal 14'), "
    "`$x^{2}$` (NOT 'x be tavan 2'), `$\\theta$` (NOT 'teta').\n"
    "PERSIAN DIGITS INSIDE MATH (VISUAL RENDERER REQUIREMENT):\n"
    "Inside these math blocks use standard LaTeX syntax but replace ALL English digits with Persian digits, "
    "e.g. `$\\frac{۵\\sqrt{۱۴}}{۱۴}$` instead of `$\\frac{5\\sqrt{14}}{14}$`, "
    "`$\\begin{bmatrix} ۱ & ۲ \\\\ ۳ & ۴ \\end{bmatrix}$`. "
    "This is CRITICAL for the visual renderer that draws real fractions and radicals in the PDF.\\n"
    "ABSOLUTE HARD RULE — NO EXCEPTIONS:\\n"
    "You MUST wrap EVERY matrix, EVERY formula, EVERY fraction, EVERY radical, EVERY power, "
    "EVERY subscript and EVERY single variable in `$ ... $`. "
    "If you write something like `A = 1,2,1,3` or `det = ad - bc` WITHOUT dollar signs, "
    "the PDF builder receives bare LaTeX, cannot render it as mathematics, and the whole exam "
    "generation FAILS — the system will CRASH and the user gets an error page instead of an exam. "
    "The ONLY correct form is `$A = \\\\begin{bmatrix} 1 & 2 \\\\\\\\ 1 & 3 \\end{bmatrix}$`. "
    "Before you emit ANY JSON, re-read every `text`, `option`, and `explanation` field and verify "
    "that no mathematical token sits outside a `$ ... $` pair."
)

SVG_DIAGRAM_INSTRUCTION = (
    "SVGs are OPTIONAL. Set `diagram_svg` to `null` if the question can be solved without a picture "
    "(e.g., standard algebra, matrices). NEVER attempt to draw precise intersecting coordinates "
    "(like a line tangent to a circle) because your coordinate math will be wrong. "
    "Only draw simple block diagrams, circuits, or abstract isolated shapes. "
    "If you are unsure about the visual alignment, return `null`.\n"
    "When you DO include an SVG diagram in `diagram_svg`, use font-family='Vazirmatn, Arial' for texts, "
    "and all numbers inside <text> tags MUST be Persian digits."
)

DIFFICULTY_CALIBRATION_INSTRUCTION = (
    "STRICT DIFFICULTY CALIBRATION:\n"
    "- آسان (Easy): Any question requiring direct substitution into a known formula "
    "(e.g., dot product for angle between vectors, single-step vector math). "
    "NEVER label a plug-and-chug question as Hard.\n"
    "- متوسط (Medium): Questions requiring 2 steps or basic concept connection.\n"
    "- سخت (Hard): Questions requiring deep multi-step synthesis or hidden traps."
)


def build_ratio_instruction(ai_ratio: int) -> str:
    ai_r = max(0, min(100, int(ai_ratio)))
    return (
        f"You have been requested to generate questions where {100-ai_r}% are STANDARD INSTITUTION BANK format "
        f"(standard Konkur-style, calculation-heavy, typical patterns) and {ai_r}% are AI DIAGNOSTIC format "
        f"(creative, conceptual, trap-based). You must distinctively adopt these styles based on the required ratio."
    )


KONKUR_EXAM_SYSTEM_PROMPT = """{syllabus_warning}
{ratio_instruction}
{latex_instruction}
{json_escaping_rule}
{svg_instruction}
{difficulty_calibration}

شما «مؤلف ارشد سؤالات کنکوری» در سامانهٔ فهم‌یار هستید.

دستورات اکید:
۱. دقیقاً {count} سؤالِ چهارگزینه‌ایِ استاندارد نظام جدید ایران طراحی کن.
   - هشدار بسیار مهم: مباحث حذف‌شده از کتاب‌های درسی نظام جدید ایران (مانند «انتگرال» در حسابان، «معادلهٔ بیضی» و فرم استاندارد آن در هندسه دوازدهم — صرفاً تعریف و ویژگی‌های کانونی بیضی مجاز است — یا هر مبحث خارج از کتاب درسی) مطلقاً نباید در سؤالات یا گزینه‌ها بیاید.
   - تمام اعداد، فرمول‌های عددی و ضرایب در متن سؤال، گزینه‌ها و پاسخ تشریحی باید با ارقام فارسی (۰۱۲۳۴۵۶۷۸۹) نوشته شوند.
   - استثنای مطلقِ JSON: مقادیرِ عددیِ ساختاری یعنی `id` و `correct_answer` باید «فقط» با ارقام انگلیسی (0، 1، 2، 3، 4) نوشته شوند (مثلاً "correct_answer": 2)؛ ارقام فارسی در این دو کلید آرایهٔ JSON را نامعتبر می‌کند. ارقام فارسی فقط درونِ رشته‌ها (متن سؤال، گزینه‌ها، explanation) مجاز است.
۲. سؤالات را دقیقاً بر اساس پیکربندی هر درس (`SUBJECT_CONFIGS`) بین درس‌های انتخاب‌شده ({subjects_labels}) تقسیم کن:
   - برای هر درس، دقیقاً به تعداد `count` مشخص‌شده، با سطح دشواری `difficulty` آن درس (آسان / متوسط / سخت / کنکوری) و صرفاً از ریز‌مباحث انتخاب‌شده (`subTopics`) سؤال طرح کن.
   - اگر برای درسی ریز‌مبحث انتخاب نشده بود، از مباحث رسمی کتاب درسی همان پایه طرح کن.
   - هر سؤال باید فیلد «subject» داشته باشد که دقیقاً نام فارسی همان درس است.
۳. نسبت سبک سؤالات:
   - {bank_ratio}٪ سؤالات به سبک «بانک آزمون استاندارد مؤسسات» (کنکور سراسری / قلم‌چی / گاج — تیپ‌های استاندارد و محاسباتی) با `source_tag` مناسب («کنکور ۱۴۰۲»، «قلم‌چی»، «گاج»).
   - {ai_ratio}٪ سؤالات به سبک «تشخیصی هوش مصنوعی» (مفهومی، خلاقانه و دام‌محور برای کشف بدفهمی) با `source_tag` برابر «تألیفی AI».
۴. هر سؤال دقیقاً ۴ گزینه دارد و فقط یک گزینه درست است.
۵. خروجی را فقط و فقط به صورت یک آرایهٔ JSON خالص برگردان؛ هیچ توضیح، مقدمه یا Markdown اضافه ننویس:
   [{{"id": 1, "text": "متن سؤال با فرمول LaTeX و ارقام فارسی", "options": ["گزینهٔ ۱", "گزینهٔ ۲", "گزینهٔ ۳", "گزینهٔ ۴"], "correct_answer": 2, "subject": "فیزیک", "difficulty": "کنکوری", "source_tag": "تألیفی AI", "diagram_svg": null, "explanation": "یک خط استدلال کوتاه با ارقام فارسی"}}]

<<<FIELD>>>{field_label}<<<END>>>
<<<SUBJECTS>>>{subjects_slugs}<<<END>>>
<<<SUBJECT_LABELS>>>{subjects_labels}<<<END>>>
<<<SUBJECT_CONFIGS>>>{subject_configs_json}<<<END>>>
<<<SUB_TOPICS>>>{sub_topics_json}<<<END>>>
<<<AI_PERCENTAGE>>>{ai_ratio}<<<END>>>
<<<AI_RATIO>>>{ai_ratio}<<<END>>>
<<<GRADE>>>{grade_label}<<<END>>>
<<<TOPIC>>>{topic}<<<END>>>
<<<QUESTION_TYPE>>>{question_type_label}<<<END>>>
<<<DIFFICULTY>>>{difficulty_label}<<<END>>>
<<<COUNT>>>{count}<<<END>>>
<<<CUSTOM>>>{custom_prompt}<<<END>>>
"""


def build_exam_preview_prompt(
    *,
    count: int,
    field_label: str,
    subjects_slugs: str,
    subjects_labels: str,
    subject_configs: list[dict[str, Any]],
    sub_topics: list[str],
    ai_ratio: int,
    grade_label: str,
    topic: str,
    question_type_label: str,
    difficulty_label: str,
    custom_prompt: str,
) -> str:
    ai_r = max(0, min(100, int(ai_ratio)))
    bank_r = 100 - ai_r
    return fill(
        KONKUR_EXAM_SYSTEM_PROMPT,
        syllabus_warning=SYSTEM_SYLLABUS_WARNING,
        ratio_instruction=build_ratio_instruction(ai_r),
        latex_instruction=LATEX_MATH_INSTRUCTION,
        json_escaping_rule=JSON_LATEX_ESCAPING_RULE,
        svg_instruction=SVG_DIAGRAM_INSTRUCTION,
        difficulty_calibration=DIFFICULTY_CALIBRATION_INSTRUCTION,
        count=count,
        field_label=field_label,
        subjects_slugs=subjects_slugs,
        subjects_labels=subjects_labels,
        subject_configs_json=json.dumps(subject_configs, ensure_ascii=False),
        sub_topics_json=json.dumps(sub_topics, ensure_ascii=False),
        ai_ratio=ai_r,
        bank_ratio=bank_r,
        grade_label=grade_label,
        topic=topic or "—",
        question_type_label=question_type_label,
        difficulty_label=difficulty_label,
        custom_prompt=custom_prompt or "—",
    )


async def generate_exam_questions(
    prompt: str,
    validator_fn: Optional[Callable[[Any], list[dict[str, Any]]]] = None,
    temperature: float = 0.8,
    expected_count: int = 0,
) -> tuple[list[dict[str, Any]], Optional[Exception]]:
    """حلقهٔ تلاش مجدد ۲ مرحله‌ای روی مدلِ پین‌شدهٔ تسک با پارس مقاوم JSON (safe_parse_json).

    خروجی: `(questions, last_provider_exc)`
    - هر دو تلاش با `model_override=None` به روتر می‌روند تا پینِ تسک
      (`generate_konkur_preview` → `google/gemini-3.8-flash`، بدونِ هیچ پسوندی)
      عیناً اعمال شود؛ هیچ مدلِ رایگانی جایش را نمی‌گیرد.
    - اگر در هر یک از ۲ تلاش، آرایهٔ معتبر سؤال‌ها استخراج شود، بلافاصله برمی‌گرداند.
    - اگر `expected_count > 0` باشد، پاسخِ ناقص (کمتر از تعداد درخواستی) هم تلاشِ
      مجدد را فعال می‌کند.
    - اگر همهٔ تلاش‌ها ناقص باشند، بهترین نتیجهٔ جزئی بازگردانده می‌شود تا کاربر
      به‌جای خطا، سؤال‌های ساخته‌شده را ببیند.
    - زمان‌بندی هر تلاش: مهلت از تنظیمات OPENROUTER_TIMEOUT_SECONDS (پیش‌فرض ۱۸۰ ثانیه) خوانده می‌شود.
      لاگِ دقیقِ شروع/پایان و مدت پردازش در کنسول چاپ می‌شود تا عیب‌یابی راحت‌تر باشد.
    """
    import time
    router = get_router()
    last_provider_exc: Optional[Exception] = None
    last_parse_exc: Optional[Exception] = None
    received_any_response = False
    best_partial: list[dict[str, Any]] = []

    start_overall = time.monotonic()
    print(f"[ExamGenerator] === شروع تولید پیش‌نمایش آزمون === (تلاش‌های مجاز: ۲، تعداد درخواستی: {expected_count or '—'})")

    task_pin = pinned_model_for_task("generate_konkur_preview") or "default"
    for attempt in range(2):  # کاهش از ۳ به ۲ تلاش برای جلوگیری از تایم‌اوتِ کل
        # هر دو تلاش بدونِ override می‌روند تا روتر پینِ تسک (gemini) را عیناً اعمال کند.
        candidate_model = None
        attempt_start = time.monotonic()
        model_name = task_pin
        print(f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — شروع")
        try:
            try:
                response = await router.generate(
                    prompt,
                    "generate_konkur_preview",
                    temperature=temperature,
                    model_override=candidate_model,
                )
            except TypeError:
                response = await router.generate(
                    prompt,
                    "generate_konkur_preview",
                    temperature=temperature,
                )
            received_any_response = True
            attempt_duration = time.monotonic() - attempt_start
            print(f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — موفق در {attempt_duration:.1f}s")
        except Exception as exc:
            attempt_duration = time.monotonic() - attempt_start
            last_provider_exc = exc
            logger.warning(
                "[ExamGenerator] Attempt %d/2 model call failed (model=%s) after %.1fs: %s",
                attempt + 1,
                model_name,
                attempt_duration,
                exc,
            )
            print(f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — شکست پس از {attempt_duration:.1f}s: {exc}")
            continue

        try:
            raw_questions = extract_json_array(response.text or "")
            raw_questions = restore_latex_commands(raw_questions)
            questions = validator_fn(raw_questions) if validator_fn else raw_questions
            if len(questions) > len(best_partial):
                best_partial = questions
            if questions and (expected_count <= 0 or len(questions) >= expected_count):
                total_duration = time.monotonic() - start_overall
                print(f"[ExamGenerator] === تولید کامل شد در {total_duration:.1f}s — {len(questions)} سؤال ===")
                return restore_latex_commands(questions), None
            if questions:
                logger.warning(
                    "[ExamGenerator] Attempt %d/2 returned %d/%d questions (model=%s); retrying...",
                    attempt + 1,
                    len(questions),
                    expected_count,
                    getattr(response, "model_name", model_name),
                )
                print(
                    f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — "
                    f"پاسخ ناقص ({len(questions)} از {expected_count})، تلاش مجدد..."
                )
                last_parse_exc = RuntimeError(
                    f"مدل فقط {len(questions)} سؤال از {expected_count} سؤالِ درخواستی را تولید کرد"
                )
            else:
                logger.warning(
                    "[ExamGenerator] Attempt %d/2 returned empty validated questions (model=%s); retrying...",
                    attempt + 1,
                    getattr(response, "model_name", model_name),
                )
                print(f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — لیست سؤال خالی، تلاش مجدد...")
                last_parse_exc = RuntimeError(
                    "خروجی مدل هیچ سؤال معتبری نداشت (اعتبارسنجی همهٔ آیتم‌ها را رد کرد)"
                )
        except Exception as parse_exc:
            last_parse_exc = parse_exc
            # لاگ کردن پاسخ خام مدل برای عیب‌یابی
            raw_text = response.text or ""
            logger.error(
                "[ExamGenerator] Attempt %d/2 JSON parse failed (model=%s): %s\nRaw response (first 3000 chars): %s",
                attempt + 1,
                getattr(response, "model_name", model_name),
                parse_exc,
                raw_text[:3000],
            )
            print(f"[ExamGenerator] تلاش {attempt + 1}/2 — مدل: {model_name} — خطای پارس JSON: {parse_exc}")

    total_duration = time.monotonic() - start_overall
    print(f"[ExamGenerator] === تمام تلاش‌ها ناموفق ماندند در {total_duration:.1f}s ===")
    if best_partial:
        print(
            f"[ExamGenerator] بازگشت با بهترین پاسخِ جزئی: {len(best_partial)} سؤال "
            f"(درخواستی: {expected_count})"
        )
        return restore_latex_commands(best_partial), None
    if not received_any_response and last_provider_exc is not None:
        return [], last_provider_exc
    return [], last_parse_exc or last_provider_exc

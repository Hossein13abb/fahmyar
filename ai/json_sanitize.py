"""استخراج و پارسِ مقاومِ JSON از خروجی مدل‌های هوش مصنوعی (با پشتیبانی کامل از بک‌اسلش‌های LaTeX).

در پایتون، کاراکترهایی مانند `\\f` (در `\\frac`)، `\\t` (در `\\theta`) و `\\b` (در `\\begin`)
در صورتی که تک‌بک‌اسلشی باشند توسط `json.loads()` بلعیده می‌شوند.
همچنین گاهی مدل‌ها علامت دلار را به‌صورت `$\\$` یا `\\$` می‌نویسند که رندر KaTeX را مختل می‌کند.
این ماژول تمام این موارد را پیش از `json.loads` به‌صورت قطعی اصلاح می‌کند.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any, Optional

logger = logging.getLogger(__name__)

_FENCE_RE = re.compile(r"```(?:json|JSON|Json)?\s*(.*?)```", re.DOTALL)
_LEADING_FENCE_RE = re.compile(r"^```(?:json|JSON|Json)?\s*")
_TRAILING_FENCE_RE = re.compile(r"\s*```\s*$")
_TRAILING_COMMA_RE = re.compile(r",\s*([}\]])")
_GREEDY_OBJ_RE = re.compile(r"\{.*\}", re.DOTALL)
_GREEDY_ARR_RE = re.compile(r"\[.*\]", re.DOTALL)

# تگ‌های تفکر مدل‌های استدلالی (مثل deepseek-r1، nemotron، qwq)
_THINKING_TAG_RE = re.compile(r"</?think>.*?</think>", re.DOTALL | re.IGNORECASE)
_THINKING_TAG_SINGLE = re.compile(r"</?think>", re.IGNORECASE)

# دستورات LaTeX که اگر بدون بک‌اسلش تولید شده باشند (مثلاً sqrt{7} یا vec{a} یا begin{bmatrix}) باید بک‌اسلش بگیرند
_BARE_LATEX_CMD_RE = re.compile(
    r"(?<![\\a-zA-Z])(sqrt|vec|frac|dfrac|tfrac|theta|alpha|beta|pi|cos|sin|tan|deg|circ)\b"
)
_BARE_ENV_RE = re.compile(
    r"(?<![\\a-zA-Z])(begin|end)\s*\{([a-zA-Z]*matrix|array|aligned|cases)\}"
)

# ---------------------------------------------------------------------------
# نرمال‌سازیِ ارقام فارسی/عربی در «مواضعِ ساختاریِ» JSON
# ---------------------------------------------------------------------------
#: برخی مدل‌ها (مانند gemini) طبقِ دستورِ «ارقام فارسی»، اعدادِ ساختاریِ JSON
#: را هم فارسی می‌کنند («"id": ۳»، «"correct_answer": ۲») — این در نحوِ JSON
#: نامعتبر است و json.loads را می‌شکند. این تابع فقط ارقامِ «بیرونِ رشته‌ها»
#: را لاتین می‌کند تا محتوای متنی (که بعداً با to_persian_numbers فارسی
#: می‌شود) دست‌نخورده بماند.
_FA_STRUCTURAL_DIGIT_TRANS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def normalize_structural_digits(text: str) -> str:
    """ارقام فارسی/عربیِ خارج از رشته‌های JSON را به ارقام لاتین تبدیل می‌کند.

    اسکنِ حالت‌آگاه: درونِ رشته‌های کوتیشن‌دار (با رعایت بک‌اسلشِ گریز) هیچ
    تغییری اعمال نمی‌شود؛ فقط توکن‌های عددیِ ساختاری (مقادیر id و
    correct_answer و …) نرمال می‌شوند.
    """
    if not text:
        return text
    out: list[str] = []
    in_str = False
    esc = False
    for ch in text:
        if in_str:
            out.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
            out.append(ch)
            continue
        out.append(ch.translate(_FA_STRUCTURAL_DIGIT_TRANS))
    return "".join(out)


def _extract_json_span(raw_text: str) -> str:
    text = str(raw_text or "").strip().lstrip("\ufeff")
    # 1. حذف تگ‌های تفکر مدل‌های استدلالی
    text = _THINKING_TAG_RE.sub("", text)
    text = _THINKING_TAG_SINGLE.sub("", text)
    # 2. حذف بلوک‌های مارک‌داون
    fence = _FENCE_RE.search(text)
    if fence:
        text = fence.group(1).strip()
    text = _LEADING_FENCE_RE.sub("", text)
    text = _TRAILING_FENCE_RE.sub("", text)

    first_arr = text.find("[")
    first_obj = text.find("{")
    if first_arr != -1 and (first_obj == -1 or first_arr < first_obj):
        m = re.search(r"\[.*\]", text, re.DOTALL)
        if m:
            return m.group(0)
    elif first_obj != -1:
        m = re.search(r"\{.*\}", text, re.DOTALL)
        if m:
            return m.group(0)
    return text


def _clean_dollar_noise(text: str) -> str:
    """اصلاح علامت‌های دلار تکراری یا اسکیپ‌شده مانند `$\\$`، `\\$` و `$$$` به `$`."""
    s = re.sub(r"\$\\+\$|\$\\\$|\$\$\$", "$", text)
    s = re.sub(r"\\+\$", "$", s)
    return s


# ---------------------------------------------------------------------------
# ترمیمِ ماتریس‌هایی که مدل به لیستِ ویرگول‌دار تخت کرده است
# ---------------------------------------------------------------------------
#: دامنهٔ «سلول»: عدد (لاتین یا فارسی) یا یک حرف/متغیرِ تک‌حرفی
_NUM_CELL = r"[\-−+]?\s*(?:[0-9۰-۹]+(?:\.[0-9۰-۹]+)?|[a-zA-Z])"
_FA_COMMA = "\u060c"
_CELL_SEP_RE = re.compile(rf"\s*[{_FA_COMMA},]\s*")
_FLAT_LIST_RE = re.compile(rf"{_NUM_CELL}(?:{_CELL_SEP_RE.pattern}{_NUM_CELL})+")
#: «A=» یا «X =» یا «B_1=» که بلافاصله پیش از لیست می‌آید
_ASSIGN_LHS_RE = re.compile(r"([A-Za-z][A-Za-z0-9_]{0,4})\s*=\s*$")


def _matrix_dims(n: int) -> list[tuple[int, int]]:
    """همهٔ ابعادِ ممکنِ ``r×c`` برای ``r*c == n``."""
    return [(r, n // r) for r in range(1, n + 1) if n % r == 0]


def repair_flat_matrices(text: str) -> str:
    r"""ماتریسِ تخت‌شده را به ``$\begin{bmatrix}...\end{bmatrix}$`` برمی‌گرداند.

    **چرا لازم است؟** وقتی مدل به‌جای
    ``$A=\begin{bmatrix} 1 & 0 & 1 \\ ... \end{bmatrix}$``
    رشتهٔ ``A=۱،۰،۱،۱،۰،۰،۱،۰،۱`` تولید می‌کند، هیچ نشانی از ماتریس در متن
    باقی نمی‌ماند؛ در نتیجه نه matplotlib چیزی برای رندر دارد و نه ``final_pdf_cleanup``
    کاری جز رها کردنِ همان لیستِ ویرگول‌دار می‌تواند بکند — و دانش‌آموز
    ``A=۱،۰،۱،۱،۰،۰،۱،۰،۱`` می‌بیند.

    **شرطِ امنیت:** فقط لیست‌هایی بازسازی می‌شوند که:

    1. طولشان عددِ مرکب باشد (۳، ۴، ۶، ۸، ۹، ۱۲، ۱۶ …) — نه ۲، ۵، ۷، ۱۰، ۱۱
       که ابعادِ ماتریسیِ معقولی ندارند،
    2. و بلافاصله پیش از آن‌ها یک انتسابِ ``حرف =`` باشد (``A=``، ``X=``، ``B_1=``).

    با این دو شرط، عبارت‌هایی مثل «میانگینِ ۴، ۷ و ۱۰» یا «۲، ۴، ۶، ۸» دست‌نخورده
    می‌مانند.
    """
    if not text or not isinstance(text, str):
        return text
    # اگر متن از قبل ماتریسِ واقعی دارد، دست نزن (ممکن است چند ماتریس باشد؛
    # بازسازی فقط برای لیست‌های تخت است و با بودنِ bmatrix هم بی‌خطر است)
    out = []
    pos = 0
    for m in _FLAT_LIST_RE.finditer(text):
        cells = [c.strip() for c in _CELL_SEP_RE.split(m.group(0)) if c.strip()]
        n = len(cells)
        # طول‌های ۱ و ۲ هرگز ماتریس نیستند (۲ فقط ۱×۲/۲×۱ دارد و شبیه «۴، ۷» است).
        # از ۳ به بالا با انتسابِ «حرف =» ماتریس در نظر گرفته می‌شود؛ بردارِ ستونی
        # (۳×۱ ، ۴×۱ ، ۵×۱) در کتاب‌های درسی رایج است.
        if n < 3 or len(_matrix_dims(n)) < 2:
            continue
        lhs = _ASSIGN_LHS_RE.search(text[: m.start()])
        if not lhs:
            continue
        # ابعاد: مربع‌ترین شکل اگر موجود باشد، وگرنه بردارِ ستونی (n×۱).
        # ماتریسِ سطریِ ۱×n در کتاب‌های درسی معنا ندارد و شبیه «۴، ۷، ۱۰» است.
        dims = _matrix_dims(n)
        cols = n
        for r, c in sorted(dims, key=lambda rc: (abs(rc[0] - rc[1]), rc[1])):
            if r >= 2:
                cols = c
                rows = r
                break
        else:
            cols, rows = n, 1
        if rows < 2:
            continue
        grid = [cells[r * cols : (r + 1) * cols] for r in range(rows)]
        body = r" \\ ".join(" & ".join(row) for row in grid)
        head = text[pos : m.start()]
        # «حرف =»ی که در انتهای متنِ قبلی نشسته، به درون فرمول منتقل می‌شود.
        # (offset نسبت به ابتدای head حساب می‌شود، وگرنه «B=» دوبار چاپ می‌شد)
        rel = lhs.start() - pos
        if 0 <= rel <= len(head):
            head = head[:rel]
        out.append(head)
        out.append("$" + lhs.group(1) + r"=\begin{bmatrix}" + body + r"\end{bmatrix}$")
        pos = m.end()
    if not out:
        return text
    out.append(text[pos:])
    return "".join(out)


def repair_flat_option(text: str) -> str:
    r"""ماتریسِ تخت‌شده را در یک **گزینه** بازسازی می‌کند.

    گزینه‌ها برخلافِ متنِ سؤال، LHS (مثلِ ``A=``) ندارند؛ محتوایشان مستقیماً
    ``۱، ۲، ۳، ۴`` یا ``-۱ / ۲، -۳ / ۲، ۲، ۱`` است. بنابراین شرطِ انتسابِ
    ``repair_flat_matrices`` این‌جا کار نمی‌کند و باید یک مسیرِ جدا داشت.

    برای گزینه‌ها پس‌زمینهٔ ریاضی روشن است (کلِ گزینه یک مقدار است)، پس:
    * اگر از قبل ``$`` یا ``\begin{`` دارد ← دست نزن،
    * اگر «سلولِ سلولِ» کاملاً عددی با جداکنندهٔ ویرگول است ← ماتریس بساز،
    * در غیرِ این صورت ← دست نزن.
    """
    if not text or not isinstance(text, str):
        return text
    s = text.strip()
    if not s or "$" in s or "begin{" in s:
        return text

    # کسرها را به شکلِ rac دربیاور تا داخل ماتریس درست رندر شوند
    cells = [c.strip() for c in _CELL_SEP_RE.split(s) if c.strip()]
    if len(cells) < 4:
        return text
    rows, cols = _guess_option_dims(len(cells))
    if rows < 2 or cols < 2:
        return text

    def _norm_cell(cell: str) -> str:
        cell = cell.strip()
        m = re.fullmatch(r"([\-−+]?)\s*(\S+?)\s*/\s*(\S+)", cell)
        if m:
            sign, num, den = m.groups()
            sign = "-" if sign in ("-", "−") else ""
            return rf"{sign}\frac{{{num}}}{{{den}}}"
        return cell

    norm = [_norm_cell(c) for c in cells]
    grid = [norm[r * cols : (r + 1) * cols] for r in range(rows)]
    body = r" \\ ".join(" & ".join(row) for row in grid)
    return "$" + r"\begin{bmatrix}" + body + r"\end{bmatrix}$"


def _guess_option_dims(n: int) -> tuple[int, int]:
    """برای گزینه‌ها اکثرِ ماتریس‌ها ۲×۲ هستند؛ در غیرِ این صورت مربع‌ترین."""
    if n == 4:
        return (2, 2)
    dims = [(r, n // r) for r in range(1, n + 1) if n % r == 0 and r >= 2]
    if not dims:
        return (1, n)
    dims.sort(key=lambda rc: (abs(rc[0] - rc[1]), rc[1]))
    return dims[0]


def restore_latex_commands(obj: Any) -> Any:
    """پس‌پردازندهٔ امن پس از `json.loads` برای تضمین سلامت دستورات LaTeX و علامت‌های `$`."""
    if isinstance(obj, str):
        if "<svg" in obj.lower():
            return obj
        s = obj
        # احیای کاراکترهای کنترلی احتمالی
        s = s.replace("\x08", "\\b").replace("\x0c", "\\f")
        s = re.sub(r"\t(?=(?:imes|an|anh|heta|au|ext|op|riangle|o|ilde|frac)\b)", r"\\t", s)
        s = re.sub(r"\r(?=(?:ight|ho|angle|ceil|floor)\b)", r"\\r", s)

        # پاک‌سازی نویز دلار ($\$ یا \$)
        s = _clean_dollar_noise(s)

        # احیای بک‌اسلش برای دستورات ریاضی که بک‌اسلش آن‌ها افتاده است
        s = _BARE_ENV_RE.sub(r"\\\1{\2}", s)
        s = _BARE_LATEX_CMD_RE.sub(r"\\\1", s)

        # درون محیط‌های ماتریسی، جداکنندهٔ سطر باید دو بک‌اسلش (\\) در رشتهٔ نهایی باشد
        def _fix_mat_rows(m: re.Match) -> str:
            head, body, tail = m.group(1), m.group(2), m.group(3)
            body = re.sub(r"(?<!\\)\\(?![\\a-zA-Z])", r"\\\\", body)
            return f"{head}{body}{tail}"

        s = re.sub(
            r"(\\begin\{[bpvBV]?matrix\})([\s\S]*?)(\\end\{[bpvBV]?matrix\})",
            _fix_mat_rows,
            s,
        )

        # اطمینان از وجود آکولاد دور توان‌های منفی مانند ^-1 یا ^-۱
        s = re.sub(r"\^\s*(-[0-9۰-۹]+)", r"^{\1}", s)

        # ماتریس‌هایی را که مدل به لیستِ ویرگول‌دار تخت کرده است بازسازی کن
        s = repair_flat_matrices(s)
        return s
    if isinstance(obj, list):
        return [restore_latex_commands(item) for item in obj]
    if isinstance(obj, dict):
        return {k: restore_latex_commands(v) for k, v in obj.items()}
    return obj


def sanitize_json_string(raw_text: str) -> Any:
    """پاک‌سازی بک‌اسلش‌های LaTeX و پارس مستقیم JSON به دیکشنری/لیست پایتون."""
    if not raw_text or not str(raw_text).strip():
        raise ValueError("Empty response from AI model")

    # 1. Extract JSON array or object (with priority to whichever starts first)
    extracted = _extract_json_span(raw_text)
    extracted = _TRAILING_COMMA_RE.sub(r"\1", extracted)

    # 1.5 ارقام فارسی/عربیِ ساختاری (بیرونِ رشته‌ها) را لاتین کن تا json.loads نشکند
    extracted = normalize_structural_digits(extracted)

    # 2. Fix duplicate or broken dollar signs (e.g. $\$ -> $)
    extracted = re.sub(r"\$\\+\$|\$\\\$|\$\$\$", "$", extracted)
    extracted = re.sub(r"\\+\$", "$", extracted)

    # 3. Escape single backslashes so JSON parsing does NOT eat \f, \t, \b, \v, \s, \c
    # Replace \ with \\ EXCEPT if it is already \\ or escaping a double quote \"
    cleaned = re.sub(r'(?<!\\)\\(?!"|\\)', r"\\\\", extracted)

    try:
        return restore_latex_commands(json.loads(cleaned))
    except Exception as e:
        # Fallback: strict double-escape
        try:
            cleaned_fallback = extracted.replace("\\", "\\\\").replace('\\\\"', '\\"')
            return restore_latex_commands(json.loads(cleaned_fallback))
        except Exception:
            # لاگ کردن متن خام برای عیب‌یابی
            logger.error(f"JSON Sanitization Failed. Raw text (first 2000 chars): {raw_text[:2000]}")
            raise ValueError(f"JSON Sanitization Failed: {str(e)}")


def safe_parse_json(raw_text: str) -> Any:
    """نام مستعار سازگار برای پارس امن JSON حاوی دستورات LaTeX."""
    return sanitize_json_string(raw_text)


def _balanced_objects(text: str) -> list[str]:
    """اسکن عمق/گیومه‌آگاه — همهٔ شیءهای سطح‌اولِ {…} با تعادل پرانتز را برمی‌گرداند."""
    spans: list[str] = []
    depth = 0
    start: Optional[int] = None
    in_str = False
    esc = False
    for i, ch in enumerate(text):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}":
            if depth > 0:
                depth -= 1
                if depth == 0 and start is not None:
                    spans.append(text[start : i + 1])
                    start = None
    return spans


def _try_dict(candidate: str) -> Optional[dict[str, Any]]:
    try:
        obj = sanitize_json_string(candidate)
    except Exception:
        return None
    return obj if isinstance(obj, dict) else None


def extract_json_object(text: str) -> Optional[dict[str, Any]]:
    """اولین شیء JSON معتبر را از متن برمی‌گرداند (یا None)."""
    if not text or not text.strip():
        return None

    base = text.strip().lstrip("\ufeff")
    obj = _try_dict(base)
    if isinstance(obj, dict):
        return obj

    m = _GREEDY_OBJ_RE.search(base)
    if m:
        obj = _try_dict(m.group(0))
        if isinstance(obj, dict):
            return obj

    for span in sorted(set(_balanced_objects(base)), key=len, reverse=True)[:6]:
        obj = _try_dict(span)
        if isinstance(obj, dict):
            return obj
    return None


def _top_level_object_starts(text: str) -> tuple[list[int], int]:
    """موقعیت شروع شیءهای سطح‌اول و عمقِ بازِ باقی‌مانده را برمی‌گرداند.

    برای نجاتِ خروجی‌هایی که مدل بدون کروشهٔ آرایه و به‌صورت
    «شیء، شیء، شیء» تولید می‌کند (`{...}, {...}, {...}`) یا آخرین شیء را
    نیمه‌کاره رها می‌کند.
    """
    starts: list[int] = []
    depth = 0
    in_str = False
    esc = False
    for i, ch in enumerate(text):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            if depth == 0:
                starts.append(i)
            depth += 1
        elif ch == "}" and depth > 0:
            depth -= 1
    return starts, depth


def _salvage_object_list(text: str) -> list[Any]:
    """آرایهٔ سؤال‌ها را از چند شیءِ پشت‌سرهم (بدون کروشه) بازیابی می‌کند."""
    objs: list[Any] = []
    for span in _balanced_objects(text):
        obj = _try_dict(span)
        if isinstance(obj, dict):
            objs.append(obj)
    starts, depth = _top_level_object_starts(text)
    if depth > 0 and starts:
        repaired = close_truncated_json(text[starts[-1] :])
        if repaired:
            obj = _try_dict(repaired)
            if isinstance(obj, dict):
                objs.append(obj)
    return objs


def extract_json_array(text: str) -> list[Any]:
    """استخراج آرایهٔ JSON از خروجی مدل (با پشتیبانی از LaTeX، شیءِ حاوی questions و چند شیءِ پشت‌سرهم)."""
    parsed: Any = None
    try:
        parsed = sanitize_json_string(text)
    except Exception:
        parsed = None
    if isinstance(parsed, list):
        return parsed
    if isinstance(parsed, dict) and isinstance(parsed.get("questions"), list):
        return parsed["questions"]

    # بازیابی خروجی‌هایی که مدل کروشهٔ آرایه را جا انداخته است: «{...}, {...}, {...}»
    salvaged = _salvage_object_list(str(text or ""))
    if salvaged:
        return salvaged

    m = _GREEDY_ARR_RE.search(text or "")
    if m:
        try:
            arr = sanitize_json_string(m.group(0))
        except Exception:
            arr = None
        if isinstance(arr, list):
            return arr
    raise ValueError("خروجی مدل آرایهٔ JSON معتبری نیست.")


# ---------------------------------------------------------------------------
# ترمیمِ JSONِ بریده‌شده (فاز ۳۱)
# ---------------------------------------------------------------------------
def _scan_state(text: str) -> tuple[bool, list[str], int]:
    """وضعیتِ اسکن را برمی‌گرداند: (درونِ رشته؟, پشتهٔ بازکننده‌ها, طولِ آخرین توکن).

    چرا دستی و نه ``json.loads``: ورودی این‌جا **خراب** است و json.loads
    فقط «خطا» می‌دهد، نه «کجا و چقدر». برای بستنِ درستِ ساختار باید بدانیم
    دقیقاً وسطِ کدام رشته یا کدام لیست متوقف شده‌ایم.
    """
    stack: list[str] = []
    in_str = False
    esc = False
    last_token_start = 0
    for i, ch in enumerate(text):
        if in_str:
            if esc:
                esc = False
                continue
            if ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
                last_token_start = i + 1
            continue
        if ch == '"':
            in_str = True
        elif ch in "{[":
            stack.append(ch)
            last_token_start = i + 1
        elif ch in "}]":
            if stack:
                stack.pop()
            last_token_start = i + 1
        elif ch == ",":
            last_token_start = i + 1
    return in_str, stack, len(text) - last_token_start


def _drop_dangling_token(text: str) -> str:
    """آخرین توکنِ نیمه‌کاره را حذف می‌کند («"ke», «"key":», «tru»).

    قاعده: بعد از آخرین جداکنندهٔ کامل (``,``/``{``/``[``/``}``/``]``/رشتهٔ
    بسته) هر چه مانده، نیمه‌کاره است. حذفش ساختار را قابلِ بستن می‌کند؛
    نگه‌داشتنش JSON را برای همیشه خراب می‌گذارد.
    """
    in_str, stack, tail_len = _scan_state(text)
    if tail_len <= 0:
        return text
    head = text[: len(text) - tail_len]
    # اگر سرِ بریدگی داخلِ رشته بود، گیومهٔ باز هم باید بسته شود.
    open_quotes = head.count('"') - head.count('\\"')
    if open_quotes % 2 == 1:
        head += '"'
    return head


def close_truncated_json(text: str) -> Optional[str]:
    """یک JSONِ نیمه‌کاره را می‌بندد؛ رشتهٔ قابلِ پارس یا ``None``.

    چرا لازم است: مدلِ ارزیابی گاهی به سقفِ توکن می‌خورد و خروجی وسطِ
    آخرین فیلد قطع می‌شود. پیش از این، همهٔ آن تحلیل (چند هزار توکنِ
    درست) دور ریخته می‌شد و کارنامه به حالتِ اضطراری می‌افتاد — چون یک
    پرانتز بسته نشده بود. ترمیم اجازه می‌دهد بخشِ سالم نجات پیدا کند.

    الگوریتم:
      ۱. آخرین شیءِ کاملِ سطح‌اول را (اگر بود) برگردان.
      ۲. وگرنه توکنِ نیمه‌کاره را ببر و پرانتزهای باز را به ترتیبِ معکوس ببند.
      ۳. اگر رشتهٔ حاصل پارس شد، همان را بده.
    """
    if not text or not text.strip():
        return None
    base = text.strip()

    # ۱) شاید در متن چند شیءِ کامل هست و آخری نیمه‌کاره — بهترین را بردار.
    spans = _balanced_objects(base)
    if spans:
        best = max(spans, key=len)
        candidate = base[base.index(best):]
        if _try_dict(best) is not None:
            return best if base.strip().startswith("{") else best
        base = candidate

    if not base.startswith(("{", "[")):
        start = min((base.find("{") if "{" in base else len(base)),
                    (base.find("[") if "[" in base else len(base)))
        if start >= len(base):
            return None
        base = base[start:]

    # ۲) توکنِ نیمه‌کاره را ببر، بعد ببند.
    trimmed = _drop_dangling_token(base)
    # ویرگولِ آویزان قبل از بستن، JSON را نامعتبر می‌کند.
    trimmed = re.sub(r",\s*$", "", trimmed.rstrip())
    _, stack, _ = _scan_state(trimmed)
    for opener in reversed(stack):
        trimmed += "}" if opener == "{" else "]"

    if _try_dict(trimmed) is not None:
        return trimmed
    # آخرین تلاش: یکی‌یکی از انتهای لیست‌ها کم کن تا ساختار بسته شود.
    working = trimmed
    for _ in range(6):
        cut = working.rfind(",")
        if cut <= 0:
            break
        working = working[:cut]
        _, stack2, _ = _scan_state(working)
        trial = working + "".join("}" if o == "{" else "]" for o in reversed(stack2))
        if _try_dict(trial) is not None:
            return trial
    return None


def extract_json_object_resilient(text: str) -> tuple[Optional[dict[str, Any]], bool]:
    """مثل ``extract_json_object``، ولی اگر JSON بریده شده باشد ترمیمش می‌کند.

    خروجی دوم می‌گوید «آیا ترمیم لازم شد؟» تا لایهٔ بالادست بتواند در لاگ
    ثبت کند و بداند که ممکن است فیلدهای انتهایی ناقص باشند.
    """
    obj = extract_json_object(text)
    if isinstance(obj, dict):
        return obj, False
    repaired = close_truncated_json(text)
    if repaired:
        obj = _try_dict(repaired)
        if isinstance(obj, dict):
            return obj, True
    return None, False

import { useEffect, useState } from 'react'
import 'katex/dist/katex.min.css'
import DetailedQuestions, { ContradictionCard, LiveTutorModal } from '../components/cognitive/DetailedQuestions'
import {
  LearningGapsSection,
  RootCauseAnalysisSection,
} from '../components/cognitive/PrerequisiteSections'
import { UnifiedSectionHeader } from '../components/cognitive/UnifiedSectionHeader'
import DimensionsSection from '../components/report/DimensionsSection'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  Eye,
  ClipboardList,
  Lightbulb,
  NotebookPen,
  Printer,
  ArrowRight,
  FlaskConical,
  CheckCircle2,
  ScanSearch,
  GraduationCap,
  Search,
  Sparkles,
  Target,
  FileText,
  FileDown,
  Loader2,
  Cpu,
} from 'lucide-react'
import client, { friendlyError } from '../api/client'
import Badge from '../components/Badge'
import LoadingSpinner from '../components/LoadingSpinner'
import { toFarsiNumber } from '../utils/faNumbers'
import { MASTERY_TIERS, masteryTierOf } from '../utils/masteryTier'

/**
 * کارتِ بخش — هر بخش یک «کارتِ پنل» با نوارِ گرادیانتیِ بالاست.
 *
 * بدونِ این نوار، همهٔ بخش‌ها یک مستطیلِ تخت با یک آیکونِ کوچک دیده
 * می‌شدند و صفحه بی‌روح می‌شد. نوار مرجعِ بصریِ هر بخش است.
 */
function SectionCard({
  Icon,
  title,
  tone = 'brand',
  subtitle,
  badgeText,
  children,
  className = '',
}) {
  const tones = {
    brand: { accent: 'emerald', rail: 'from-brand-400 via-emerald-400 to-teal-400' },
    amber: { accent: 'amber', rail: 'from-amber-300 via-orange-300 to-calm-400' },
    teal: { accent: 'indigo', rail: 'from-teal-300 via-cyan-400 to-brand-400' },
  }
  const st = tones[tone] ?? tones.brand
  return (
    <section
      className={`group relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white/85 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] backdrop-blur-md transition-all duration-300 hover:shadow-[0_8px_30px_-4px_rgba(0,0,0,0.08)] ${className}`}
    >
      <span className={`block h-1 w-full bg-gradient-to-l ${st.rail}`} aria-hidden="true" />
      <div className="p-5 md:p-6">
        <UnifiedSectionHeader
          icon={Icon}
          accentColor={st.accent}
          title={title}
          badgeText={badgeText}
          subtitle={subtitle}
        />
        {children}
      </div>
    </section>
  )
}

// ── دکمهٔ برجستهٔ «دانلود PDF کارنامه» — GET /api/assess/{session_id}/report-pdf ──
function DownloadPdfButton({ sessionId }) {
  const [downloading, setDownloading] = useState(false)
  const download = async () => {
    if (!sessionId) return
    setDownloading(true)
    try {
      const { data } = await client.get(`/api/assess/${sessionId}/report-pdf`, {
        responseType: 'blob',
        timeout: 120000,
      })
      const url = URL.createObjectURL(data)
      const a = document.createElement('a')
      a.href = url
      a.download = 'fahmyar-qualitative-report.pdf'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      let message = friendlyError(err)
      try {
        const blob = err?.response?.data
        if (blob instanceof Blob) {
          const parsed = JSON.parse(await blob.text())
          if (typeof parsed?.detail === 'string') message = parsed.detail
        }
      } catch {
        /* همان پیام عمومی نمایش داده می‌شود */
      }
      window.alert(message)
    } finally {
      setDownloading(false)
    }
  }
  return (
    <button
      onClick={download}
      disabled={downloading}
      className="flex items-center justify-center gap-2 rounded-2xl bg-white px-5 py-3 text-[13px] font-black text-brand-900 shadow-lift transition hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-80"
    >
      {downloading ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileDown className="h-5 w-5" />}
      {downloading ? 'در حال ساخت PDF…' : 'دانلود PDF کارنامه'}
    </button>
  )
}

const _faDire = /[؀-ۿﭐ-﷿ﹰ-﻿]/g
const _enWord = /[A-Za-z]{4,}/g

const faKey = (text) => String(text ?? '').trim().toLowerCase().replace(/[‌\s\-_/|:،؛٬–—]/g, '')

const faAliasLookup = (text) => {
  const raw = String(text ?? '').trim()
  if (!raw) return null
  if (DIMENSION_FA[raw]) return DIMENSION_FA[raw]
  const key = faKey(raw)
  const entries = Object.entries(DIMENSION_FA).sort((a, b) => faKey(b[0]).length - faKey(a[0]).length)
  for (const [alias, target] of entries) {
    if (faKey(alias) === key) return target
  }
  for (const [alias, target] of entries) {
    const a = faKey(alias)
    if (a.length >= 6 && key.includes(a)) return target
  }
  return null
}

const latinHeavy = (text) => {
  const s = String(text ?? '').replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$|\\[A-Za-z]+/g, ' ')
  const fa = (s.match(_faDire) || []).length
  const en = (s.match(_enWord) || []).join('').length
  return en >= 8 && en > fa
}

const BADGE_STATUSES = [
  'CORRECT',
  'HALF_CORRECT',
  'WRONG',
  'CONFIRMED',
  'LIKELY_UNDERSTOOD',
  'UNCLEAR',
  'NEEDS_REVIEW',
  'INSUFFICIENT_EVIDENCE',
  'completed',
  'active',
  'paused',
]

const validBadgeStatus = (status) => (BADGE_STATUSES.includes(status) ? status : 'UNCLEAR')

// عنوانِ فارسیِ مرحله — هرگز «نامشخص» به‌جای عنوانِ مرحله نمی‌نشیند.
// برچسب‌های عمومی — هم‌راستا با ai/brand_terms.py
const STAGE_NAMES = [
  'سؤال مفهومی',
  'سؤال چهارگزینه‌ای',
  'پیش‌بینی رفتار پدیده',
  'بررسی استدلال علمی',
  'توضیح ساده و شهودی',
]

const faDigits = (text) =>
  String(text ?? '').replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])

// بُعدی که فاقد هر دادهٔ معنادار است، «بُعد فهم» نیست؛ کارتِ خالی است.
// placeholderهایی که بک‌اند فقط برای پر نماندنِ ساختار می‌گذارد
const PLACEHOLDER_DIMENSIONS = [
  'تحلیل ابعادی انجام نشد',
  'تحلیل ابعادی ثبت نشده',
]

const isEmptyDimension = (d) => {
  const status = String(d?.status ?? '').toUpperCase()
  const finding = String(d?.finding ?? '').trim()
  const dim = String(d?.dimension ?? '').trim()
  if (PLACEHOLDER_DIMENSIONS.some((p) => finding.includes(p))) return true
  const statusEmpty = !status || status === 'UNCLEAR'
  const findingEmpty = !finding || finding.length < 3
  const dimEmpty = !dim
  return statusEmpty && findingEmpty && dimEmpty
}

const hasOptions = (q) => Array.isArray(q?.options) && q.options.length > 0

// انتخاب فقط از اندیسِ ذخیره‌شده می‌آید — نه از مقایسهٔ متن یا عددی در توضیح.
const pickedOptionIndex = (q) => {
  if (!hasOptions(q)) return null
  const raw = q?.selected_option_index
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n < q.options.length ? n : null
}

// متنِ گزینهٔ انتخاب‌شده: اول از فیلدِ صریحِ ذخیره‌شده، بعد از لیستِ گزینه‌ها.
// این ترتیب یعنی کارنامه هرگز به بازسازیِ حدسی وابسته نیست.
const selectedText = (q) => {
  const stored = String(q?.selected_option_text ?? '').trim()
  if (stored) return stored
  const idx = pickedOptionIndex(q)
  if (idx === null) return null
  return String(q?.options?.[idx] ?? '')
}

/**
 * عنوانِ مرحله — همیشه برچسبِ عمومی، هرگز نامِ متدولوژیِ داخلی.
 *
 * ``stage_title`` ممکن است از سمتِ سرور بیاید و در کارنامه‌های قدیمی
 * «مرحله ۲: تست لایه نقاب» باشد. پس به آن اعتماد نمی‌کنیم و از شمارهٔ
 * ترتیب برچسبِ عمومی می‌سازیم. (سرور هم از فاز ۱۷ همین را می‌فرستد؛ این
 * لایه برای داده‌های ذخیره‌شدهٔ قدیمی است.)
 */
const faStageTitle = (q, index) => {
  const order = Number(q?.order) || index + 1
  const stage = Math.min(5, Math.max(1, Math.ceil(order / 2)))
  return STAGE_NAMES[stage - 1] ?? 'سؤال تحلیلی'
}

const stageFallback = (status) => {
  const st = String(status ?? '').toUpperCase()
  if (st === 'CORRECT') return 'این مرحله با استدلالِ درست پاسخ داده شده است.'
  if (st === 'HALF_CORRECT') return 'بخشی از استدلال درست بود، اما هستهٔ منطقِ مورد انتظار کامل گفته نشد.'
  if (st === 'WRONG') return 'پاسخِ این مرحله به نتیجه یا استدلالِ نادرست می‌رسد.'
  return 'برای این مرحله شاهدِ کافی ثبت نشده است.'
}

const faDimension = (name) => {
  const hit = faAliasLookup(name)
  if (hit) return hit
  const s = String(name ?? '').trim()
  return latinHeavy(s) ? 'بُعد فهم' : (s || 'بُعد فهم')
}

// پنج بُعدِ استاندارد — کلیدها قراردادِ مشترک با بک‌اند (reports/dimensions.py)
// نامِ عمومیِ مهارت — همان عنوانی که کارتِ «ابعاد فهم» نشان می‌دهد.
// این نگاشت فقط fallback است؛ منبعِ اصلی، فیلدِ ``title`` از بک‌اند است.
const DIM_LABEL = {
  intuition: 'شهود و درک تصویر کلان',
  noise_filter: 'تشخیص متغیر اصلی از داده‌های فریبنده',
  causal: 'پیش‌بینی علت‌ومعلولی رفتار پدیده',
  critical: 'شناسایی خطا در استدلال‌های علمی',
  teaching: 'ساده‌سازی و انتقال به زبان خودمانی',
  conceptual_knowledge: 'شهود و درک تصویر کلان',
  distractor_resistance: 'تشخیص متغیر اصلی از داده‌های فریبنده',
  causal_reasoning: 'پیش‌بینی علت‌ومعلولی رفتار پدیده',
  critical_debugging: 'شناسایی خطا در استدلال‌های علمی',
  simple_communication: 'ساده‌سازی و انتقال به زبان خودمانی',
}

const DIM_STYLE = {
  mastered: {
    card: 'border-emerald-200/70 bg-gradient-to-br from-emerald-50 via-emerald-50/70 to-teal-50/40',
    chip: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
    label: 'تسلط',
    fallback: 'این بُعد با استدلالِ روشن در پاسخ‌ها ثبت شده است.',
  },
  developing: {
    card: 'border-amber-200/70 bg-gradient-to-br from-amber-50 via-amber-50/70 to-orange-50/40',
    chip: 'bg-amber-100 text-amber-900 ring-amber-300',
    label: 'در حال رشد',
    fallback: 'هستهٔ این بُعد درست است، اما بیان باید کامل‌تر شود.',
  },
  needs_work: {
    card: 'border-rose-200/70 bg-gradient-to-br from-rose-50 via-rose-50/70 to-red-50/40',
    chip: 'bg-rose-100 text-rose-900 ring-rose-300',
    label: 'نیازمند کار',
    fallback: 'این بُعد بدفهمیِ روشن دارد و باید بازسازی شود.',
  },
  not_assessed: {
    card: 'border-slate-200/80 bg-gradient-to-br from-slate-50 to-brand-50/30',
    chip: 'bg-slate-100 text-slate-600 ring-slate-300',
    label: 'بدون پاسخ',
    fallback: 'به این مرحله پاسخی نداده است؛ داوری ممکن نیست.',
  },
}

const dimensionFallback = (status) => {
  const st = String(status ?? '').toUpperCase()
  if (st === 'NEEDS_REVIEW') return 'در این بُعد نشانه‌های بدفهمی دیده شد؛ معلم باید با نمونه‌نقض، استدلال دانش‌آموز را بازسازی کند.'
  if (st === 'CONFIRMED') return 'این بُعد در پاسخ‌ها با استدلال روشن ثبت شده است.'
  if (st === 'LIKELY_UNDERSTOOD') return 'هستهٔ این بُعد به نظر می‌رسد درست باشد، اما بیان باید کامل‌تر شود.'
  if (st === 'INSUFFICIENT_EVIDENCE') return 'در این بُعد پاسخ کافی برای داوری ثبت نشده است.'
  return 'در این بُعد پاسخ روشن و قاطع نیست؛ معلم باید با پرسش راهنما ادامه را بررسی کند.'
}

const feedbackFallback = (status) => {
  const st = String(status ?? '').toUpperCase()
  if (st === 'NEEDS_REVIEW') return 'در این پاسخ تناقض علمی روشن دیده می‌شود؛ دانش‌آموز باید همان استدلال را با نمونه‌نقض بازسازی کند.'
  if (st === 'CONFIRMED') return 'این پاسخ با مبانی علمی سازگار است و استدلال علّی روشن دارد.'
  if (st === 'LIKELY_UNDERSTOOD') return 'هستهٔ پاسخ درست است، اما دلیل و مرزبندی آن باید کامل‌تر بیان شود.'
  if (st === 'INSUFFICIENT_EVIDENCE') return 'برای این پاسخ شواهد کافی ثبت نشده است.'
  return 'این پاسخ دلیل روشن و قابل اتکا ندارد؛ معلم باید با پرسش راهنما فهم دانش‌آموز را روشن کند.'
}

const faText = (text, fallbackFa) => {
  const s = String(text ?? '').trim()
  if (!s) return fallbackFa
  return latinHeavy(s) ? fallbackFa : s
}

// پیشنهادها ممکن است از دادهٔ قدیمی/مدل به شکلِ دیکشنری آمده باشند.
// هر شکلِ معقولی به یک رشتهٔ فارسی تبدیل می‌شود؛ هیچ `[object Object]`ی
// نباید به چشمِ دانش‌آموز برسد.
const suggestionText = (raw) => {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'string') return raw.trim()
  if (typeof raw === 'number') return String(raw)
  if (Array.isArray(raw)) return raw.map(suggestionText).filter(Boolean).join(' ')
  if (typeof raw === 'object') {
    for (const key of ['suggestion', 'text', 'description', 'title', 'action', 'advice']) {
      const value = raw[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    const first = Object.values(raw).find((v) => typeof v === 'string' && v.trim())
    return typeof first === 'string' ? first.trim() : ''
  }
  return ''
}

const cleanSuggestions = (list) => {
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const text = suggestionText(item).replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (/^[[{].*[}\]]$/.test(text)) continue
    if (!out.includes(text)) out.push(text)
  }
  return out
}

const faSuggestion = (text) =>
  faText(text, 'پیش‌نیازها را مرور کنید و برای هر بدفهمیِ شناسایی‌شده یک مثال نقض ساده طراحی و بلند بلند توضیح دهید.')

/**
 * نگاشتِ کلیدِ داخلیِ exam_type → برچسبِ عمومی کارنامه.
 * دقیقاً همان PUBLIC_STAGE_BY_TYPE بک‌اند (ai/brand_terms.py)؛ بدونِ این
 * ثابت، ExamReport با ReferenceError صفحه را سفید می‌کرد و کارنامهٔ معلم
 * هرگز رندر نمی‌شد.
 */
const EXAM_TYPE_TITLES = {
  philosophy: 'سؤال مفهومی',
  mask_mcq: 'سؤال چهارگزینه‌ای',
  perturbation: 'پیش‌بینی رفتار پدیده',
  debugging: 'بررسی استدلال علمی',
  feynman_synthesis: 'توضیح ساده و شهودی',
  conceptual: 'مفهومی',
  computational: 'محاسباتی',
  combined: 'ترکیبی',
  recall: 'یادآوری',
}

const faExamType = (t) => {
  const raw = String(t ?? '').trim()
  return EXAM_TYPE_TITLES[raw] || (latinHeavy(raw) ? 'تحلیلی' : raw || '—')
}


// پاسخِ خامِ دانش‌آموز — اگر رشته شبیه خروجی/JSONِ مدل باشد، آن را نشان نمی‌دهیم (بک‌اند هم تطهیر می‌کند)
// ── نقشهٔ رنگ و برچسبِ کارنامهٔ X-Ray ─────────────────────────────────────
const MASTERY_LABEL = {
  MASTERED: 'مسلط',
  ILLUSION_OF_COMPETENCE: 'تست موفق، استدلال در حال رشد',
  JARGON_DEPENDENT: 'وابسته به اصطلاح',
  PARTIAL_FRAGMENTED: 'تکه‌تکه اما امیدبخش',
  UNSTRUCTURED: 'بی‌ساختار',
}

// برچسبِ چهار سطحِ تشخیصی — همیشه با درصدِ کارنامه هم‌راستا (فاز ۴۹).
// کلیدهای yellow/orange/red برای سازگاری با کارنامه‌های قدیمی نگه داشته شده‌اند.
const TIER_LABEL = {
  emerald: 'تسلط مفهومی عمیق',
  indigo: 'درک مفهومی خوب و رو به رشد',
  amber: 'نیازمند تقویت و بازآموزی',
  rose: 'دارای چالش‌های پایه‌ای',
  yellow: 'نیازمند تقویت و بازآموزی',
  orange: 'نیازمند تقویت و بازآموزی',
  red: 'دارای چالش‌های پایه‌ای',
}

// ═══ پنج سطحِ دقیقِ عملکرد (فاز ۵۳) ═══
// آستانه‌ها و برچسب‌ها از تنها منبعِ حقیقت (utils/masteryTier) می‌آیند تا با مدالِ
// پروندهٔ شناختی و نقشهٔ حرارتیِ پنل دبیر هرگز واگرا نشوند؛ این‌جا فقط ظاهرِ هر سطح
// تعریف می‌شود: ۸۵-۱۰۰ عالی · ۷۰-۸۴ خوب · ۴۵-۶۹ متوسط · ۲۰-۴۴ ضعیف · زیرِ ۲۰ عدمِ تسلط
const PERFORMANCE_TIER_PRESENTATION = {
  mastered: {
    title: 'تسلط مفهومی عمیق و کامل',
    note: 'تسلط کامل بر تمام ظرایف و مفاهیم سنجیده‌شده',
    style: {
      head: 'bg-gradient-to-l from-emerald-600 via-emerald-500 to-teal-500',
      aurora: 'bg-teal-200/25',
      chip: 'bg-white text-emerald-800',
      chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
    },
  },
  good: {
    title: 'درک مفهومی خوب و رضایت‌بخش',
    note: 'تسلط مناسب بر مفاهیم اصلی، همراه با جزئیاتی که با تمرین کوتاه کامل می‌شود',
    style: {
      head: 'bg-gradient-to-l from-indigo-600 via-indigo-500 to-blue-500',
      aurora: 'bg-indigo-200/25',
      chip: 'bg-white text-indigo-800',
      chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
    },
  },
  average: {
    title: 'سطح متوسط — نیازمند تمرین و تثبیت',
    note: 'مفهوم تا حدودی دریافت شده اما هنوز شکننده است و نیاز به حل تمرین دارد',
    style: {
      head: 'bg-gradient-to-l from-amber-600 via-amber-500 to-orange-500',
      aurora: 'bg-orange-200/25',
      chip: 'bg-white text-amber-800',
      chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
    },
  },
  weak: {
    title: 'ضعیف — نیازمند بازآموزی و تمرین مداوم',
    note: 'درک کافی شکل نگرفته و مبحث نیاز به مرور دوباره دارد',
    style: {
      head: 'bg-gradient-to-l from-orange-500 via-orange-500 to-amber-500',
      aurora: 'bg-amber-200/25',
      chip: 'bg-white text-orange-800',
      chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
    },
  },
  basic: {
    title: 'عدم تسلط — نیازمند آموزش از پایه',
    note: 'مفهوم هنوز شکل نگرفته و باید از ابتدا تدریس و مطالعه شود',
    style: {
      head: 'bg-gradient-to-l from-rose-600 via-rose-500 to-pink-500',
      aurora: 'bg-rose-200/25',
      chip: 'bg-white text-rose-800',
      chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
    },
  },
}

const PERFORMANCE_TIERS = MASTERY_TIERS.map((tier) => ({
  ...tier,
  status: tier.label,
  ...PERFORMANCE_TIER_PRESENTATION[tier.key],
}))

// سطحِ عملکردِ یک درصد بر اساسِ بازه‌های بالا؛ برای نبودِ عدد null می‌دهد.
const tierFromScore = (pct) => {
  const base = masteryTierOf(pct)
  if (!base) return null
  return PERFORMANCE_TIERS.find((t) => t.key === base.key) ?? null
}

// هدرِ «کارنامهٔ اشعهٔ ایکس» هم روشن است، هم‌خانواده با بقیهٔ کارت‌ها.
// هدرِ «کارنامهٔ اشعهٔ ایکس»: گرادیانتِ دو‌رنگ + هاله، نه یک زمینهٔ تک‌رنگ.
/**
 * هدرِ «کارنامهٔ اشعهٔ ایکس» — نواری پُررنگ و اشباع، با متنِ سفید.
 *
 * کاربر صریحاً همین را خواست: نسخهٔ روشنِ کم‌رنگ سرد و بی‌روح بود. ولی
 * یک گرادیانتِ ملایمِ هم‌خانواده به آن اضافه شده تا «مستطیلِ تک‌رنگ»
 * نباشد؛ هرچند جنسِ رنگ همان رنگِ برند است، نه صورتیِ تهاجمی.
 */
const MASTERY_STYLE = {
  MASTERED: {
    head: 'bg-gradient-to-l from-emerald-600 via-emerald-500 to-teal-500',
    aurora: 'bg-teal-200/25',
    chip: 'bg-white text-emerald-800',
    chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
  },
  ILLUSION_OF_COMPETENCE: {
    // تست را درست زده و پایهٔ خوبی دارد؛ این وضعیت «در حال رشد» است، نه شکست.
    head: 'bg-gradient-to-l from-indigo-600 via-indigo-500 to-blue-500',
    aurora: 'bg-indigo-200/25',
    chip: 'bg-white text-indigo-800',
    chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
  },
  JARGON_DEPENDENT: {
    head: 'bg-gradient-to-l from-orange-500 via-orange-500 to-amber-500',
    aurora: 'bg-amber-200/25',
    chip: 'bg-white text-orange-800',
    chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
  },
  PARTIAL_FRAGMENTED: {
    head: 'bg-gradient-to-l from-amber-600 via-amber-500 to-orange-500',
    aurora: 'bg-orange-200/25',
    chip: 'bg-white text-amber-800',
    chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
  },
  UNSTRUCTURED: {
    head: 'bg-gradient-to-l from-slate-700 via-slate-600 to-slate-500',
    aurora: 'bg-slate-200/20',
    chip: 'bg-white text-slate-800',
    chipGhost: 'bg-white/20 text-white ring-1 ring-white/25',
  },
}

// رنگِ نوارِ سربرگ بر اساسِ سطحِ تشخیصی (هم‌راستا با درصدِ کارنامه).
// کلیدهای yellow/orange/red برای کارنامه‌های قدیمی به همان سطح‌های جدید نگاشت می‌شوند.
const TIER_STYLE = {
  emerald: MASTERY_STYLE.MASTERED,
  indigo: MASTERY_STYLE.ILLUSION_OF_COMPETENCE,
  amber: MASTERY_STYLE.PARTIAL_FRAGMENTED,
  rose: MASTERY_STYLE.UNSTRUCTURED,
  yellow: MASTERY_STYLE.JARGON_DEPENDENT,
  orange: MASTERY_STYLE.PARTIAL_FRAGMENTED,
  red: MASTERY_STYLE.UNSTRUCTURED,
}

const FINDING_LABEL = {
  CONTRADICTION: 'تناقض',
  SYNERGY: 'هم‌افزایی',
  JARGON_VIOLATION: 'نقضِ کلماتِ ممنوعه',
  BLUFF_DETECTED: 'بلوف',
  SLIP_RESOLVED: 'حل‌شده',
}

// قرمز/نارنجی = یافتهٔ منفی؛ سبز/آبی = یافتهٔ مثبت

const _modelMarkers = ['<<<', '"per_question"', '"dimension_findings"', '"root_cause_hypotheses"', '"improvement_suggestions"']
const rawStudentAnswer = (text) => {
  const s = String(text ?? '').trim()
  if (!s) return ''
  if (_modelMarkers.some((m) => s.includes(m))) return ''
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      const obj = JSON.parse(s)
      if (obj && typeof obj === 'object' && ['per_question', 'dimension_findings', 'root_cause_hypotheses', 'improvement_suggestions'].some((k) => k in obj)) return ''
    } catch {
      /* JSON نامعتبر — ولی چون با { شروع می‌شود و محتوا فنی نیست، رد نمی‌کنیم مگر نشانگر داشته باشد */
    }
  }
  return s
}

// ── فاز ۵۱: اجزای کارنامهٔ رسمیِ چاپی ─────────────────────────────────────
const ACADEMIC_YEAR = '۱۴۰۴-۱۴۰۵'

// پارسِ هوشمندِ متنِ جمع‌بندی — شکستنِ پاراگرافِ فله‌ای به جمله‌های منظم
// تا در کارتِ داشبورد به‌صورتِ بخش‌بخش و خوانا نمایش داده شود.
const splitSummarySentences = (text) => {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return []
  return raw
    .split(/(?<=[.!?؟…؛])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

// برچسبِ وضعیتِ عملکرد برای برگهٔ رسمی — از همان بازه‌های ۵گانهٔ عملکرد (فاز ۵۳):
// ≥۸۵ عالی · ≥۷۰ خوب · ≥۴۵ متوسط · ≥۲۰ ضعیف · زیرِ ۲۰ عدمِ تسلط.
const masteryStatusFa = (pct) => {
  const t = tierFromScore(pct)
  return t ? t.status : 'بدون پاسخ'
}

// ══════════ برگهٔ رسمیِ چاپی (OfficialPrintReport) ══════════
// کاملاً مستقل از نمای وب: با «hidden print:block» فقط هنگام چاپ/PDF
// رندر می‌شود و یک برگهٔ رسمیِ A4 می‌سازد — بدونِ گرادیانت، سایه یا
// کنترلِ تعاملی. ساختار: سربرگِ وزارتی ← جدولِ شناسنامه ← جدولِ
// ابعادِ پنج‌گانه ← کادرِ تحلیلِ مشاوره‌ای ← ردیفِ امضاها.
function OfficialPrintReport({
  report,
  stageDims,
  dimTitle,
  strongDims,
  weakDims,
  takeaway,
  detailSentences,
  mentorNote,
  tierText,
  tierNote,
  scorePercent,
  identity,
  evalDate,
  trackingCode,
}) {
  const ordered = (Array.isArray(stageDims) ? stageDims : [])
    .slice()
    .sort((a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0))
  const list = (arr) => (arr.length > 0 ? arr.map((d, i) => dimTitle(d, i)).join('، ') : '—')
  const cells = [
    { label: 'نام و نام خانوادگی', value: identity.student_name },
    { label: 'شماره داوطلبی / کد ملی', value: identity.candidate_code || identity.national_code || '' },
    {
      label: 'پایه و رشتهٔ تحصیلی',
      value: [identity.student_grade, identity.student_major].filter(Boolean).join(' — '),
    },
    { label: 'نام آموزشگاه', value: identity.school_name },
    { label: 'نام درس و مبحث', value: identity.subject_and_topic },
    { label: 'تاریخ برگزاری', value: evalDate },
  ]
  const signBoxes = ['دبیر مربوطه', 'مشاور تحصیلی آموزشگاه', 'مهر و امضای مدیریت دبیرستان']
  return (
    <section className="official-print hidden print:block bg-white p-0 m-0 text-black">
      {/* ── سربرگ رسمی وزارتی ── */}
      <header className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-400">
            <GraduationCap className="h-8 w-8 text-slate-700" />
          </div>
          <div className="leading-6">
            <p className="text-[13px] font-black">جمهوری اسلامی ایران</p>
            <p className="text-[12px] font-bold">وزارت آموزش و پرورش</p>
          </div>
        </div>
        <div className="min-w-[14rem] flex-1 text-center">
          <h1 className="text-[15px] font-black leading-7">کارنامهٔ رسمی سنجش شناختی و عمیق مفاهیم درسی</h1>
          {identity.school_name && <p className="mt-1 text-[12px] font-bold">{identity.school_name}</p>}
          {report.concept_name && (
            <p className="mt-0.5 text-[11px] font-bold text-slate-600">عنوان آزمون: {report.concept_name}</p>
          )}
        </div>
        <div className="space-y-0.5 text-[10.5px] font-bold leading-6">
          <p>سال تحصیلی: {ACADEMIC_YEAR}</p>
          <p>تاریخ برگزاری: {evalDate || '—'}</p>
          <p>
            کد یکتای رهگیری:{' '}
            <span className="font-mono" dir="ltr">
              {trackingCode || '—'}
            </span>
          </p>
        </div>
      </header>

      {/* ── جدولِ مشخصاتِ شناسنامه‌ایِ دانش‌آموز ── */}
      <table className="mt-3 w-full border-collapse border border-slate-300">
        <tbody>
          {[0, 1].map((r) => (
            <tr key={r} className="print-break-inside-avoid">
              {cells.slice(r * 3, r * 3 + 3).map((c) => (
                <td key={c.label} className="border border-slate-300 px-3 py-1.5 align-top">
                  <span className="block text-[9.5px] font-bold text-slate-500">{c.label}</span>
                  <span className="mt-0.5 block truncate text-[12px] font-black text-slate-900" title={String(c.value ?? '')}>
                    {c.value || '—'}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {/* ── جدولِ کارنامهٔ مفهومی — ریزمهارت‌ها و ابعادِ ۵گانه ── */}
      <p className="mt-4 text-[12px] font-black text-slate-900">جدول کارنامهٔ مفهومی — ریزمهارت‌ها و ابعاد پنج‌گانهٔ فهم</p>
      <table className="mt-1.5 w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-100">
            {['بعد شناختی', 'مهارت مورد سنجش', 'وضعیت عملکرد', 'تراز مفهومی'].map((h) => (
              <th key={h} className="border border-slate-300 px-2 py-1.5 text-right font-black text-slate-800">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((d, i) => {
            const pct = d?.score_pct === null || d?.score_pct === undefined ? null : Number(d.score_pct)
            return (
              <tr key={d?.key || d?.id || i} className="print-break-inside-avoid">
                <td className="border border-slate-300 px-2 py-1.5 font-bold text-slate-700">
                  {DIM_LABEL[d?.id] || STAGE_NAMES[i] || '—'}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 font-black text-slate-900">{dimTitle(d, i)}</td>
                <td className="border border-slate-300 px-2 py-1.5 font-bold text-slate-800">{masteryStatusFa(pct)}</td>
                <td className="border border-slate-300 px-2 py-1.5 text-center font-black tabular-nums text-slate-900">
                  {pct === null ? '—' : `${toFarsiNumber(Math.round(pct))}٪`}
                </td>
              </tr>
            )
          })}
          <tr className="bg-slate-50 print-break-inside-avoid">
            <td className="border border-slate-300 px-2 py-1.5 font-black text-slate-900" colSpan={2}>
              تراز کل و کهن‌الگوی شناختی
            </td>
            <td className="border border-slate-300 px-2 py-1.5 font-bold text-slate-800">{tierText || '—'}</td>
            <td className="border border-slate-300 px-2 py-1.5 text-center font-black tabular-nums text-slate-900">
              {scorePercent === null ? '—' : `${toFarsiNumber(Math.round(scorePercent))}٪`}
            </td>
          </tr>
        </tbody>
      </table>

      {/* ── کادرِ تحلیلِ مشاوره‌ای و جمع‌بندی ── */}
      <div className="print-break-inside-avoid mt-4 rounded-lg border border-slate-300 p-3">
        <p className="text-[12px] font-black text-slate-900">کادر تحلیل مشاوره‌ای و جمع‌بندی</p>
        {tierNote && (
          <p className="mt-1.5 text-justify text-[11.5px] font-bold leading-6 text-slate-800">
            <span className="font-black text-slate-900">تفسیر سطح: </span>
            {tierNote}
          </p>
        )}
        {takeaway && <p className="mt-1.5 text-justify text-[11.5px] font-bold leading-6 text-slate-800">{takeaway}</p>}
        <div className="mt-2 space-y-1.5 text-justify text-[11px] leading-6 text-slate-700">
          <p>
            <span className="font-black text-slate-900">نقاط قوت: </span>
            {list(strongDims)}
          </p>
          <p>
            <span className="font-black text-slate-900">زمینه‌های نیازمند بازآموزی و تمرین: </span>
            {list(weakDims)}
          </p>
          {detailSentences.length > 0 && (
            <p>
              <span className="font-black text-slate-900">یافته‌های کلیدی: </span>
              {detailSentences.join(' ')}
            </p>
          )}
          {mentorNote && (
            <p>
              <span className="font-black text-slate-900">توصیهٔ کلیدی: </span>
              {mentorNote}
            </p>
          )}
        </div>
      </div>

      {/* ── ردیفِ امضاها و تأییدیه‌ها ── */}
      <div className="mt-5 grid grid-cols-3 gap-4">
        {signBoxes.map((title) => (
          <div
            key={title}
            className="print-break-inside-avoid flex h-24 flex-col items-center justify-between rounded-lg border border-dashed border-slate-400 px-3 py-2 text-center"
          >
            <p className="text-[11px] font-black leading-5 text-slate-800">{title}</p>
            <span aria-hidden="true" className="block h-px w-4/5 bg-slate-400" />
            <p className="text-[9px] text-slate-500">نام و امضا</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-justify text-[9.5px] leading-5 text-slate-500">
        این کارنامه یک سندِ تشخیصیِ آموزشی است و نمرهٔ رسمی یا رتبهٔ کنکور نیست. محتوای آن فقط برای دانش‌آموز،
        خانواده و کادرِ آموزشیِ مدرسه است.
      </p>
      <p className="mt-1 text-center text-[9px] text-slate-400">
        سامانهٔ آموزشی فهامیار · کارنامهٔ اشعهٔ ایکس · {ACADEMIC_YEAR}
      </p>
    </section>
  )
}

function ExamReport({ report, mode, onBackToDashboard, sessionIdProp }) {
  // معلمِ تناقض: کدام یافته باز است و آیا مودال نمایان است.
  const [contradictionOpen, setContradictionOpen] = useState(false)
  const [tutorFinding, setTutorFinding] = useState(null)
  // گرهٔ پیش‌نیاز هم از همان مودال استفاده می‌کند، با نوعِ متفاوت
  const [gapOpen, setGapOpen] = useState(false)
  const [tutorGap, setTutorGap] = useState(null)
  // چک‌لیستِ گیمیفای‌شده: پیشرفت در localStorage می‌ماند (کلید به نشست گره دارد).
  const checklistKey = `fahmyar_checklist_${report.session_id ?? 'x'}`
  const [doneSuggestions, setDoneSuggestions] = useState(() => {
    try {
      const raw = localStorage.getItem(checklistKey)
      return new Set(raw ? JSON.parse(raw) : [])
    } catch {
      return new Set()
    }
  })
  const toggleSuggestion = (i) => {
    setDoneSuggestions((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      try {
        localStorage.setItem(checklistKey, JSON.stringify([...next]))
      } catch {
        /* حافظهٔ مرورگر پر — چک‌لیست فقط برای این نشست کار می‌کند */
      }
      return next
    })
  }

  const navigate = useNavigate()
  const handleBack = onBackToDashboard ?? (() => navigate(mode === 'teacher' ? '/staff' : '/dashboard'))
  const backLabel = mode === 'teacher' ? 'بازگشت به داشبورد مدرسه' : 'بازگشت به داشبورد'
  const dimensions = Array.isArray(report.dimensions) ? report.dimensions.filter((d) => d && !isEmptyDimension(d)) : []
  const perQuestion = report.per_question ?? []
  // «ابعاد فهم» فقط با شواهدِ واقعیِ ۵ مرحله‌ای معنا دارد؛ کارتِ خالی
  // («نامشخص») نشانهٔ ابهامِ دانش‌آموز نیست، نشانهٔ نبودِ تحلیل است.
  const stageDimensions = perQuestion
    .filter((q) => q && (q.status || q.cognitive_verdict || q.qualitative_feedback))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
  const aiUsage = report.ai_usage && typeof report.ai_usage === 'object' ? report.ai_usage : null
  const suggestions = cleanSuggestions(report.suggestions)
  const crossCheck = Array.isArray(report.cross_check_findings) ? report.cross_check_findings : []
  // نامِ مدلِ ارزیاب — از متادیتای کارنامه (بک‌اند: model_name)
  const modelName = String(
    report.model_name ?? (report.ai_usage?.models ?? [])[0] ?? '',
  ).trim()
  const stageDims = Array.isArray(report.stage_dimensions) ? report.stage_dimensions : []
  const mastery = report.mastery_status ?? null
  const tier = report.tier ?? null
  const tierTitle = report.tier_title ?? null
  const tierSubtitle = report.tier_subtitle ?? null
  const scorePercent = Number.isFinite(Number(report.score_percent)) ? Number(report.score_percent) : null
  // سطحِ عملکرد — اول از بازه‌های ۵گانهٔ مطلقِ درصد (فاز ۵۳)؛ فقط برای
  // کارنامه‌های قدیمیِ بدونِ درصد، از کلیدِ تشخیصیِ بک‌اند استفاده می‌شود.
  const perfTier = tierFromScore(scorePercent)
  const archetypeTitle = report.archetype_title ?? report.persona_title ?? null
  const archetypeSubtitle = report.archetype_subtitle ?? (perfTier ? perfTier.note : tierSubtitle) ?? null
  const personaTitle = archetypeTitle ?? (perfTier && perfTier.title) ?? tierTitle
  const executiveSummary = report.executive_summary ?? null
  const mentorNote = report.mastery_note ?? null
  // ── پارسِ جمع‌بندی: جملهٔ اول = پیامِ محوری، بقیه = جزئیاتِ تحلیل ──
  const [takeaway, ...detailSentences] = splitSummarySentences(executiveSummary)
  // ── مهارت‌ها از ابعادِ پنج‌گانه: تسلطِ ≥۷۰٪ (سطحِ «خوب» به بالا) در ستونِ
  //    قوت‌ها می‌نشیند؛ با بازه‌های جدید، ۵۰٪ دیگر «قوی» حساب نمی‌شود (فاز ۵۳) ──
  const orderedDims = stageDims
    .slice()
    .sort((a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0))
  const isStrongDim = (d) => d?.score_pct !== null && d?.score_pct !== undefined && Number(d.score_pct) >= 70
  const strongDims = orderedDims.filter(isStrongDim)
  const weakDims = orderedDims.filter((d) => !isStrongDim(d))
  const dimTitle = (d, i) =>
    d?.title || d?.stage_title || DIM_LABEL[d?.id] || `مهارت ${toFarsiNumber(i + 1)}`
  // سبک و برچسبِ سطحِ عملکرد — برای بجِ سربرگِ یکتای بالای صفحه.
  // اولویت با بازه‌های ۵گانهٔ درصد (فاز ۵۳)؛ کلیدِ بک‌اند فقط fallback است.
  const heroStyle =
    (perfTier && perfTier.style) || (tier && TIER_STYLE[tier]) || MASTERY_STYLE[mastery] || MASTERY_STYLE.UNSTRUCTURED
  const tierText =
    (perfTier && perfTier.title) || (tier && TIER_LABEL[tier]) || MASTERY_LABEL[mastery] || 'وضعیتِ نامشخص'
  const tierNote = perfTier ? perfTier.note : null
  const generatedAt = report.generated_at
    ? new Date(report.generated_at).toLocaleDateString('fa-IR', { dateStyle: 'long' })
    : ''

  // ── فاز ۵۱: هویتِ رسمیِ کارنامه ──
  // از ``report.identity`` می‌آید (بک‌اند از پروندهٔ خودِ دانش‌آموز می‌خواند)،
  // نه از نشستِ کاربر؛ وگرنه در نمای معلم، نامِ معلم چاپ می‌شد.
  const identity = report.identity && typeof report.identity === 'object' ? report.identity : {}
  const evalDate = identity.evaluated_on
    ? new Date(identity.evaluated_on).toLocaleDateString('fa-IR', { dateStyle: 'long' })
    : generatedAt
  const trackingCode = identity.tracking_code ? toFarsiNumber(identity.tracking_code) : ''

  return (
    /* ``overflow-x-clip``: سه هالهٔ تزئینیِ زیر با عرضِ ثابت از کادر بیرون
       می‌زنند و در ۳۹۰px یک سرریزِ افقیِ ۳۶px می‌سازند. ``clip`` برخلاف
       ``hidden`` جعبهٔ اسکرول نمی‌سازد، پس به sticky/scroll دست نمی‌زند و
       ظاهر هم عوض نمی‌شود — فقط نوارِ اسکرولِ افقیِ بی‌مورد را می‌بندد. */
    <div className="relative overflow-x-clip">
      {/* ── بومِ محیطیِ کارنامه ──
          پیش از این، پس‌زمینهٔ صفحه سفیدِ تخت بود و کارت‌ها روی آن شناور
          دیده می‌شدند بی‌آنکه عمقی داشته باشند. سه هالهٔ محو، رنگِ صفحه را
          از «سفید» به «اتمسفر» می‌برند.

          ⚠️ دو نکتهٔ فنی که با آزمون و خطا روشن شد:
            ۱. ``overflow-hidden`` روی این ریشه، sticky/scroll را می‌شکند؛
               هاله‌ها با ``pointer-events-none`` و موقعیتِ خودشان مهار می‌شوند.
            ۲. ``-z-10`` بدونِ ``isolate`` می‌تواند هاله را زیرِ body ببرد و
               کلاً ناپدید کند. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 left-10 -z-10 h-96 w-96 rounded-full bg-emerald-200/30 blur-3xl"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/3 -z-10 h-[30rem] w-[30rem] rounded-full bg-indigo-200/25 blur-3xl"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 right-1/4 -z-10 h-80 w-80 rounded-full bg-amber-200/20 blur-3xl"
      />

      {/* ══════════ نمای وب — در چاپ کامل پنهان می‌شود ══════════
          تمامِ بخش‌های تعاملیِ وب (بنر، کارت‌ها، دکمه‌ها، مودال‌ها) داخلِ
          همین کانتینرند؛ هنگام چاپ/PDF فقط «برگهٔ رسمی» که بعد از این
          کانتینر می‌آید به موتورِ چاپ ارسال می‌شود. */}
      <div className="print:hidden">
      <div className="animate-fade-up space-y-5">
      {/* ══════════ بنر دیجیتال — فقط نمایش ══════════
          سربرگِ تمیزِ «کارنامهٔ اشعهٔ ایکس» با عنوانِ کهن‌الگو، بج‌ها،
          درصدِ امتیاز و دکمهٔ چاپ. در چاپ پنهان می‌شود. */}
      <section className="print:hidden relative overflow-hidden rounded-3xl bg-gradient-to-l from-brand-900 via-brand-800 to-emerald-700 p-6 text-white shadow-panel">
        {/* هالهٔ گوشه‌ها — عمق بدونِ تیرگیِ اضافه */}
        <span
          className="pointer-events-none absolute -left-16 -top-20 h-52 w-52 rounded-full bg-emerald-400/25 blur-3xl"
          aria-hidden="true"
        />
        <span
          className="pointer-events-none absolute -bottom-24 -right-10 h-56 w-56 rounded-full bg-teal-300/20 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[11px] font-bold text-emerald-200">
              <ClipboardList className="h-4 w-4" />
              کارنامهٔ اشعهٔ ایکس · {generatedAt}
            </p>
            <h1 className="mt-2 text-2xl font-black leading-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.18)] sm:text-[32px]">
              {personaTitle ? `«${personaTitle}»` : (report.concept_name ?? 'مفهوم نامشخص')}
            </h1>
            {report.concept_name && personaTitle && (
              <p className="mt-1.5 text-[13px] font-bold text-emerald-100">{report.concept_name}</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="chip bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]" />
                تکمیل‌شده
              </span>
              <span className={`chip font-black shadow-sm ${heroStyle.chip}`}>{tierText}</span>
            </div>
            {tierNote && (
              <p className="mt-2 max-w-xl text-[12px] font-bold leading-6 text-emerald-100">{tierNote}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-2.5">
            {scorePercent !== null && (
              <div className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-6 py-3.5 ring-1 ring-white/20 backdrop-blur-sm">
                <span className="text-3xl font-black tabular-nums text-white">
                  {toFarsiNumber(Math.round(scorePercent))}٪
                </span>
                <span className="text-[10px] font-bold leading-4 text-emerald-100">امتیاز کل</span>
              </div>
            )}
            <button
              onClick={() => window.print()}
              className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-300 px-6 py-3.5 text-[14px] font-black text-brand-950 shadow-lg ring-2 ring-white/40 transition hover:bg-emerald-200"
            >
              <Printer className="h-5 w-5" />
              چاپ کارنامه رسمی / خروجی PDF
            </button>
            <button
              onClick={handleBack}
              className="flex items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3 text-[13px] font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
            >
              <ArrowRight className="h-5 w-5" />
              {backLabel}
            </button>
          </div>
        </div>
      </section>

      {/* ── تحلیل و جمع‌بندی هوشمند یادگیری — کارتِ داشبوردِ مدرن ──
          ساختار: هدر (آیکونِ درخشان + عنوان) ← پیامِ محوری ← دو ستونِ
          قوت/تمرین ← جمله‌های منظمِ تحلیل ← فوترِ توصیهٔ کاربردی.
          متنِ فله‌ایِ سرور با splitSummarySentences به بخش‌های مرتب تبدیل می‌شود. */}
      {(archetypeSubtitle || executiveSummary || mentorNote || stageDims.length > 0) && (
        <section className="card overflow-hidden p-0">
          {/* هدر کارت */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-l from-brand-50/60 via-white to-emerald-50/40 px-6 py-4">
            <div className="flex items-center gap-3">
              <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-700 to-emerald-600 text-white shadow-lg shadow-brand-600/25">
                <span aria-hidden="true" className="absolute inset-0 rounded-2xl bg-emerald-400/40 blur-lg" />
                <Sparkles className="relative h-5 w-5" />
              </span>
              <div>
                <h3 className="text-[14.5px] font-black text-brand-950">تحلیل و جمع‌بندی هوشمند یادگیری</h3>
                <p className="text-[11px] font-medium text-slate-500">تصویرِ کلانِ عملکردِ تو، از زبانِ تحلیلگرِ هوشمند</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip bg-slate-100 text-slate-600 ring-1 ring-slate-200">
                {toFarsiNumber(report.questions_answered ?? perQuestion.length)} سؤال تحلیل شد
              </span>
              {modelName && (
                <span
                  className="chip inline-flex items-center gap-1.5 bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                  dir="ltr"
                  title="مدل هوش مصنوعی که این آزمون را تولید و ارزیابی کرده است"
                >
                  <Cpu className="h-3.5 w-3.5 text-brand-700" />
                  <span className="font-black">مدل ارزیاب:</span>
                  <code className="font-mono text-[11px] font-bold">{modelName}</code>
                </span>
              )}
            </div>
          </div>

          <div className="space-y-4 p-6">
            {/* پیامِ محوری (Takeaway) — جملهٔ ارزیابیِ کلی */}
            {(takeaway || archetypeSubtitle) && (
              <div className="rounded-2xl border border-brand-100 bg-brand-50/70 px-5 py-4">
                {takeaway && (
                  <>
                    <p className="text-[10px] font-black tracking-wide text-brand-500">پیامِ محوری</p>
                    <p className="mt-1 text-justify text-[14px] font-bold leading-loose text-brand-950">{takeaway}</p>
                  </>
                )}
                {archetypeSubtitle && (
                  <p className={`text-justify text-[11.5px] font-medium leading-6 text-slate-500 ${takeaway ? 'mt-2 border-t border-brand-100/80 pt-2' : ''}`}>
                    {archetypeSubtitle}
                  </p>
                )}
              </div>
            )}

            {/* دو ستونِ نقاطِ قوت / زمینه‌های نیازمندِ تمرین */}
            {stageDims.length > 0 && (
              <div className="grid gap-4 lg:grid-cols-2">
                {/* ستونِ راست — سبزِ زمردی */}
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-[12.5px] font-black text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      نقاط قوت و مهارت‌های تثبیت‌شده
                    </h4>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                      {toFarsiNumber(strongDims.length)} مورد
                    </span>
                  </div>
                  {strongDims.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {strongDims.map((d, i) => (
                        <span
                          key={d?.key || d?.id || i}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11.5px] font-bold text-emerald-900 shadow-sm ring-1 ring-emerald-200"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          {dimTitle(d, i)}
                          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-emerald-700">
                            {toFarsiNumber(Math.round(Number(d.score_pct)))}٪
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-[11.5px] leading-6 text-slate-500">در این آزمون مهارتِ تثبیت‌شده‌ای ثبت نشد — با تمرینِ هدفمند، این ستون پر می‌شود.</p>
                  )}
                </div>

                {/* ستونِ چپ — کهربایی */}
                <div className="rounded-2xl border border-amber-200/70 bg-amber-50/60 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="flex items-center gap-2 text-[12.5px] font-black text-amber-900">
                      <Target className="h-4 w-4 text-amber-600" />
                      زمینه‌های نیازمند بازآموزی و تمرین
                    </h4>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-700">
                      {toFarsiNumber(weakDims.length)} مورد
                    </span>
                  </div>
                  {weakDims.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {weakDims.map((d, i) => (
                        <span
                          key={d?.key || d?.id || i}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11.5px] font-bold text-amber-900 shadow-sm ring-1 ring-amber-200"
                        >
                          <Target className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          {dimTitle(d, i)}
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-amber-700">
                            {d?.score_pct === null || d?.score_pct === undefined ? 'بدون پاسخ' : `${toFarsiNumber(Math.round(Number(d.score_pct)))}٪`}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-[11.5px] leading-6 text-slate-500">هیچ زمینهٔ ضعیفی پیدا نشد — عملکردِ یکدست و پایدار!</p>
                  )}
                </div>
              </div>
            )}

            {/* جزئیاتِ تحلیل — جمله‌های منظمِ باقی‌مانده */}
            {detailSentences.length > 0 && (
              <ul className="space-y-2">
                {detailSentences.map((s, i) => (
                  <li key={i} className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-4 py-2.5">
                    <span aria-hidden="true" className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                    <span className="text-justify text-[12.5px] leading-7 text-slate-700">{s}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* فوتر — توصیهٔ کاربردیِ نهایی */}
            {mentorNote && (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-100 bg-amber-50/50 px-5 py-4">
                <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
                <div>
                  <p className="text-[10px] font-black tracking-wide text-amber-600">توصیهٔ کاربردی</p>
                  <p className="mt-1 text-justify text-[12.5px] font-medium leading-7 text-amber-900">{mentorNote}</p>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── (الف) ابعاد فهم ──
          فقط زمانی رندر می‌شود که دادهٔ واقعیِ ۵ مرحله‌ای در per_question باشد.
          پیش‌تر وقتی تحلیلی نبود، همین‌جا پنج کارتِ «نامشخص» ساخته می‌شد و
          دانش‌آموز آن را «ابهام واقعی» می‌خواند؛ حالا معیار، وجودِ داده است. */}
      {/* ── (الف) حذف‌شده در فاز ۱۷ ──
          سکشنِ «ابعاد فهم — پنج مرحلهٔ زنجیره» (۱۰ باکسِ کوچک) عمداً حذف شد:
          هم نامِ متدولوژیِ داخلی را لو می‌داد، هم با «تحلیل کلی» که همان
          پنج بُعد را معنادارتر نشان می‌دهد هم‌پوشانی داشت. تنها منبعِ شواهدِ
          مرحله‌ای، سکشنِ «تحلیل کلی» است. */}

      {/* ── ابعاد فهم — تحلیل کلی ──
          پنج بُعدِ استاندارد با کلیدهای ثابت (conceptual_knowledge …). داده از
          report.stage_dimensions می‌آید که بک‌اند آن را از شواهدِ خودِ پنج مرحله
          می‌سازد؛ پس کلیدها هرگز با فرانت ناهمخوان نمی‌شوند و «نامشخص» فقط برای
          مرحله‌ای است که واقعاً بی‌پاسخ مانده. */}
      {/* ── ابعاد فهم — کارت‌های تسلط (فاز ۳۰) ──
          پنج بُعدِ استاندارد با کلیدهای ثابت (conceptual_knowledge …). داده از
          report.stage_dimensions می‌آید که بک‌اند آن را از شواهدِ خودِ پنج
          مرحله می‌سازد. کارت‌ها حالا عنوانِ دانش‌آموزپسند، نوارِ تسلطِ
          شاهد‌محور و تحلیلِ یک‌خطی دارند. */}
      <DimensionsSection dimensions={stageDims} fallbackTitles={DIM_LABEL} />

      {/* ── شکارِ تناقض — مقایسهٔ پاسخ‌ها با هم ──
          حکمِ کلی و خلاصهٔ تشخیصی فقط در سربرگ و کارتِ «جمع‌بندی تشخیصی»
          می‌آید؛ این کارت صرفاً تناقض‌های واقعیِ میان پاسخ‌ها را نشان می‌دهد. */}
      <section className="card overflow-hidden p-0">
          <div className="p-6">
            <h3 className="flex items-center gap-2 text-[13px] font-black text-brand-950">
              <Search className="h-4 w-4 text-brand-600" />
              شکارِ تناقض — مقایسهٔ پاسخ‌ها با هم
            </h3>
            {crossCheck.length === 0 ? (
              <p className="mt-2 text-[12px] text-slate-500">تناقضِ روشنی میان پاسخ‌هایت پیدا نشد.</p>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {crossCheck.map((f, i) => (
                  <ContradictionCard
                    key={i}
                    finding={f}
                    onTeach={() => {
                      setTutorFinding({ type: 'contradiction', finding: f, findingIndex: i })
                      setContradictionOpen(true)
                    }}
                  />
                ))}
              </div>
            )}

          </div>
      </section>

      {/* ── (ب) تحلیل تفصیلی تک‌تک سوالات — کارت‌های ماژولار + معلمِ تعاملی ── */}
      <SectionCard
        Icon={FileText}
        title="کالبدشکافی سؤال‌به‌سؤال آزمون"
        subtitle="تحلیلِ تک‌تکِ پاسخ‌ها — چه گفتی، چه فهمیده شد، و معلمِ درلحظه برای هر سؤال"
      >
        <DetailedQuestions questions={perQuestion} sessionId={Number(report.session_id ?? sessionIdProp)} />
      </SectionCard>

      {/* ── (ج) ریشه‌یابی زنجیره‌ای — تمایزِ اصلیِ فهم‌یار ──
          ترتیب مهم است: اول «چطور به این خطا رسیدی» (زنجیره)، بعد
          «چه چیزی را تمرین کن» (گره‌ها)، بعد تحلیلِ تک‌تکِ سؤال‌ها.
          هر بخش اگر داده نداشته باشد، خودش را رندر نمی‌کند — باکسِ خالی
          «یافت نشد» ساخته نمی‌شود. */}
      <RootCauseAnalysisSection chains={report.root_cause_chains} />

      <LearningGapsSection
        gaps={report.learning_gaps}
        onTeach={(gap) => {
          setTutorGap(gap)
          setGapOpen(true)
        }}
      />

      {/* ── (د) پیشنهادهای بهبود کیفی ── */}
      <SectionCard Icon={Lightbulb} title={mode === 'teacher' ? 'پیشنهادهای بهبود (برای برنامه‌ریزی معلم)' : 'پیشنهادهای بهبود — قدم‌به‌قدم'}>
        <ul className="space-y-2">
          {suggestions.map((sug, i) => {
            const done = doneSuggestions.has(i)
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => toggleSuggestion(i)}
                  aria-pressed={done}
                  className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-right text-[13px] leading-7 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                    done
                      ? 'border-emerald-200 bg-gradient-to-l from-emerald-50 to-teal-50/40 text-emerald-900'
                      : 'border-brand-100 bg-gradient-to-l from-white to-brand-50/40 text-brand-950 hover:border-brand-300'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition-colors ${
                      done
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-300 bg-white text-transparent'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" strokeWidth={3} />
                  </span>
                  <span className={done ? 'line-through decoration-emerald-400/60' : ''}>
                    {faSuggestion(sug)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {suggestions.length > 0 && (
          <div className="mt-3 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-400 via-teal-400 to-brand-500 shadow-[0_0_8px_rgba(46,163,127,0.5)] transition-all duration-500"
                style={{ width: `${Math.round((doneSuggestions.size / suggestions.length) * 100)}%` }}
              />
            </div>
            <span className="shrink-0 text-[10px] font-black tabular-nums text-slate-500">
              {toFarsiNumber(doneSuggestions.size)} از {toFarsiNumber(suggestions.length)}
            </span>
          </div>
        )}
      </SectionCard>

      {/* ── حذف‌شده در فاز ۲۰ ──
          بلوکِ فهرستِ کمبودها (فاز ۲۰) حذف شد. برچسب‌هایی مثل
          «پل بین مشاهدهٔ ظاهری…» برای دانش‌آموز مبهم بودند و همان پیام را
          تکرار می‌کردند که کارتِ هر سؤال از قبل می‌گوید. جمع‌بندیِ پایانی
          حالا «پیشنهادهای بهبود — قدم‌به‌قدم» است: یک فهرستِ عملی، نه
          فهرستِ کمبودها. */}

      {/* ── ردیابیِ مدل/هزینه (فقط برای معلم) ── */}
      {mode === 'teacher' && aiUsage && aiUsage.call_count > 0 && (
        <SectionCard Icon={ScanSearch} title="ردیابیِ مدل و هزینه (برای معلم)" tone="amber" className="no-print">
          <div className="grid gap-2 text-[12px] leading-7 text-slate-700 sm:grid-cols-2">
            <p>
              <span className="font-black text-slate-900">مدل: </span>
              <span dir="ltr" className="font-mono text-[11px]">
                {(aiUsage.models ?? []).join(' , ') || '—'}
              </span>
            </p>
            <p>
              <span className="font-black text-slate-900">فراخوانی: </span>
              {toFarsiNumber(aiUsage.call_count ?? 0)}
            </p>
            <p>
              <span className="font-black text-slate-900">توکن (ورودی + خروجی): </span>
              {toFarsiNumber(aiUsage.prompt_tokens ?? 0)} + {toFarsiNumber(aiUsage.completion_tokens ?? 0)}
              {' = '}
              {toFarsiNumber(aiUsage.total_tokens ?? 0)}
            </p>
            <p>
              <span className="font-black text-slate-900">هزینهٔ گزارش‌شده: </span>
              <span dir="ltr">${Number(aiUsage.total_cost_usd ?? 0).toFixed(6)}</span>
            </p>
          </div>
        </SectionCard>
      )}

      {mode === 'teacher' && Array.isArray(report.evidence_log) && report.evidence_log.length > 0 && (
        <SectionCard Icon={ScanSearch} title="لاگ خام شواهد (برای معلم)" tone="amber" className="no-print">
          <div className="max-h-96 space-y-2 overflow-auto">
            {report.evidence_log.map((entry, i) => (
              <div key={i} className="rounded-2xl border border-slate-100 bg-white p-3 text-[11px] leading-6 text-slate-600">
                <p className="font-black text-slate-500">سؤال {entry.order ?? i + 1} ({faExamType(entry.exam_type)}) — #{entry.question_id}</p>
                <p className="mt-0.5 line-clamp-2">{rawStudentAnswer(entry.response) || '— پاسخی ثبت نشده بود —'}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(entry.evidence ?? []).map((ev, j) => (
                    <Badge key={j} status={validBadgeStatus(ev.status)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <p className="no-print pb-2 text-center text-[11px] text-slate-400">
        این گزارش فقط برای تو و معلمت قابل مشاهده است.
      </p>
      </div>

      {/* معلمِ تناقض — درلحظه، از /api/tutor/explain */}
      <LiveTutorModal
        open={contradictionOpen}
        target={tutorFinding}
        sessionId={Number(report.session_id ?? sessionIdProp)}
        onClose={() => setContradictionOpen(false)}
      />

      {/* معلمِ گرهٔ پیش‌نیاز — همان مودال، نوعِ متفاوت */}
      <LiveTutorModal
        open={gapOpen}
        target={tutorGap ? { type: 'learning_gap', gap: tutorGap } : null}
        sessionId={Number(report.session_id ?? sessionIdProp)}
        onClose={() => setGapOpen(false)}
      />
      </div>

      {/* ══════════ برگهٔ رسمیِ چاپی — فقط چاپ ══════════
          کلِ نمایِ وب بالا در چاپ پنهان است؛ موتورِ چاپ فقط این برگهٔ
          A4 وزارتی را می‌بیند (سربرگ، شناسنامه، جدول ابعاد، تحلیل، امضاها). */}
      <OfficialPrintReport
        report={report}
        stageDims={stageDims}
        dimTitle={dimTitle}
        strongDims={strongDims}
        weakDims={weakDims}
        takeaway={takeaway}
        detailSentences={detailSentences}
        mentorNote={mentorNote}
        tierText={tierText}
        tierNote={tierNote}
        scorePercent={scorePercent}
        identity={identity}
        evalDate={evalDate}
        trackingCode={trackingCode}
      />
    </div>
  )
}

export default function ReportView({ mode = 'student', onBackToDashboard }) {
  const { sessionId, studentId } = useParams()
  const navigate = useNavigate()
  const handleBack = onBackToDashboard ?? (() => navigate(mode === 'teacher' ? '/staff' : '/dashboard'))
  const backLabel = mode === 'teacher' ? 'بازگشت به داشبورد مدرسه' : 'بازگشت به داشبورد'
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    const url =
      mode === 'teacher'
        ? `/api/teacher/students/${studentId}/reports/${sessionId}`
        : `/api/assess/${sessionId}/report`
    client
      .get(url)
      .then(({ data }) => alive && setReport(data))
      .catch((err) => alive && setError(friendlyError(err)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [mode, sessionId, studentId])

  if (loading) return <LoadingSpinner label="در حال ساختن گزارش فهم…" className="min-h-[22rem]" />
  if (error) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
        <p className="mt-2 font-bold text-amber-900">{error}</p>
        <button onClick={handleBack} className="mt-4 rounded-2xl border border-brand-200 px-5 py-2.5 font-bold text-brand-800 hover:bg-brand-50">
          {backLabel}
        </button>
      </div>
    )
  }

  // ══════════════════ دروازهٔ رندر ══════════════════
  //
  // ── اصلاحِ فاز ۲۸ (فقط این شرط؛ ظاهر به حالتِ bcf9653 برگشته) ──
  //
  // قبلاً این‌جا ``if (report?.exam)`` بود. ``exam`` کلیدی است که **فقط**
  // ``build_exam_report`` تولید می‌کند. مسیرِ ارزیابیِ کل‌نگر هرگز آن را
  // نمی‌سازد، هرچند همان ``per_question`` و ``cross_check_findings`` را
  // دارد. نتیجه: کارنامه‌ای با پنج حکمِ واقعی به گزارشِ متنیِ خالی
  // می‌افتاد — همان «نامشخص» و نوارهای بی‌داده.
  //
  // معیارِ درست، وجودِ **تحلیل** است نه وجودِ یک کلیدِ اختیاری.
  const hasPerQuestion = Array.isArray(report?.per_question) && report.per_question.length > 0
  const hasDimensions = Array.isArray(report?.dimensions) && report.dimensions.length > 0
  const hasNarrative = Boolean(
    String(report?.persona_title ?? '').trim() ||
      String(report?.executive_summary ?? '').trim() ||
      (Array.isArray(report?.cross_check_findings) && report.cross_check_findings.length > 0),
  )

  if (report?.exam || hasPerQuestion || hasDimensions || hasNarrative) {
    return <ExamReport report={report} mode={mode} onBackToDashboard={onBackToDashboard} sessionIdProp={sessionId} />
  }

  const s = report.sections ?? {}
  const observations = s['مشاهدات'] ?? []
  const evidenceLines = s['شواهد'] ?? []
  const studentActions = s['پیشنهاد اقدام برای دانش‌آموز'] ?? []
  const teacherNotes = s['یادداشت برای معلم'] ?? []
  const propositionStatuses = report.proposition_statuses ?? {}
  const generatedAt = report.generated_at ? new Date(report.generated_at).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : ''

  return (
    <div className="animate-fade-up space-y-5">
      {/* ── سربرگ گزارش ── */}
      <section className="card flex flex-wrap items-start justify-between gap-4 p-6">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold text-brand-600">
            <ClipboardList className="h-4 w-4" />
            گزارش فهم · {generatedAt}
          </p>
          <h1 className="mt-1.5 text-2xl font-black text-brand-950 sm:text-3xl">{report.concept_name ?? 'مفهوم نامشخص'}</h1>
          <p className="mt-1.5 max-w-xl text-[13px] leading-7 text-slate-500">زمینهٔ بررسی: {s['زمینه'] ?? '—'}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge status={report.status} />
            <span className="chip bg-slate-100 text-slate-600 ring-1 ring-slate-200">{report.questions_answered ?? 0} پاسخ ثبت شد</span>
          </div>
        </div>
        <div className="no-print flex shrink-0 flex-col gap-2">
          <DownloadPdfButton sessionId={report.session_id} />
          <button onClick={() => window.print()} className="flex items-center justify-center gap-2 rounded-2xl bg-brand-700 px-5 py-3 text-[13px] font-black text-white shadow-card transition hover:bg-brand-800">
            <Printer className="h-5 w-5" />
            چاپ / دانلود گزارش
          </button>
          <button
            onClick={handleBack}
            className="flex items-center justify-center gap-2 rounded-2xl border border-brand-200 bg-white px-5 py-3 text-[13px] font-bold text-brand-800 transition hover:bg-brand-50"
          >
            <ArrowRight className="h-5 w-5" />
            {backLabel}
          </button>
        </div>
      </section>

      {/* ── مشاهدات + مبهم‌ها ── */}
      <div className="grid gap-4 lg:grid-cols-5">
        <SectionCard Icon={Eye} title="مشاهدات (چه چیزی دیدیم؟)" className="lg:col-span-3">
          {observations.length === 0 ? (
            <p className="text-[13px] text-slate-500">پاسخی ثبت نشده است.</p>
          ) : (
            <ul className="space-y-2">
              {observations.map((o, i) => (
                <li key={i} className="flex items-start gap-2 rounded-2xl border border-brand-50 bg-brand-50/40 px-4 py-2.5 text-[13px] leading-7 text-brand-950">
                  <span className="mt-0.5 shrink-0 font-black text-brand-400">{toFarsiNumber(i + 1)}.</span>
                  <span>{o}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

      </div>

      {/* ── وضعیت گزاره‌های هسته‌ای ── */}
      <SectionCard Icon={FlaskConical} title="وضعیت گزاره‌های هسته‌ای" tone="teal">
        <div className="grid gap-2 md:grid-cols-2">
          {Object.entries(propositionStatuses).map(([prop, status]) => (
            <div key={prop} className="flex items-start gap-3 rounded-2xl border border-teal-100 bg-white/80 p-4">
              <Badge status={status} className="mt-0.5 shrink-0" />
              <p className="text-[13px] leading-7 text-brand-950">{prop}</p>
            </div>
          ))}
          {Object.keys(propositionStatuses).length === 0 && (
            <p className="text-[13px] text-slate-500">هنوز گزاره‌ای سنجیده نشده است.</p>
          )}
        </div>

        {evidenceLines.length > 0 && (
          <details className="mt-4 rounded-2xl border border-teal-100 bg-white/60 p-4">
            <summary className="cursor-pointer text-[12px] font-black text-teal-900">شواهد تفصیلیِ تحلیل‌گر ({evidenceLines.length} مورد)</summary>
            <ol className="mt-3 list-decimal space-y-1.5 pr-5 text-justify text-right text-[12px] leading-7 text-slate-600">
              {evidenceLines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          </details>
        )}
      </SectionCard>

      {/* ── پیشنهاد گام بعدی ── */}
      <div className={`grid gap-4 ${mode === 'teacher' ? 'lg:grid-cols-2' : ''}`}>
        <SectionCard Icon={Lightbulb} title={mode === 'teacher' ? 'پیشنهاد برای دانش‌آموز' : 'گام بعدی تو'}>
          <ul className="space-y-2">
            {studentActions.map((a, i) => (
              <li key={i} className="flex items-start gap-2 text-[13px] leading-7 text-brand-950">
                <span className="mt-0.5 shrink-0 font-black text-brand-400">{toFarsiNumber(i + 1)}.</span>
                {a}
              </li>
            ))}
          </ul>
        </SectionCard>

        {mode === 'teacher' && (
          <SectionCard Icon={NotebookPen} title="یادداشت برای معلم" tone="amber">
            {teacherNotes.length === 0 ? (
              <p className="text-[13px] text-slate-500">یادداشت ویژه‌ای ثبت نشده است.</p>
            ) : (
              <ul className="space-y-2">
                {teacherNotes.map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-[13px] leading-7 text-amber-950">
                    <span className="mt-0.5 shrink-0 font-black text-amber-500">{toFarsiNumber(i + 1)}.</span>
                    {t}
                  </li>
                ))}
              </ul>
            )}
            {Array.isArray(report.evidence_log) && report.evidence_log.length > 0 && (
              <details className="mt-4 rounded-2xl border border-amber-200/60 bg-white/60 p-4">
                <summary className="cursor-pointer text-[12px] font-black text-amber-900">لاگ خام شواهد (برای معلم)</summary>
                <div className="mt-3 max-h-72 space-y-2 overflow-auto">
                  {report.evidence_log.map((entry, i) => (
                    <div key={i} className="rounded-2xl border border-slate-100 bg-white p-3 text-[11px] leading-6 text-slate-600">
                      <p className="font-black text-slate-500">پاسخ {toFarsiNumber(i + 1)} — سؤال {toFarsiNumber(entry.question_id)}</p>
                      <p className="mt-0.5 line-clamp-2">{rawStudentAnswer(entry.response) || '— پاسخی ثبت نشده بود —'}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(entry.evidence ?? []).map((ev, j) => (
                          <Badge key={j} status={validBadgeStatus(ev.status)} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </SectionCard>
        )}
      </div>

      <p className="no-print pb-2 text-center text-[11px] text-slate-400">
        این گزارش شخصی است و فقط برای تو (و معلمت) قابل مشاهده است — هرگز مقایسه یا رتبه‌بندی نمی‌شود.
      </p>
    </div>
  )
}

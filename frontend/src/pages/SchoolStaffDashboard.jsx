import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  School,
  Users,
  Info,
  ClipboardEdit,
  ClipboardCheck,
  AlertTriangle,
  Loader2,
  ScrollText,
  ChevronLeft,
  RefreshCw,
  Search,
  Sparkles,
  Activity,
  TrendingUp,
  CalendarClock,
  ArrowUpRight,
  Layers,
  ListChecks,
  GraduationCap,
  PlusCircle,
  X,
  BarChart3,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Timer,
  Brain,
  Target,
  Trash2,
  Sigma,
  Atom,
  Compass,
  Microscope,
  FlaskConical,
  BookOpen,
  KeyRound,
  Lock,
  Radar,
  Lightbulb,
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronUp,
  Boxes,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import ExamBuilder from './ExamBuilder'
import CustomDropdown from '../components/CustomDropdown'
import MathText from '../components/MathText'
import PersianDateTimePicker from '../components/PersianDateTimePicker'
import {
  EXAM_FIELD_OPTIONS,
  EXAM_GRADE_OPTIONS,
  subjectOptionsFor,
  chapterOptionsFor,
  topicOptionsFor,
  cascadeSelection,
} from '../lib/curriculum/examCurriculum'
import { toFarsiNumber, subjectLabel, subjectFa, SUBJECT_OPTIONS } from '../utils/faNumbers'
import { masteryTierOf } from '../utils/masteryTier'
import client, { friendlyError } from '../api/client'
import { CognitiveRadarChart } from '../components/report/DimensionsSection'
import StudentCognitiveProfileModal from '../components/StudentCognitiveProfileModal'

// ── دادهٔ واقعی — GET /api/teacher/student-results (SQLite + خروجی موتور ECD) ──
// چهار سطح رنگیِ فهم‌یار + یک حالتِ خاکستری برای نبودِ شاهد:
//   🟢 تسلط کامل · 🟡 شهود پیشرو · 🟠 تفکر جزیره‌ای · 🔴 نیاز به بازسازی · ⚪ شواهد ناکافی
//
// بک‌اند فقط سه وضعیتِ «stable / growing / remedial» می‌دهد؛ «remedial»ِ بدونِ
// پرچمِ needs_teacher_review یعنی فهمِ تکه‌تکه (جزیره‌ای) و همان remedialِ
// پرچم‌دار یعنی نیاز به بازآموزیِ فوری. تفکیک در statusKey انجام می‌شود تا
// بجِ دانش‌آموز با واقعیتِ شواهد یکی بماند.
const COMPREHENSION = {
  stable: {
    label: 'تسلط کامل',
    chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    soft: 'text-emerald-700',
    score: 4,
  },
  growing: {
    label: 'شهود پیشرو',
    chip: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-amber-400',
    bar: 'bg-amber-400',
    soft: 'text-amber-700',
    score: 3,
  },
  island: {
    label: 'تفکر جزیره‌ای',
    chip: 'bg-orange-50 text-orange-800 ring-orange-200',
    dot: 'bg-orange-400',
    bar: 'bg-orange-400',
    soft: 'text-orange-700',
    score: 2,
  },
  remedial: {
    label: 'نیاز به بازسازی',
    chip: 'bg-rose-50 text-rose-800 ring-rose-200',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
    soft: 'text-rose-700',
    score: 1,
  },
  insufficient: {
    label: 'شواهد ناکافی',
    chip: 'bg-slate-100 text-slate-600 ring-slate-200',
    dot: 'bg-slate-400',
    bar: 'bg-slate-400',
    soft: 'text-slate-500',
    score: 0,
  },
}

const COMPREHENSION_ORDER = ['stable', 'growing', 'island', 'remedial', 'insufficient']

/** وضعیتِ نمایشیِ یک ردیف — تفکیکِ «جزیره‌ای» از «نیاز به بازسازی». */
const statusKey = (row) => {
  const raw = row?.comprehension
  if (raw === 'remedial') return row?.needs_teacher_review ? 'remedial' : 'island'
  return COMPREHENSION[raw] ? raw : 'insufficient'
}

const AVATAR_GRAD = [
  'from-emerald-400 to-teal-600',
  'from-cyan-400 to-sky-600',
  'from-violet-400 to-purple-600',
  'from-amber-400 to-orange-600',
  'from-rose-400 to-pink-600',
  'from-lime-400 to-emerald-600',
]

// تمِ رنگی و آیکونیِ هر درس — کارت‌های آزمون و فهم‌سنجیِ معلم را زنده و متمایز می‌کند
const SUBJECT_THEME = {
  math: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(79,70,229,0.55)]' },
  mathematics: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(79,70,229,0.55)]' },
  calculus: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(79,70,229,0.55)]' },
  geometry: { Icon: Compass, grad: 'from-blue-500 to-indigo-600', chip: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(37,99,235,0.55)]' },
  discrete: { Icon: Sigma, grad: 'from-violet-500 to-indigo-600', chip: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(139,92,246,0.55)]' },
  statistics: { Icon: Sigma, grad: 'from-sky-500 to-indigo-500', chip: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(14,165,233,0.55)]' },
  physics: { Icon: Atom, grad: 'from-sky-500 to-cyan-600', chip: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(2,132,199,0.55)]' },
  chemistry: { Icon: FlaskConical, grad: 'from-amber-500 to-orange-600', chip: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(217,119,6,0.55)]' },
  biology: { Icon: Microscope, grad: 'from-emerald-500 to-teal-600', chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(5,150,105,0.55)]' },
  experimental: { Icon: Microscope, grad: 'from-emerald-500 to-teal-600', chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(5,150,105,0.55)]' },
  literature: { Icon: BookOpen, grad: 'from-rose-500 to-pink-600', chip: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(225,29,72,0.55)]' },
  english: { Icon: BookOpen, grad: 'from-fuchsia-500 to-pink-600', chip: 'bg-fuchsia-50 text-fuchsia-700 ring-1 ring-fuchsia-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(192,38,211,0.55)]' },
  arabic: { Icon: BookOpen, grad: 'from-violet-500 to-purple-600', chip: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200', glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(124,58,237,0.55)]' },
}
const DEFAULT_SUBJECT_THEME = {
  Icon: ClipboardCheck,
  grad: 'from-emerald-500 to-teal-600',
  chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  glow: 'group-hover:shadow-[0_18px_40px_-16px_rgba(5,150,105,0.55)]',
}
const examTheme = (subject) => {
  const key = String(subject ?? '').toLowerCase().replace(/_/g, '-').split('-')[0]
  return SUBJECT_THEME[key] ?? DEFAULT_SUBJECT_THEME
}

/** حلقهٔ میانگین نمره — تصویرِ زندهٔ عملکرد کلاس در یک نگاه. */
function ScoreRing({ value, size = 54, track = 'stroke-sky-100', stroke = 'stroke-sky-500' }) {
  const has = typeof value === 'number' && Number.isFinite(value)
  const pct = has ? Math.max(0, Math.min(100, Math.round(value))) : 0
  const r = (size - 7) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (pct / 100) * circ
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="5" className={track} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className={`${stroke} transition-all duration-700`}
        />
      </svg>
      <span className="absolute text-[11px] font-black text-slate-700">
        {has ? toFarsiNumber(pct) : '—'}
      </span>
    </span>
  )
}

const fmtFaName = (full) => String(full || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('‌')

const faDate = (iso) => (iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : '—')

/** ``datetime-local`` یا ISO → ISO UTC برای ارسال به بک‌اند. */
const localToIso = (value) => {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const TIER_META = {
  stable: { label: 'تسلط کامل', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', bar: 'bg-emerald-500' },
  growing: { label: 'شهود پیشرو', chip: 'bg-amber-50 text-amber-800 ring-amber-200', bar: 'bg-amber-400' },
  island: { label: 'تفکر جزیره‌ای', chip: 'bg-orange-50 text-orange-800 ring-orange-200', bar: 'bg-orange-400' },
  isolated: { label: 'تفکر جزیره‌ای', chip: 'bg-orange-50 text-orange-800 ring-orange-200', bar: 'bg-orange-400' },
  remedial: { label: 'نیاز به بازسازی', chip: 'bg-rose-50 text-rose-800 ring-rose-200', bar: 'bg-rose-500' },
  insufficient: { label: 'شواهد ناکافی', chip: 'bg-slate-100 text-slate-600 ring-slate-200', bar: 'bg-slate-400' },
  MASTERED: { label: 'تسلط کامل', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', bar: 'bg-emerald-500' },
  PARTIAL_FRAGMENTED: { label: 'تکه‌تکه اما امیدبخش', chip: 'bg-amber-50 text-amber-800 ring-amber-200', bar: 'bg-amber-400' },
  ILLUSION_OF_COMPETENCE: { label: 'تست موفق، استدلال در حال رشد', chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200', bar: 'bg-indigo-400' },
  JARGON_DEPENDENT: { label: 'وابسته به اصطلاح', chip: 'bg-orange-50 text-orange-800 ring-orange-200', bar: 'bg-orange-400' },
  UNSTRUCTURED: { label: 'بی‌ساختار', chip: 'bg-rose-50 text-rose-800 ring-rose-200', bar: 'bg-rose-500' },
  // چهار سطحِ تشخیصیِ فاز ۴۹ — هم‌راستا با درصدِ کارنامه
  emerald: { label: 'تسلط مفهومی عمیق', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', bar: 'bg-emerald-500' },
  indigo: { label: 'درک مفهومی خوب و رو به رشد', chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200', bar: 'bg-indigo-400' },
  amber: { label: 'نیازمند تقویت و بازآموزی', chip: 'bg-amber-50 text-amber-800 ring-amber-200', bar: 'bg-amber-400' },
  rose: { label: 'دارای چالش‌های پایه‌ای', chip: 'bg-rose-50 text-rose-800 ring-rose-200', bar: 'bg-rose-500' },
}

const tierOf = (tier) => TIER_META[tier] ?? { label: 'ثبت نشده', chip: 'bg-slate-100 text-slate-500 ring-slate-200', bar: 'bg-slate-300' }

// ── فاز ۵۰: رنگ‌بندیِ پنج مرحلهٔ شناختی بر اساسِ درصد ──
//   ≥۷۵٪ زمردی (قوی) · ۵۰–۷۴٪ نیلی (خوب) · ۳۰–۴۹٪ کهربایی · <۳۰٪ سرخ (بحرانی)
const COG_TIER_META = {
  emerald: { label: 'قوی', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500', text: 'text-emerald-700' },
  indigo: { label: 'خوب', pill: 'bg-indigo-50 text-indigo-800 ring-indigo-200', dot: 'bg-indigo-500', bar: 'bg-indigo-500', text: 'text-indigo-700' },
  amber: { label: 'متوسط / نیازمند توجه', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-400', bar: 'bg-amber-400', text: 'text-amber-700' },
  rose: { label: 'بحرانی / پاشنه آشیل', pill: 'bg-rose-50 text-rose-800 ring-rose-200', dot: 'bg-rose-500', bar: 'bg-rose-500', text: 'text-rose-700' },
  nodata: { label: 'بدون داده', pill: 'bg-slate-100 text-slate-500 ring-slate-200', dot: 'bg-slate-300', bar: 'bg-slate-300', text: 'text-slate-400' },
}

const cogPct = (score) =>
  typeof score === 'number' && Number.isFinite(score) ? `${toFarsiNumber(Math.round(score))}٪` : '—'

// پیلِ خانهٔ نقشهٔ حرارتی — هم‌راستا با بازه‌های مشترکِ تسلط:
// ≥۷۰٪ سبز · ۴۵–۶۹٪ کهربایی · <۴۵٪ سرخ · خاکستری بدونِ داده
const cogCellPill = (score) => {
  const tier = masteryTierOf(score)
  if (!tier) return 'bg-slate-100 text-slate-400 ring-slate-200'
  if (tier.key === 'mastered' || tier.key === 'good') return 'bg-emerald-50 text-emerald-800 ring-emerald-200'
  if (tier.key === 'average') return 'bg-amber-50 text-amber-800 ring-amber-200'
  return 'bg-rose-50 text-rose-800 ring-rose-200'
}

const COG_STAGE_SHORT = ['مرحله ۱ (شهود)', 'مرحله ۲ (متغیر انحرافی)', 'مرحله ۳ (مرزها)', 'مرحله ۴ (مغالطه)', 'مرحله ۵ (مدل‌سازی)']

// ── ادغامِ تب‌ها: پنج بُعدِ فهم به زبانِ رسمیِ کارنامه (هم‌ارزِ پنج مرحلهٔ زنجیرهٔ تشخیصی) ──
// ترتیبِ نمایش با کارنامهٔ دانش‌آموز یکی است: شهود ← ساده‌سازی ← علت‌ومعلولی ← متغیر اصلی ← کالبدشکافیِ خطا.
const COG_DIMENSIONS = [
  { stage_key: 'stage1', title: 'شهود و درک تصویر کلان', radar: 'شهود' },
  { stage_key: 'stage5', title: 'ساده‌سازی و انتقال به زبان خودمانی', radar: 'ساده‌سازی' },
  { stage_key: 'stage3', title: 'پیش‌بینی علت و معلولی رفتار پدیده', radar: 'علت‌ومعلولی' },
  { stage_key: 'stage2', title: 'تشخیص متغیر اصلی از داده‌های فریبنده', radar: 'متغیر اصلی' },
  { stage_key: 'stage4', title: 'شناسایی خطا و کالبدشکافی استدلال', radar: 'کالبدشکافی خطا' },
]

// برچسبِ کالیبره‌شدهٔ هر بُعد — دقیقاً بر پایهٔ بازه‌های مشترکِ utils/masteryTier:
// ≥۸۵ عالی · ۷۰–۸۴ خوب · ۴۵–۶۹ متوسط · ۲۰–۴۴ ضعیف · <۲۰ عدمِ تسلط
const COG_DIM_TIER = {
  mastered: {
    label: 'عالی',
    bar: 'bg-emerald-500',
    chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    card: 'border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-white',
    score: 'text-emerald-700',
  },
  good: {
    label: 'خوب',
    bar: 'bg-indigo-500',
    chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
    card: 'border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-white',
    score: 'text-indigo-700',
  },
  average: {
    label: 'متوسط',
    bar: 'bg-amber-400',
    chip: 'bg-amber-50 text-amber-800 ring-amber-200',
    card: 'border-amber-200/80 bg-gradient-to-br from-amber-50/70 via-white to-white',
    score: 'text-amber-700',
  },
  weak: {
    label: 'ضعیف',
    bar: 'bg-orange-400',
    chip: 'bg-orange-50 text-orange-800 ring-orange-200',
    card: 'border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-white',
    score: 'text-orange-700',
  },
  basic: {
    label: 'عدم تسلط',
    bar: 'bg-rose-500',
    chip: 'bg-rose-50 text-rose-800 ring-rose-200',
    card: 'border-rose-200/80 bg-gradient-to-br from-rose-50/70 via-white to-white',
    score: 'text-rose-700',
  },
  none: {
    label: 'بدون داده',
    bar: 'bg-slate-300',
    chip: 'bg-slate-100 text-slate-500 ring-slate-200',
    card: 'border-slate-200 bg-slate-50/60',
    score: 'text-slate-400',
  },
}

const cogDimTier = (score) => masteryTierOf(score)?.key ?? 'none'

// گزینهٔ غنیِ «کلاس فعال»: نام مدرسه و کلاس، کد کلاس و تعداد دانش‌آموزان — بدونِ نامِ درس.
const renderClassroomOption = (opt) => (
  <span className="flex flex-col gap-1">
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] font-black text-slate-800">
        {opt.schoolName} - {opt.classroomName}
      </span>
      <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-black text-emerald-700 ring-1 ring-emerald-200">
        {toFarsiNumber(opt.studentCount)} دانش‌آموز
      </span>
    </span>
    {opt.joinCode && (
      <span className="text-[10px] font-bold text-slate-500">
        کد کلاس: <bdi className="font-mono tracking-widest text-emerald-700">{opt.joinCode}</bdi>
      </span>
    )}
  </span>
)

const fmtScore = (score) =>
  typeof score === 'number' ? `${toFarsiNumber(Math.round(score))} از ۱۰۰` : '—'

const TABS = [
  { key: 'students', label: 'کلاس‌ها و دانش‌آموزان', Icon: Users },
  { key: 'cognitive', label: 'کالبدشکافی و رادار شناختی', Icon: Radar },
  { key: 'assignments', label: 'تکالیف و فهم‌سنجی‌ها', Icon: ListChecks },
  { key: 'exams', label: 'آزمون‌های تستی و آنلاین', Icon: ClipboardCheck },
  { key: 'builder', label: 'طراحی آزمون', Icon: ClipboardEdit },
]

// گام‌های مودالِ تجویز فهم‌سنجی
const CREATE_STEPS = [
  { key: 1, label: 'مفهوم' },
  { key: 2, label: 'روش ساخت' },
  { key: 3, label: 'سؤال‌ها' },
  { key: 4, label: 'کلاس و تأیید' },
]

// سازگاری: بازگشت از کارنامه با state.tab === 'results' باید تبِ دانش‌آموزان را باز کند.
const normalizeTab = (value) => {
  if (value === 'results') return 'students'
  if (value === 'overview') return 'cognitive' // سازگاری: تبِ قدیمیِ «ادراک مفهومی» در «کالبدشکافی و رادار شناختی» ادغام شد.
  return TABS.some((t) => t.key === value) ? value : 'cognitive'
}

export default function SchoolStaffDashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [tab, setTab] = useState(() => normalizeTab(location.state?.tab))
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false)
  const [query, setQuery] = useState('')

  // ── کلاس‌های تخصیص‌یافته به این دبیر + کلاسِ فعال ──
  const [teacherClassrooms, setTeacherClassrooms] = useState(null)
  const [activeClassroomId, setActiveClassroomId] = useState('')
  const [roster, setRoster] = useState(null)

  // ── فاز ۵۰: ماتریسِ شناختیِ ۵ مرحله‌ای و نقشهٔ حرارتیِ کلاسِ فعال ──
  const [cognitive, setCognitive] = useState(null)
  const [cognitiveLoading, setCognitiveLoading] = useState(false)
  const [cognitiveError, setCognitiveError] = useState('')
  const [cogSortAsc, setCogSortAsc] = useState(true)
  // ── فاز ۵۰-ب: پروندهٔ شناختیِ تک‌دانش‌آموز (مودال با کلیک روی نام) ──
  const [profileRow, setProfileRow] = useState(null)

  // ── فهم‌سنجی‌های کلاسیِ معلم ──
  const [diags, setDiags] = useState(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagError, setDiagError] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  // ── مودالِ ۴ گامی: گام جاری + روش ساخت (هوش مصنوعی / بانک سؤال) ──
  const [createStep, setCreateStep] = useState(1)
  const [createMode, setCreateMode] = useState('ai')
  const [bankConcept, setBankConcept] = useState(null)
  const [bankDimensions, setBankDimensions] = useState([])
  const [bankLoading, setBankLoading] = useState(false)
  const [bankError, setBankError] = useState('')
  const [selectedBankIds, setSelectedBankIds] = useState([])
  const [openDims, setOpenDims] = useState({})
  const [targetClassId, setTargetClassId] = useState('')
  const [form, setForm] = useState({
    field: 'math',
    subject: 'geometry',
    grade: 11,
    chapter_id: '',
    topic_id: '',
    topic_title: '',
    title: '',
    all: true,
    student_ids: [],
  })
  const [resultsFor, setResultsFor] = useState(null)
  const [results, setResults] = useState(null)
  const [resultsLoading, setResultsLoading] = useState(false)
  const [resultsError, setResultsError] = useState('')

  // ── آزمون‌های تستی آنلاین ──
  const [exams, setExams] = useState(null)
  const [examLoading, setExamLoading] = useState(false)
  const [examError, setExamError] = useState('')
  const [showExamModal, setShowExamModal] = useState(false)
  const [examMode, setExamMode] = useState('ai')
  const [examForm, setExamForm] = useState({
    field: 'math',
    subject: 'geometry',
    grade: 11,
    chapter_id: '',
    topic_id: '',
    topic_title: '',
    title: '',
    duration: 30,
    count: 5,
    ai_ratio: 100,
    starts_at: '',
    ends_at: '',
  })

  // ── دروسِ مجازِ دبیر: از کلاس‌های تخصیص‌یافته + درسِ تخصصیِ پروفایل ──
  // دبیر فقط باید در درسِ تخصصیِ خودش آزمون/فهم‌سنجی بسازد؛ سایرِ نقش‌ها
  // محدودیتی ندارند.
  const teacherAllowedSubjects = useMemo(() => {
    const set = new Set()
    for (const classroom of teacherClassrooms || []) {
      for (const subject of classroom.subjects || [classroom.subject]) {
        const slug = String(subject ?? '').trim().toLowerCase()
        if (slug) set.add(slug)
      }
    }
    const profileSubject = String(user?.subject ?? '').trim().toLowerCase()
    if (profileSubject) set.add(profileSubject)
    return set
  }, [teacherClassrooms, user?.subject])

  // اگر دبیر فقط یک درس داشته باشد، انتخاب‌گرِ درس قفل می‌شود.
  const singleAllowedSubject =
    user?.role === 'teacher' && teacherAllowedSubjects.size === 1
      ? Array.from(teacherAllowedSubjects)[0]
      : null

  // گزینه‌های درس را به دروسِ مجازِ دبیر محدود می‌کند.
  const limitSubjects = useCallback(
    (options) => {
      if (user?.role !== 'teacher' || teacherAllowedSubjects.size === 0) return options
      const allowed = options.filter((option) =>
        teacherAllowedSubjects.has(String(option.value).toLowerCase()),
      )
      if (allowed.length > 0) return allowed
      // هیچ گزینه‌ای در این رشته/پایه مجاز نبود → از دروسِ مجازِ دبیر بساز
      // (برچسبِ رسمی از فهرستِ رسمی دروس، سپس مترجمِ عمومی، و در نهایت خودِ اسلاگ)
      return Array.from(teacherAllowedSubjects).map((slug) => ({
        value: slug,
        label:
          SUBJECT_OPTIONS.find((o) => o.value === String(slug).toLowerCase())?.label ||
          subjectFa(slug) ||
          slug,
      }))
    },
    [user?.role, teacherAllowedSubjects],
  )

  // درسِ فرم را در محدودهٔ دروسِ مجاز نگه می‌دارد (جلوگیری از بازنویسیِ cascade).
  const clampSubject = useCallback(
    (next) => {
      if (user?.role !== 'teacher' || teacherAllowedSubjects.size === 0) return next
      if (teacherAllowedSubjects.has(String(next.subject ?? '').toLowerCase())) return next
      return {
        ...next,
        subject: singleAllowedSubject ?? Array.from(teacherAllowedSubjects)[0],
      }
    },
    [user?.role, teacherAllowedSubjects, singleAllowedSubject],
  )

  // ── گزینه‌های آبشاری: رشته → پایه → درس → فصل → مبحث ──
  const diagSubjectOptions = useMemo(
    () => limitSubjects(subjectOptionsFor(form.field, form.grade)),
    [limitSubjects, form.field, form.grade],
  )
  const diagChapterOptions = useMemo(
    () => chapterOptionsFor(form.field, form.grade, form.subject),
    [form.field, form.grade, form.subject],
  )
  const diagTopicOptions = useMemo(
    () => topicOptionsFor(form.field, form.grade, form.subject, form.chapter_id),
    [form.field, form.grade, form.subject, form.chapter_id],
  )
  const examSubjectOptions = useMemo(
    () => limitSubjects(subjectOptionsFor(examForm.field, examForm.grade)),
    [limitSubjects, examForm.field, examForm.grade],
  )
  const examChapterOptions = useMemo(
    () => chapterOptionsFor(examForm.field, examForm.grade, examForm.subject),
    [examForm.field, examForm.grade, examForm.subject],
  )
  const examTopicOptions = useMemo(
    () => topicOptionsFor(examForm.field, examForm.grade, examForm.subject, examForm.chapter_id),
    [examForm.field, examForm.grade, examForm.subject, examForm.chapter_id],
  )

  // تغییرِ هر سطح، مقادیرِ نامعتبرِ سطوحِ پایین‌تر را ریست می‌کند.
  const patchForm = (patch) => setForm((f) => clampSubject({ ...f, ...cascadeSelection(f, patch) }))
  const patchExamForm = (patch) =>
    setExamForm((f) => clampSubject({ ...f, ...cascadeSelection(f, patch) }))

  const [draftQuestions, setDraftQuestions] = useState([])
  const [aiLoading, setAiLoading] = useState(false)
  const [examSaveError, setExamSaveError] = useState('')
  const [savingExam, setSavingExam] = useState(false)
  const [manualQ, setManualQ] = useState({ text: '', options: ['', '', '', ''], correct: 0 })
  const [openExam, setOpenExam] = useState(null)
  const [examSubs, setExamSubs] = useState(null)
  const [recs, setRecs] = useState(null)
  const [drawerLoading, setDrawerLoading] = useState(false)
  const [drawerError, setDrawerError] = useState('')
  const [prescribing, setPrescribing] = useState('')
  const [prescribeMsg, setPrescribeMsg] = useState('')

  const loadResults = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true)
    setError('')
    try {
      const { data } = await client.get('/api/teacher/student-results', {
        params: activeClassroomId ? { classroom_id: activeClassroomId } : undefined,
      })
      setRows(Array.isArray(data?.students) ? data.students : [])
      setSummary(data?.summary ?? null)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [activeClassroomId])

  useEffect(() => {
    loadResults()
  }, [loadResults])

  const loadDiagnostics = useCallback(async () => {
    setDiagLoading(true)
    setDiagError('')
    try {
      const { data } = await client.get('/api/teacher/diagnostics')
      setDiags(Array.isArray(data?.diagnostics) ? data.diagnostics : [])
    } catch (err) {
      setDiagError(friendlyError(err))
    } finally {
      setDiagLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'assignments' && diags === null) loadDiagnostics()
  }, [tab, diags, loadDiagnostics])

  const loadExams = useCallback(async () => {
    setExamLoading(true)
    setExamError('')
    try {
      const { data } = await client.get('/api/teacher/exams')
      setExams(Array.isArray(data?.exams) ? data.exams : [])
    } catch (err) {
      setExamError(friendlyError(err))
    } finally {
      setExamLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab === 'exams' && exams === null) loadExams()
  }, [tab, exams, loadExams])

  // ── کلاس‌های تخصیص‌یافته به این دبیر (چند مدرسه/چند کلاس) ──
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const { data } = await client.get('/api/teacher/classrooms')
        if (!alive) return
        const list = Array.isArray(data?.classrooms) ? data.classrooms : []
        setTeacherClassrooms(list)
        setActiveClassroomId((prev) =>
          prev && list.some((c) => String(c.classroom_id) === String(prev))
            ? prev
            : list[0]
              ? String(list[0].classroom_id)
              : '',
        )
      } catch {
        if (alive) setTeacherClassrooms([])
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  // ── دانش‌آموزانِ کلاسِ فعال؛ فقط برای فیلترِ سمتِ کلاینت ──
  useEffect(() => {
    if (!activeClassroomId) {
      setRoster(null)
      return undefined
    }
    let alive = true
    setRoster(null)
    ;(async () => {
      try {
        const { data } = await client.get(`/api/teacher/classrooms/${activeClassroomId}/students`)
        if (!alive) return
        setRoster(Array.isArray(data?.students) ? data.students.map((s) => s.id) : [])
      } catch {
        if (alive) setRoster([])
      }
    })()
    return () => {
      alive = false
    }
  }, [activeClassroomId])

  // ── فاز ۵۰: دریافتِ ماتریسِ شناختیِ کلاسِ فعال ──
  const loadCognitive = useCallback(async (classroomId) => {
    if (!classroomId) return
    setCognitiveLoading(true)
    setCognitiveError('')
    try {
      const { data } = await client.get(`/api/teacher/classrooms/${classroomId}/cognitive-matrix`)
      setCognitive(data ?? null)
    } catch (err) {
      setCognitiveError(friendlyError(err))
      setCognitive(null)
    } finally {
      setCognitiveLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'cognitive') return undefined
    setCognitive(null)
    loadCognitive(activeClassroomId)
    return undefined
  }, [tab, activeClassroomId, loadCognitive])

  const generateDraft = async () => {
    setExamSaveError('')
    if (!examForm.chapter_id) {
      setExamSaveError('فصل را از فهرست انتخاب کن.')
      return
    }
    if (!examForm.topic_id) {
      setExamSaveError('مبحث را از فهرست انتخاب کن.')
      return
    }
    setAiLoading(true)
    try {
      const { data } = await client.post(
        '/api/teacher/exams/generate-ai-draft',
        {
          subject: examForm.subject,
          grade: Number(examForm.grade),
          topic_id: examForm.topic_id,
          topic_title: examForm.topic_title,
          question_count: Number(examForm.count),
          ai_ratio: Number(examForm.ai_ratio),
        },
        { timeout: 180000 },
      )
      setDraftQuestions(Array.isArray(data?.questions) ? data.questions : [])
      if (!examForm.title.trim()) {
        setExamForm((f) => ({ ...f, title: `آزمون تستی ${f.topic_title.trim()}` }))
      }
    } catch (err) {
      setExamSaveError(friendlyError(err))
    } finally {
      setAiLoading(false)
    }
  }

  const addManualQuestion = () => {
    setExamSaveError('')
    const text = manualQ.text.trim()
    const options = manualQ.options.map((o) => o.trim())
    if (text.length < 5 || options.some((o) => !o)) {
      setExamSaveError('متن سؤال و هر چهار گزینه را کامل کن.')
      return
    }
    const traps = {}
    options.forEach((_, i) => {
      if (i !== Number(manualQ.correct)) {
        traps[String(i)] = {
          misconception_text: 'درکِ ناقصِ همین مبحث',
          topic_id: 'manual_gap',
          topic_title: examForm.topic_title.trim() || 'مبحث آزمون',
        }
      }
    })
    setDraftQuestions((list) => [
      ...list,
      {
        id: `q${list.length + 1}`,
        text,
        options,
        correct_option_index: Number(manualQ.correct),
        distractors_misconception: traps,
        source_tag: 'دستی معلم',
      },
    ])
    setManualQ({ text: '', options: ['', '', '', ''], correct: 0 })
  }

  const saveExam = async () => {
    setExamSaveError('')
    if (!examForm.title.trim() || draftQuestions.length === 0) {
      setExamSaveError('عنوان آزمون و حداقل یک سؤال لازم است.')
      return
    }
    setSavingExam(true)
    try {
      const startsAtIso = localToIso(examForm.starts_at)
      const endsAtIso = localToIso(examForm.ends_at)
      if (startsAtIso && endsAtIso && new Date(endsAtIso) <= new Date(startsAtIso)) {
        setExamSaveError('زمان پایان آزمون باید بعد از زمان شروع باشد.')
        setSavingExam(false)
        return
      }
      await client.post('/api/teacher/exams', {
        title: examForm.title.trim(),
        subject: examForm.subject,
        grade: Number(examForm.grade),
        duration_minutes: Number(examForm.duration),
        questions: draftQuestions,
        starts_at: startsAtIso,
        ends_at: endsAtIso,
      })
      setShowExamModal(false)
      setDraftQuestions([])
      setExamForm((f) => ({ ...f, title: '', chapter_id: '', topic_id: '', topic_title: '', starts_at: '', ends_at: '' }))
      await loadExams()
    } catch (err) {
      setExamSaveError(friendlyError(err))
    } finally {
      setSavingExam(false)
    }
  }

  const openExamDrawer = async (exam) => {
    setOpenExam(exam)
    setExamSubs(null)
    setRecs(null)
    setDrawerError('')
    setPrescribeMsg('')
    setDrawerLoading(true)
    try {
      const [subs, rec] = await Promise.all([
        client.get(`/api/teacher/exams/${exam.id}/submissions`),
        client.get(`/api/teacher/exams/${exam.id}/prescription-recommendations`),
      ])
      setExamSubs(subs.data)
      setRecs(rec.data)
    } catch (err) {
      setDrawerError(friendlyError(err))
    } finally {
      setDrawerLoading(false)
    }
  }

  const applyPrescription = async (rec) => {
    if (!openExam) return
    setPrescribing(rec.topic_id + rec.misconception_text)
    setPrescribeMsg('')
    setDrawerError('')
    try {
      const { data } = await client.post(
        `/api/teacher/exams/${openExam.id}/apply-prescription`,
        {
          topic_id: rec.topic_id || 'concept_gap',
          topic_title: rec.topic_title || 'بدفهمی شناسایی‌شده',
          student_ids: rec.affected_students.map((s) => s.student_id),
        },
        { timeout: 240000 },
      )
      setPrescribeMsg(`فهم‌سنجی ۵ مرحله‌ای ساخته شد و برای ${toFarsiNumber(data.assignment_count)} دانش‌آموز ارسال شد.`)
      setDiags(null)
    } catch (err) {
      setDrawerError(friendlyError(err))
    } finally {
      setPrescribing('')
    }
  }

  const openResults = async (diag) => {
    setResultsFor(diag)
    setResults(null)
    setResultsError('')
    setResultsLoading(true)
    try {
      const { data } = await client.get(`/api/teacher/diagnostics/${diag.id}/results`)
      setResults(data)
    } catch (err) {
      setResultsError(friendlyError(err))
    } finally {
      setResultsLoading(false)
    }
  }

  // ── مودالِ ۴ گامی: شمارشِ انتخاب‌های بانک به تفکیکِ بُعد + آمادگیِ نهایی ──
  const bankSelectedByDim = useMemo(() => {
    const map = {}
    for (const dim of bankDimensions) {
      const ids = new Set((dim.questions || []).map((q) => q.id))
      map[dim.index] = selectedBankIds.filter((id) => ids.has(id)).length
    }
    return map
  }, [bankDimensions, selectedBankIds])

  const bankReady = useMemo(
    () =>
      bankDimensions.length === 5 &&
      bankDimensions.every((dim) => (bankSelectedByDim[dim.index] || 0) === (dim.required || 2)),
    [bankDimensions, bankSelectedByDim],
  )

  const openCreateModal = () => {
    setCreateError('')
    setCreateStep(1)
    setCreateMode('ai')
    setBankConcept(null)
    setBankDimensions([])
    setBankError('')
    setBankLoading(false)
    setSelectedBankIds([])
    setOpenDims({})
    setTargetClassId(activeClassroomId || '')
    setForm((f) => clampSubject({ ...presetFromClassroom(f), all: true, student_ids: [] }))
    setShowCreate(true)
  }

  const loadBankQuestions = useCallback(async () => {
    const ref = String(form.topic_id || '').trim()
    if (!ref) return
    setBankLoading(true)
    setBankError('')
    setBankConcept(null)
    setBankDimensions([])
    setSelectedBankIds([])
    try {
      const { data } = await client.get(
        `/api/teacher/question-bank/by-concept/${encodeURIComponent(ref)}`,
      )
      setBankConcept(data?.concept ?? null)
      const dims = Array.isArray(data?.dimensions) ? data.dimensions : []
      setBankDimensions(dims)
      setOpenDims(Object.fromEntries(dims.map((dim) => [dim.index, true])))
    } catch (err) {
      setBankError(friendlyError(err))
    } finally {
      setBankLoading(false)
    }
  }, [form.topic_id])

  const toggleBankQuestion = (dim, questionId) => {
    setSelectedBankIds((prev) => {
      if (prev.includes(questionId)) return prev.filter((id) => id !== questionId)
      const ids = new Set((dim.questions || []).map((q) => q.id))
      const used = prev.filter((id) => ids.has(id)).length
      if (used >= (dim.required || 2)) return prev
      return [...prev, questionId]
    })
  }

  const goCreateStep = (next) => {
    setCreateError('')
    if (next > createStep) {
      if (createStep === 1 && !form.topic_id) {
        setCreateError('مبحث را از فهرست انتخاب کن.')
        return
      }
      if (createStep === 2 && createMode === 'bank') {
        const loadedTopic = bankConcept?.topic ? String(bankConcept.topic) : ''
        if (bankDimensions.length === 0 || (loadedTopic && loadedTopic !== String(form.topic_id))) {
          loadBankQuestions()
        }
      }
    }
    setCreateStep(Math.min(4, Math.max(1, next)))
  }

  const submitCreate = async () => {
    setCreateError('')
    if (!form.topic_id) {
      setCreateError('مبحث را از فهرست انتخاب کن.')
      return
    }
    const ids = form.all ? classRows.map((r) => r.student?.id).filter(Boolean) : form.student_ids
    if (!ids.length) {
      setCreateError('حداقل یک دانش‌آموز را انتخاب کن.')
      return
    }
    setCreating(true)
    try {
      await client.post(
        '/api/teacher/diagnostics/generate-and-assign',
        {
          subject: form.subject,
          grade: Number(form.grade),
          topic_id: form.topic_id,
          topic_title: form.topic_title,
          title: form.title.trim(),
          target_student_ids: ids,
        },
        { timeout: 240000 },
      )
      setShowCreate(false)
      setCreateStep(1)
      setForm((f) => ({ ...f, chapter_id: '', topic_id: '', topic_title: '', title: '', all: true, student_ids: [] }))
      await loadDiagnostics()
    } catch (err) {
      setCreateError(friendlyError(err))
    } finally {
      setCreating(false)
    }
  }

  // ساخت و انتشارِ فهم‌سنجی از سؤال‌های بانک — بدونِ فراخوانیِ هوش مصنوعی.
  const submitCreateFromBank = async () => {
    setCreateError('')
    if (!bankReady) {
      setCreateError('باید از هر بُعد دقیقاً ۲ سؤال (مجموعاً ۱۰ سؤال) انتخاب شود.')
      return
    }
    if (!targetClassId) {
      setCreateError('کلاسِ دریافت‌کننده را انتخاب کن.')
      return
    }
    setCreating(true)
    try {
      await client.post('/api/teacher/diagnostics/from-bank', {
        classroom_id: String(targetClassId),
        question_ids: selectedBankIds,
        title: form.title.trim(),
      })
      setShowCreate(false)
      setCreateStep(1)
      setSelectedBankIds([])
      setBankDimensions([])
      setForm((f) => ({ ...f, chapter_id: '', topic_id: '', topic_title: '', title: '', all: true, student_ids: [] }))
      await loadDiagnostics()
    } catch (err) {
      setCreateError(friendlyError(err))
    } finally {
      setCreating(false)
    }
  }

  // ── کلاسِ فعال و برشِ داده‌ها به همان کلاس ──
  const activeClassroom = useMemo(
    () => (teacherClassrooms || []).find((c) => String(c.classroom_id) === String(activeClassroomId)) || null,
    [teacherClassrooms, activeClassroomId],
  )

  // دبیری که هنوز به هیچ کلاسی متصل نیست → صفر دانش‌آموز و صفر آمار.
  // (فقط نقشِ دبیر؛ سایرِ نقش‌های ستادی رفتارِ گستردهٔ خود را حفظ می‌کنند.)
  const hasNoClassrooms =
    user?.role === 'teacher' && teacherClassrooms !== null && teacherClassrooms.length === 0

  // پیش‌انتخابِ رشته/پایه/درس از کلاسِ فعال هنگام ساخت فهم‌سنجی یا آزمون.
  const presetFromClassroom = useCallback(
    (base) =>
      activeClassroom
        ? {
            ...base,
            field: activeClassroom.major === 'empirical' ? 'tajrobi' : 'math',
            grade: Number(activeClassroom.grade) || base.grade,
            subject: activeClassroom.subject || base.subject,
            chapter_id: '',
            topic_id: '',
            topic_title: '',
          }
        : base,
    [activeClassroom],
  )

  // یکتا‌سازی بر اساس شناسهٔ کلاس: هر کلاسِ فیزیکی فقط یک بار در فهرست می‌آید،
  // حتی اگر دبیر در چند درسِ همان کلاس تخصیص داشته باشد.
  const classroomOptions = useMemo(() => {
    const seen = new Set()
    const rows = []
    for (const c of teacherClassrooms || []) {
      const key = String(c.classroom_id)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
        value: key,
        label: `${c.school_name} - ${c.classroom_name}`,
        // فیلدهای غنی برای نمایشِ چندخطی در منوی «کلاس فعال».
        classroomName: c.classroom_name,
        schoolName: c.school_name,
        joinCode: c.join_code || '',
        studentCount: Number(c.student_count ?? 0),
      })
    }
    return rows
  }, [teacherClassrooms])

  // اگر کلاسی فعال باشد، فقط دانش‌آموزانِ همان کلاس دیده می‌شوند.
  // دبیرِ بدونِ کلاس هیچ دانش‌آموزی نمی‌بیند (نه بازگشت به فهرستِ کل).
  const classRows = useMemo(() => {
    if (hasNoClassrooms) return []
    if (!activeClassroom) return rows
    const allowed = new Set((roster || []).map((id) => String(id)))
    return rows.filter((r) => allowed.has(String(r.student?.id)))
  }, [hasNoClassrooms, activeClassroom, roster, rows])

  const classDiags = useMemo(() => {
    if (!activeClassroom || diags === null) return diags
    return diags.filter(
      (d) => d.subject === activeClassroom.subject && Number(d.grade) === Number(activeClassroom.grade),
    )
  }, [activeClassroom, diags])

  const classExams = useMemo(() => {
    if (!activeClassroom || exams === null) return exams
    return exams.filter(
      (e) => e.subject === activeClassroom.subject && Number(e.grade) === Number(activeClassroom.grade),
    )
  }, [activeClassroom, exams])

  // ── فاز ۵۰: ردیف‌های نقشهٔ حرارتی و ردیف‌های طیفِ ۵ مرحله‌ای ──
  const cognitiveRows = useMemo(() => {
    const list = Array.isArray(cognitive?.students) ? [...cognitive.students] : []
    list.sort((a, b) => {
      const av = typeof a.overall_score === 'number' ? a.overall_score : Infinity
      const bv = typeof b.overall_score === 'number' ? b.overall_score : Infinity
      return cogSortAsc ? av - bv : bv - av
    })
    return list
  }, [cognitive, cogSortAsc])

  const cognitiveStages = useMemo(() => {
    const stages = Array.isArray(cognitive?.stages) ? cognitive.stages : []
    return stages.map((s) => ({
      ...s,
      score: typeof cognitive?.stage_averages?.[s.stage_key] === 'number' ? cognitive.stage_averages[s.stage_key] : 0,
    }))
  }, [cognitive])

  // پنج بُعدِ فهم در ترتیبِ کارنامه — میانگینِ کلاس از ماتریسِ شناختی؛ بدونِ داده = بدونِ عدد.
  const cognitiveDimensions = useMemo(() => {
    const byKey = new Map(cognitiveStages.map((s) => [s.stage_key, s]))
    return COG_DIMENSIONS.map((d) => {
      const raw = byKey.get(d.stage_key)?.score
      return { ...d, score: cognitive?.has_data && typeof raw === 'number' ? raw : null }
    })
  }, [cognitiveStages, cognitive])

  const classStudentCount = useMemo(
    () => new Set(classRows.map((r) => r.student?.id).filter(Boolean)).size,
    [classRows],
  )

  const studentTotal = hasNoClassrooms
    ? 0
    : activeClassroom
      ? classStudentCount
      : summary
        ? summary.students_total
        : classStudentCount

  const reviewCount = classRows.filter((r) => ['island', 'remedial'].includes(statusKey(r))).length

  const distribution = useMemo(() => {
    const counts = { stable: 0, growing: 0, island: 0, remedial: 0, insufficient: 0 }
    classRows.forEach((r) => {
      counts[statusKey(r)] += 1
    })
    const total = classRows.length || 1
    return COMPREHENSION_ORDER.map((key) => ({
      key,
      count: counts[key],
      pct: Math.round((counts[key] / total) * 100),
    }))
  }, [classRows])

  // میانگینِ عمقِ درک کلاس — فقط دانش‌آموزانی که آزمونِ ثبت‌شده دارند
  const depth = useMemo(() => {
    const withExam = classRows.filter((r) => r.last_session_id)
    if (!withExam.length) return { key: 'insufficient', label: 'بدون داده', score: 0 }
    const avg =
      withExam.reduce((sum, r) => sum + (COMPREHENSION[statusKey(r)] ?? COMPREHENSION.insufficient).score, 0) /
      withExam.length
    const key =
      avg >= 3.5 ? 'stable' : avg >= 2.5 ? 'growing' : avg >= 1.5 ? 'island' : avg >= 0.75 ? 'remedial' : 'insufficient'
    return { key, label: COMPREHENSION[key].label, score: avg }
  }, [classRows])

  const recent = useMemo(
    () =>
      classRows
        .filter((r) => r.last_session_id)
        .sort((a, b) => String(b.exam_date ?? '').localeCompare(String(a.exam_date ?? '')))
        .slice(0, 6),
    [classRows],
  )

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return classRows.filter((r) => {
      if (needsReviewOnly && !['island', 'remedial'].includes(statusKey(r))) return false
      if (!needle) return true
      const haystack = [r.student?.full_name, r.student?.username, r.concept_name, subjectLabel(r)]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [classRows, needsReviewOnly, query])

  const roleLabel =
    user?.role === 'admin' || user?.role === 'school_admin'
      ? 'مدیر مدرسه'
      : user?.role === 'school_staff'
        ? 'کادر مدرسه'
        : 'دبیر'
  const displayName = user?.full_name?.trim() || user?.username || 'همکار'

  const stats = [
    {
      key: 'students',
      Icon: Users,
      value: studentTotal,
      label: 'دانش‌آموز فعال',
      hint: summary && !activeClassroom ? `${toFarsiNumber(summary.stable_count)} با تسلط پایدار` : 'در حال بارگذاری',
      grad: 'from-emerald-500 to-teal-600',
    },
    {
      key: 'sessions',
      Icon: ClipboardCheck,
      value: hasNoClassrooms ? 0 : summary ? summary.sessions_completed_total : 0,
      label: 'فهم‌سنجی انجام‌شده',
      hint: hasNoClassrooms
        ? 'بدون کلاسِ تخصیص‌یافته'
        : summary
          ? `${toFarsiNumber(summary.reports_last_30_days)} مورد در ۳۰ روز اخیر`
          : 'در حال بارگذاری',
      grad: 'from-sky-500 to-cyan-600',
    },
    {
      key: 'depth',
      Icon: TrendingUp,
      value: loading ? '…' : depth.label,
      label: 'میانگین عمق درک کلاس',
      hint: loading ? '' : 'بر پایهٔ چهار سطح رنگی',
      grad: 'from-violet-500 to-purple-600',
      accent: true,
    },
    {
      key: 'alerts',
      Icon: AlertTriangle,
      value: reviewCount,
      label: 'هشدار بدفهمی شناسایی‌شده',
      hint: 'دانش‌آموز نیازمند بازآموزی',
      grad: 'from-rose-500 to-orange-500',
    },
  ]

  // ترکیبِ منبعِ سؤال در آزمون آنلاین — اسلایدر گسسته بر مبنای «تعداد سؤال»:
  // همیشه عددِ صحیح تولید می‌شود و هیچ درصد/تعدادِ اعشاری‌ای نمایش داده نمی‌شود.
  const examTotalQuestions = Math.max(1, Math.trunc(Number(examForm.count) || 1))
  const examAiCount = Math.min(
    examTotalQuestions,
    Math.max(0, Math.round((examTotalQuestions * Number(examForm.ai_ratio)) / 100)),
  )
  const examBankCount = examTotalQuestions - examAiCount

  return (
    <div className="animate-fade-up space-y-5">
      {/* ══════════ Hero ══════════ */}
      <header className="relative overflow-hidden rounded-4xl bg-gradient-to-bl from-emerald-600 via-emerald-700 to-teal-900 px-6 py-7 text-white shadow-lift sm:px-8">
        <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 animate-breathe rounded-full bg-emerald-300/25 blur-3xl" />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-28 right-8 h-64 w-64 animate-breathe rounded-full bg-cyan-300/20 blur-3xl"
          style={{ animationDelay: '1.2s' }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.13]"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.95) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
          }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[10px] font-black ring-1 ring-white/25 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" /> پنل {roleLabel}
            </span>
            <h1 className="mt-3 text-2xl font-black leading-9 sm:text-[28px]">سلام، {displayName} 👋</h1>
            <p className="mt-1.5 max-w-xl text-[12px] font-medium leading-6 text-emerald-50/90">
              تصویرِ زندهٔ فهمِ کلاس را این‌جا ببین؛ هر کارت فقط شواهدِ کیفی نشان می‌دهد — بدون نمره، درصد یا رتبه.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-black ring-1 ring-white/15">
                <Users className="h-3.5 w-3.5" />
                {toFarsiNumber(studentTotal)} دانش‌آموز
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-300/20 px-3 py-1 text-[10px] font-black text-amber-50 ring-1 ring-amber-200/30">
                <AlertTriangle className="h-3.5 w-3.5" />
                {toFarsiNumber(reviewCount)} نیازمند بازآموزی
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadResults(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-white/15 px-4 py-2.5 text-[12px] font-black ring-1 ring-white/20 backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/25 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> به‌روزرسانی
            </button>
            <button
              type="button"
              onClick={() => setTab('students')}
              className="group/nav inline-flex items-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-[12px] font-black text-emerald-800 shadow-card transition hover:-translate-y-0.5 hover:bg-emerald-50"
            >
              <Users className="h-4 w-4" /> نتایج دانش‌آموزان
              <ChevronLeft className="h-4 w-4 transition-transform group-hover/nav:-translate-x-1" />
            </button>
          </div>
        </div>

        {error && (
          <p
            className="relative mt-4 rounded-2xl bg-rose-500/20 px-4 py-2.5 text-[11px] font-bold leading-6 text-white ring-1 ring-white/20"
            role="alert"
          >
            {error}
          </p>
        )}
      </header>

      {/* ══════════ نوارِ کلاسِ فعال (چند مدرسه / چند کلاس) ══════════ */}
      {teacherClassrooms !== null &&
        (teacherClassrooms.length === 0 ? (
          <section
            className="flex flex-wrap items-start gap-3 rounded-3xl border border-amber-200 bg-amber-50/70 px-5 py-4 text-amber-900 shadow-soft"
            role="status"
          >
            <span className="rounded-2xl bg-amber-100 p-2 text-amber-700 ring-1 ring-amber-200">
              <Info className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[12px] font-black">کلاسی به شما تخصیص نیافته است</p>
              <p className="mt-0.5 text-[11px] font-medium leading-6 text-amber-800/90">
                شما هنوز به کلاسی تخصیص داده نشده‌اید. از مدیر مدرسه بخواهید شما را به کلاس اضافه کند یا خودتان به
                عنوان مدیر، مدرسه‌تان را ثبت کنید.
              </p>
            </div>
          </section>
        ) : (
          <section
            className="relative z-30 rounded-3xl border border-emerald-200/80 bg-gradient-to-l from-white via-white to-emerald-50/60 px-4 py-3 shadow-soft"
            aria-label="انتخاب کلاس فعال"
          >
            <span
              aria-hidden
              className="absolute inset-y-0 right-0 w-1.5 rounded-r-3xl bg-gradient-to-b from-emerald-500 to-teal-600"
            />
            <div className="flex flex-wrap items-center gap-3 pr-2">
              <span className="inline-flex items-center gap-2 text-[12px] font-black text-emerald-900">
                <span className="grid h-9 w-9 place-items-center rounded-2xl bg-emerald-600 text-white shadow-card">
                  <School className="h-[18px] w-[18px]" strokeWidth={1.9} />
                </span>
                کلاس فعال:
              </span>
              <CustomDropdown
                value={activeClassroomId}
                onChange={(v) => setActiveClassroomId(String(v))}
                options={classroomOptions}
                ariaLabel="کلاس فعال"
                compact
                renderOption={renderClassroomOption}
                className="min-w-[240px] flex-1 sm:max-w-md"
                menuClassName="right-0 left-0 z-50 mt-2 divide-y divide-slate-100 shadow-2xl"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-black text-emerald-800 ring-1 ring-emerald-200">
                  <Users className="h-3.5 w-3.5" />
                  {toFarsiNumber(classStudentCount)} دانش‌آموز
                </span>
                {activeClassroom?.join_code && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                    <KeyRound className="h-3.5 w-3.5" /> کد کلاس:{' '}
                    <bdi className="font-mono tracking-[0.2em] text-emerald-700">{activeClassroom.join_code}</bdi>
                  </span>
                )}
              </div>
            </div>
          </section>
        ))}

      {/* ══════════ چهار کارت آمار کلیدی ══════════ */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="آمار کلیدی کلاس">
        {stats.map(({ key, Icon, value, label, hint, grad, accent }) => (
          <div
            key={key}
            className="group relative overflow-hidden rounded-3xl border border-slate-200/70 bg-white p-4 shadow-panel transition duration-300 hover:-translate-y-1 hover:border-emerald-200 hover:shadow-lift"
          >
            <span aria-hidden className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-l ${grad}`} />
            <span
              aria-hidden
              className={`pointer-events-none absolute -left-10 -top-12 h-28 w-28 rounded-full bg-gradient-to-br ${grad} opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-20`}
            />
            <div className="relative flex items-center justify-between">
              <span className={`inline-flex rounded-2xl bg-gradient-to-br ${grad} p-2.5 text-white shadow-card transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3`}>
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </span>
              {accent && (
                <span className={`h-2 w-2 rounded-full ${COMPREHENSION[depth.key]?.dot ?? 'bg-slate-300'}`} aria-hidden />
              )}
            </div>
            <p
              className={`mt-3 text-[17px] font-black leading-7 ${
                accent ? COMPREHENSION[depth.key]?.soft ?? 'text-slate-800' : 'text-slate-800'
              }`}
            >
              {typeof value === 'number' ? toFarsiNumber(value) : value}
            </p>
            <p className="mt-0.5 text-[11px] font-black text-slate-600">{label}</p>
            <p className="mt-0.5 text-[10px] font-medium leading-5 text-slate-400">{hint}</p>
            {accent && (
              <div className="mt-2 flex gap-1" aria-hidden>
                {[1, 2, 3, 4].map((n) => (
                  <span
                    key={n}
                    className={`h-1.5 flex-1 rounded-full ${
                      depth.score >= n ? COMPREHENSION[depth.key]?.bar ?? 'bg-slate-300' : 'bg-slate-100'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        ))}
      </section>

      {/* ══════════ تب‌ها ══════════ */}
      <div
        className="flex gap-1.5 overflow-x-auto rounded-3xl border border-slate-200/70 bg-white p-1.5 shadow-soft"
        role="tablist"
        aria-label="بخش‌های پنل کادر مدرسه"
      >
        {TABS.map(({ key, label, Icon }) => {
          const active = tab === key
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              className={`flex flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 py-2.5 text-[12px] font-black transition-all duration-200 ${
                active
                  ? 'bg-gradient-to-l from-emerald-600 to-teal-700 text-white shadow-lift'
                  : 'text-slate-500 hover:-translate-y-0.5 hover:bg-emerald-50/70 hover:text-emerald-800'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={active ? 2.2 : 1.8} />
              {label}
            </button>
          )
        })}
      </div>




      {/* ══════════ تب ۲: کلاس‌ها و دانش‌آموزان ══════════ */}
      {tab === 'students' && (
        <section className="overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <GraduationCap className="h-5 w-5 text-emerald-700" />
              <div>
                <h2 className="text-[13px] font-black text-slate-800">کلاس‌ها و دانش‌آموزان</h2>
                <p className="text-[10px] font-medium text-slate-400">وضعیت کیفیِ آخرین آزمون هر دانش‌آموز</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="جست‌وجوی نام یا مبحث…"
                  aria-label="جست‌وجوی دانش‌آموز"
                  className="h-9 w-48 rounded-full border border-slate-200 bg-white pr-9 pl-3 text-[11px] font-bold text-slate-700 outline-none transition placeholder:font-medium placeholder:text-slate-400 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <button
                type="button"
                onClick={() => setNeedsReviewOnly((v) => !v)}
                aria-pressed={needsReviewOnly}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-black ring-1 transition ${
                  needsReviewOnly
                    ? 'bg-amber-100 text-amber-900 ring-amber-300 shadow-soft'
                    : 'bg-white text-amber-800 ring-amber-200 hover:bg-amber-50'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                فقط نیازمند بازآموزی
                <span className="rounded-full bg-amber-600/90 px-1.5 text-[9px] font-black text-white">
                  {toFarsiNumber(reviewCount)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => loadResults(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold text-slate-500 transition hover:border-emerald-200 hover:text-emerald-700 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> به‌روزرسانی
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
              <p className="text-[12px] font-bold text-slate-500">در حال دریافت نتایج واقعی از دیتابیس…</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <AlertTriangle className="h-8 w-8 text-amber-500" />
              <p className="max-w-md text-[12px] font-bold leading-6 text-amber-900">{error}</p>
              <button
                type="button"
                onClick={() => loadResults()}
                className="rounded-2xl border border-emerald-200 px-5 py-2 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-50"
              >
                تلاش دوباره
              </button>
            </div>
          ) : classRows.length === 0 ? (
            hasNoClassrooms ? (
              <div className="flex flex-col items-center gap-2 px-5 py-14 text-center">
                <span className="rounded-2xl bg-slate-100 p-3 text-slate-400 ring-1 ring-slate-200">
                  <Users className="h-7 w-7" />
                </span>
                <p className="text-[13px] font-black text-slate-700">هنوز دانش‌آموزی برای نمایش وجود ندارد</p>
                <p className="max-w-md text-[12px] font-bold leading-6 text-slate-500">
                  شما به هیچ کلاسی متصل نیستید. از مدیر مدرسه بخواهید با وارد کردن نام کاربری شما در بخش تخصیص دبیران، شما را به کلاس اضافه کند.
                </p>
              </div>
            ) : (
              <p className="px-5 py-14 text-center text-[12px] font-bold text-slate-400">
                هنوز دانش‌آموزی برای نمایش وجود ندارد
              </p>
            )
          ) : visibleRows.length === 0 ? (
            <p className="px-5 py-14 text-center text-[12px] font-bold text-slate-500">
              {query ? 'نتیجه‌ای برای این جست‌وجو پیدا نشد.' : 'دانش‌آموزی با این فیلتر نیست.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-right">
                <thead>
                  <tr className="bg-slate-50/80 text-[10px] font-black text-slate-400">
                    <th className="px-6 py-3 font-black">دانش‌آموز</th>
                    <th className="px-6 py-3 font-black">درس · مبحث</th>
                    <th className="px-6 py-3 font-black">آخرین آزمون</th>
                    <th className="px-6 py-3 font-black">وضعیت درک</th>
                    <th className="px-6 py-3 text-left font-black">کارنامه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row, i) => {
                    const meta = COMPREHENSION[statusKey(row)]
                    const fullName = row.student?.full_name?.trim() || row.student?.username || '—'
                    return (
                      <tr key={row.student?.id ?? i} className="group transition-colors hover:bg-emerald-50/30">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-bl text-[11px] font-black text-white ${
                                AVATAR_GRAD[i % AVATAR_GRAD.length]
                              }`}
                            >
                              {fmtFaName(fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-black text-slate-800">{fullName}</p>
                              <p className="text-[10px] font-medium text-slate-400">
                                {row.grade ? `پایهٔ ${toFarsiNumber(row.grade)}` : 'پایهٔ —'}
                                {row.student?.major ? ` · ${row.student.major}` : ''} ·{' '}
                                {toFarsiNumber(row.completed_exams)} آزمون
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <p className="text-[12px] font-black text-slate-700">
                            {row.subject ? subjectLabel(row) : '—'}
                          </p>
                          <p
                            className="max-w-[16rem] truncate text-[10px] font-medium text-slate-400"
                            title={row.concept_name ?? ''}
                          >
                            {row.concept_name ?? 'هنوز آزمونی ثبت نشده'}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-[11px] font-medium text-slate-500">
                          {faDate(row.exam_date)}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[10px] font-black ring-1 ${meta.chip}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} /> {meta.label}
                          </span>
                          {row.needs_teacher_review && (
                            <span className="mt-1.5 flex items-center gap-1 text-[9px] font-black text-amber-700">
                              <AlertTriangle className="h-3 w-3" /> نیازمند نگاه معلم
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-left">
                          {row.last_session_id ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/staff/report/${row.student.id}/${row.last_session_id}`)}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3.5 py-2 text-[10px] font-black text-white shadow-card transition hover:bg-emerald-800 hover:shadow-lift"
                            >
                              <ScrollText className="h-3.5 w-3.5" />
                              مشاهدهٔ کارنامه
                              <ChevronLeft className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="inline-flex items-center whitespace-nowrap rounded-xl border border-slate-100 px-3 py-2 text-[10px] font-bold text-slate-300">
                              کارنامه‌ای ثبت نشده
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 px-6 py-3">
            {COMPREHENSION_ORDER.filter((k) => k !== 'insufficient').map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-500">
                <span className={`h-2 w-2 rounded-full ${COMPREHENSION[k].dot}`} /> {COMPREHENSION[k].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-400">
              <span className="h-2 w-2 rounded-full bg-slate-300" /> شواهد ناکافی
            </span>
          </div>

          <div className="border-t border-slate-100 px-6 py-3">
            <p className="text-[10px] font-medium leading-5 text-slate-400">
              این جدول فقط وضعیت کیفیِ فهم را نشان می‌دهد؛ هیچ نمره، درصد یا رتبه‌ای نمایش داده نمی‌شود.
              «مشاهدهٔ کارنامه» همان کارنامهٔ تحلیلی کامل ۱۰ سؤالی است.
            </p>
          </div>
        </section>
      )}

      {/* ══════════ تب ۳: رادار شناختی و نقشهٔ حرارتیِ کلاس ══════════ */}
      {tab === 'cognitive' && (
        <div className="space-y-4">
          {cognitiveError && (
            <p className="rounded-2xl bg-rose-50 px-4 py-3 text-[11px] font-bold text-rose-900 ring-1 ring-rose-200" role="alert">
              {cognitiveError}
            </p>
          )}

          {cognitiveLoading || (cognitive === null && !cognitiveError) ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[12px] font-bold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" /> در حال محاسبهٔ ماتریسِ شناختیِ کلاس…
            </div>
          ) : !activeClassroomId ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white/60 px-5 py-14 text-center">
              <Radar className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-[12px] font-black text-slate-600">هنوز کلاسی فعال نیست</p>
              <p className="mt-1 text-[10.5px] font-medium text-slate-400">
                پس از تخصیص کلاس توسط مدیر مدرسه، رادار شناختی همین‌جا ساخته می‌شود.
              </p>
            </div>
          ) : cognitive ? (
            <>
              {/* (A) کارتِ بینشِ کلاس: پاشنهٔ آشیل + توصیهٔ تدریس */}
              <section
                className="relative overflow-hidden rounded-3xl border border-emerald-200/70 bg-gradient-to-l from-indigo-50/70 via-white to-emerald-50/80 p-5 shadow-soft"
                aria-label="بینشِ شناختیِ کلاس"
              >
                <span aria-hidden className="absolute inset-y-0 right-0 w-1.5 bg-gradient-to-b from-indigo-500 to-emerald-500" />
                <div className="flex flex-wrap items-center justify-between gap-3 pr-1">
                  <div className="flex items-center gap-3">
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-indigo-600 to-emerald-600 text-white shadow-card">
                      <Radar className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <div>
                      <h2 className="text-[13px] font-black text-slate-800">رادار شناختی و نقشهٔ حرارتی کلاس</h2>
                      <p className="text-[10px] font-medium text-slate-400">
                        {cognitive.classroom?.name || activeClassroom?.classroom_name || 'کلاس فعال'}
                        {cognitive.school_name ? ` · ${cognitive.school_name}` : ''} ·{' '}
                        {toFarsiNumber(cognitive.student_count ?? 0)} دانش‌آموز
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black ring-1 ${
                      cognitive.has_data
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : 'bg-slate-100 text-slate-500 ring-slate-200'
                    }`}
                  >
                    <Activity className="h-3.5 w-3.5" />
                    {cognitive.has_data ? 'تحلیلِ آماده است' : 'بدون دادهٔ فهم‌سنجی'}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-emerald-200/80 bg-white/85 p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-black text-emerald-700">
                      <Target className="h-3.5 w-3.5" /> پاشنهٔ آشیل کلاس
                    </p>
                    {cognitive.has_data ? (
                      <>
                        <p className="mt-1.5 text-[13px] font-black text-slate-800">
                          🎯 پاشنه آشیل کلاس: {cognitive.weakest_stage?.title} با میانگین{' '}
                          {cogPct(cognitive.weakest_stage?.score)}
                        </p>
                        <p className="mt-1 text-[10px] font-medium text-slate-500">
                          قوی‌ترین مرحله: {cognitive.strongest_stage?.title} ({cogPct(cognitive.strongest_stage?.score)})
                        </p>
                      </>
                    ) : (
                      <p className="mt-1.5 text-[12px] font-bold leading-6 text-slate-500">
                        هنوز داده‌ای برای تعیینِ پاشنهٔ آشیل وجود ندارد.
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/60 p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-black text-indigo-700">
                      <Lightbulb className="h-3.5 w-3.5" /> توصیهٔ تدریس
                    </p>
                    <p className="mt-1.5 text-[11.5px] font-bold leading-6 text-slate-700">
                      💡 توصیه برای جلسه آینده تدریس: {cognitive.teaching_recommendation}
                    </p>
                  </div>
                </div>
              </section>

              {/* (B) کالبدشکافی و رادار شناختی — باکسِ یکپارچهٔ دو ستونه (رادار + ابعادِ پنج‌گانهٔ فهم) */}
              <section className="card p-5" aria-label="کالبدشکافی و رادار شناختی کلاس">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <h2 className="flex items-center gap-2 text-[13px] font-black text-slate-800">
                    <Radar className="h-[18px] w-[18px] text-indigo-600" /> کالبدشکافی و رادار شناختی کلاس
                  </h2>
                  <span className="chip bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200">
                    میانگینِ کلاس
                  </span>
                </div>
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                  {/* ستونِ رادار شناختی — نمودارِ ۵ضلعی + میانگینِ توازن */}
                  <div className="lg:col-span-5">
                    <CognitiveRadarChart
                      accent="indigo"
                      items={cognitiveDimensions.map((d) => ({ title: d.radar, score: d.score }))}
                    />
                  </div>
                  {/* ستونِ وضعیتِ ابعادِ پنج‌گانهٔ فهم */}
                  <div className="lg:col-span-7">
                    <div className="space-y-3">
                      {cognitiveDimensions.map((d, i) => {
                        const tier = COG_DIM_TIER[cogDimTier(d.score)]
                        return (
                          <article key={d.stage_key} className={`rounded-2xl border p-4 ${tier.card}`}>
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="min-w-0 text-[12.5px] font-black leading-6 text-slate-800">
                                <span
                                  className={`ml-1.5 inline-grid h-5 w-5 translate-y-0.5 place-items-center rounded-lg text-[9px] text-white ${tier.bar}`}
                                >
                                  {toFarsiNumber(i + 1)}
                                </span>
                                {d.title}
                              </h4>
                              <span
                                className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[10.5px] font-black ring-1 ${tier.chip}`}
                              >
                                {tier.label}
                              </span>
                            </div>
                            <div className="mt-3">
                              <div className="mb-1.5 flex items-baseline justify-between">
                                <span className="text-[10px] font-bold text-slate-400">میانگینِ کلاس در این بُعد</span>
                                <span className={`text-[11px] font-black tabular-nums ${tier.score}`}>
                                  {cogPct(d.score)}
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/70">
                                <div
                                  className={`h-full rounded-full transition-all duration-700 ${tier.bar}`}
                                  style={{ width: `${Math.max(0, Math.min(100, d.score ?? 0))}%` }}
                                />
                              </div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                    {/* راهنمای کوتاهِ سطح‌ها */}
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] font-bold text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> قوی ≥ ۷۵٪
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" /> خوب ۵۰ تا ۷۴٪
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> متوسط ۳۰ تا ۴۹٪
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> ضعیف کمتر از ۳۰٪
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" /> بدونِ داده
                      </span>
                    </p>
                  </div>
                </div>
              </section>

              {/* (C) نقشهٔ حرارتیِ تعاملیِ دانش‌آموزان */}
              <section className="card overflow-hidden" aria-label="نقشهٔ حرارتی دانش‌آموزان">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div className="flex items-center gap-2">
                    <span className="rounded-2xl bg-indigo-50 p-2 text-indigo-700 ring-1 ring-indigo-100">
                      <Users className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-[13px] font-black text-slate-800">نقشهٔ حرارتیِ دانش‌آموزان</h2>
                      <p className="text-[10px] font-medium text-slate-400">
                        هر خانه: درصدِ تسلط در آن مرحله · کلیک روی نام = پروندهٔ شناختی.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCogSortAsc((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-[10px] font-black text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-800"
                    title="مرتب‌سازی بر اساسِ امتیازِ کلی"
                  >
                    <ArrowDownWideNarrow className={`h-3.5 w-3.5 transition-transform ${cogSortAsc ? '' : 'rotate-180'}`} />
                    {cogSortAsc ? 'ضعیف‌ترین‌ها ابتدا' : 'قوی‌ترین‌ها ابتدا'}
                  </button>
                </div>

                {cognitiveRows.length === 0 ? (
                  <div className="px-5 py-14 text-center">
                    <Users className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-3 text-[12px] font-black text-slate-600">هنوز دانش‌آموزی در این کلاس نیست</p>
                    <p className="mt-1 text-[10.5px] font-medium text-slate-400">
                      پس از عضویتِ دانش‌آموزان با کد کلاس، نقشهٔ حرارتی ساخته می‌شود.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[980px] text-right">
                      <thead>
                        <tr className="bg-slate-50/80 text-[10px] font-black text-slate-400">
                          <th className="px-5 py-3 font-black">نام دانش‌آموز</th>
                          {COG_STAGE_SHORT.map((label) => (
                            <th key={label} className="whitespace-nowrap px-3 py-3 text-center font-black">
                              {label}
                            </th>
                          ))}
                          <th className="px-4 py-3 text-center font-black">وضعیت کلی</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cognitiveRows.map((row, i) => {
                          const meta = COG_TIER_META[row.status_key] || COG_TIER_META.nodata
                          return (
                            <tr key={row.student_id ?? i} className="transition-colors hover:bg-indigo-50/30">
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-2.5">
                                  <span
                                    className={`flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-bl text-[10px] font-black text-white ${
                                      AVATAR_GRAD[i % AVATAR_GRAD.length]
                                    }`}
                                  >
                                    {fmtFaName(row.name)}
                                  </span>
                                  <div className="min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => setProfileRow(row)}
                                      className="block max-w-full cursor-pointer truncate rounded-lg text-[12px] font-black text-indigo-700 underline-offset-4 transition hover:text-indigo-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                                      title="مشاهدهٔ پروندهٔ شناختی و فهم‌سنجی‌ها"
                                    >
                                      {row.name}
                                    </button>
                                    <span
                                      className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black ring-1 ${
                                        row.completed_diagnostics_count
                                          ? 'bg-indigo-50/70 text-indigo-700 ring-indigo-100'
                                          : 'bg-slate-100 text-slate-400 ring-slate-200'
                                      }`}
                                    >
                                      {row.completed_diagnostics_count
                                        ? `بر پایهٔ ${toFarsiNumber(row.completed_diagnostics_count)} فهم‌سنجی`
                                        : 'بدون فهم‌سنجی'}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              {['stage1', 'stage2', 'stage3', 'stage4', 'stage5'].map((key) => (
                                <td key={key} className="px-3 py-3.5 text-center">
                                  <span
                                    className={`inline-flex min-w-[3rem] justify-center rounded-full px-2.5 py-1 text-[10.5px] font-black ring-1 ${cogCellPill(
                                      row[key],
                                    )}`}
                                  >
                                    {cogPct(row[key])}
                                  </span>
                                </td>
                              ))}
                              <td className="px-4 py-3.5 text-center">
                                <span
                                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[10px] font-black ring-1 ${meta.pill}`}
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                  {row.status}
                                  {typeof row.overall_score === 'number' && (
                                    <bdi className="opacity-70">({cogPct(row.overall_score)})</bdi>
                                  )}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 px-5 py-3">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-500">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" /> ≥ ۷۵٪ قوی
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-500">
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> ۵۰ تا ۷۴٪ متوسط
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-500">
                    <span className="h-2 w-2 rounded-full bg-rose-500" /> کمتر از ۵۰٪ نیازمندِ مداخله
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black text-slate-400">
                    <span className="h-2 w-2 rounded-full bg-slate-300" /> بدون داده
                  </span>
                </div>
              </section>

              {/* (D) توزیع سطوح + آخرین فهم‌سنجی‌ها — ادغام‌شده از تبِ قدیمیِ «ادراک مفهومی» */}
              <div className="grid gap-4 lg:grid-cols-5">
                {/* توزیع سطوح */}
                <section className="card space-y-4 p-5 lg:col-span-2" aria-label="توزیع سطوح درک">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-[13px] font-black text-slate-800">
                      <Layers className="h-[18px] w-[18px] text-indigo-700" /> توزیع سطوح درک کلاس
                    </h2>
                    <span className="chip bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200">
                      {toFarsiNumber(rows.length)} دانش‌آموز
                    </span>
                  </div>

                  <div className="space-y-3">
                    {distribution.map(({ key, count, pct }) => {
                      const meta = COMPREHENSION[key]
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setNeedsReviewOnly(key === 'remedial' || key === 'island')
                            setTab('students')
                          }}
                          className="block w-full text-right"
                        >
                          <div className="flex items-center justify-between text-[11px] font-black">
                            <span className="flex items-center gap-1.5 text-slate-600">
                              <span className={`h-2 w-2 rounded-full ${meta.dot}`} /> {meta.label}
                            </span>
                            <span className="text-slate-400">{toFarsiNumber(count)} نفر</span>
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${meta.bar} transition-all duration-500`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  <div className="rounded-2xl bg-indigo-50/60 p-3 text-[10px] font-medium leading-5 text-indigo-900 ring-1 ring-indigo-100">
                    <Sparkles className="mb-1 inline h-3.5 w-3.5" /> روی هر سطح بزن تا همان گروه در تب «کلاس‌ها و
                    دانش‌آموزان» فیلتر شود.
                  </div>
                </section>

                {/* نتایج اخیر */}
                <section className="card p-5 lg:col-span-3" aria-label="آزمون‌های اخیر">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-[13px] font-black text-slate-800">
                      <CalendarClock className="h-[18px] w-[18px] text-indigo-700" /> آخرین فهم‌سنجی‌ها
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('students')}
                      className="inline-flex items-center gap-1 text-[10px] font-black text-indigo-700 transition hover:text-indigo-900"
                    >
                      همهٔ دانش‌آموزان <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {loading ? (
                    <div className="flex flex-col items-center gap-3 py-12 text-center">
                      <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                      <p className="text-[11px] font-bold text-slate-500">در حال دریافت نتایج از دیتابیس…</p>
                    </div>
                  ) : recent.length === 0 ? (
                    <p className="py-12 text-center text-[11px] font-bold leading-6 text-slate-400">
                      هنوز فهم‌سنجیِ ثبت‌شده‌ای نیست.
                      <br />
                      از تب «طراحی آزمون» اولین آزمون را بساز.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-slate-100">
                      {recent.map((row, i) => {
                        const meta = COMPREHENSION[statusKey(row)]
                        const fullName = row.student?.full_name?.trim() || row.student?.username || '—'
                        return (
                          <li key={row.student?.id ?? i} className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-bl text-[11px] font-black text-white ${
                                  AVATAR_GRAD[i % AVATAR_GRAD.length]
                                }`}
                              >
                                {fmtFaName(fullName)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-[12px] font-black text-slate-800">
                                  {fullName}
                                  <span className="mx-1.5 text-[10px] font-medium text-slate-300">·</span>
                                  <span className="text-[10px] font-medium text-slate-400">
                                    {row.grade ? `پایهٔ ${toFarsiNumber(row.grade)}` : ''} · {faDate(row.exam_date)}
                                  </span>
                                </p>
                                <p className="truncate text-[10px] font-medium text-slate-500">
                                  {subjectLabel(row)} · {row.concept_name ?? 'بدون مبحث'}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black ring-1 ${meta.chip}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} /> {meta.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => navigate(`/staff/report/${row.student.id}/${row.last_session_id}`)}
                                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-[10px] font-black text-indigo-800 transition hover:border-indigo-300 hover:bg-indigo-100"
                              >
                                <ScrollText className="h-3.5 w-3.5" /> کارنامه
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ══════════ تب ۳: فهم‌سنجی‌های کلاسی و تجویزشده ══════════ */}
      {tab === 'assignments' && (
        <div className="space-y-4">
          <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-2xl bg-emerald-50 p-2.5 text-emerald-700 ring-1 ring-emerald-100">
                <ListChecks className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[13px] font-black text-slate-800">فهم‌سنجی‌های کلاسی و تجویزشده</h2>
                <p className="text-[10px] font-medium text-slate-400">
                  یک الگوی ۵ مرحله‌ای بساز و همان را برای چند دانش‌آموز هم‌زمان ارسال کن.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-4 py-2.5 text-[11px] font-black text-white shadow-card transition hover:bg-emerald-800"
            >
              <PlusCircle className="h-4 w-4" /> تجویز فهم‌سنجی مفهومی جدید
            </button>
          </section>

          {diagError && (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">
              {diagError}
            </p>
          )}

          {diagLoading || classDiags === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[12px] font-bold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" /> در حال دریافت فهم‌سنجی‌های کلاسی…
            </div>
          ) : classDiags.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white/60 px-5 py-12 text-center">
              <BarChart3 className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-[12px] font-black text-slate-600">هنوز فهم‌سنجیِ کلاسی نساخته‌ای.</p>
              <p className="mt-1 text-[10.5px] font-medium text-slate-400">
                با دکمهٔ بالا یک مبحث را انتخاب کن؛ سؤال‌ها یک‌بار ساخته و برای همهٔ دانش‌آموزان ارسال می‌شوند.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {classDiags.map((d) => {
                const st = d.stats ?? {}
                const theme = examTheme(d.subject)
                const SubjectIcon = theme.Icon
                return (
                  <article
                    key={d.id}
                    className="group relative overflow-hidden rounded-3xl border border-slate-200/70 bg-white p-5 shadow-panel transition duration-300 hover:-translate-y-1 hover:border-transparent hover:shadow-lift"
                  >
                    <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-l ${theme.grad}`} />
                    <span
                      aria-hidden
                      className={`pointer-events-none absolute -right-12 -top-16 h-32 w-32 rounded-full bg-gradient-to-br ${theme.grad} opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-20`}
                    />
                    <div className="relative flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${theme.grad} text-white shadow-card transition-transform duration-300 group-hover:scale-105 group-hover:rotate-3`}>
                          <SubjectIcon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`chip px-2 py-0.5 ${theme.chip}`}>{subjectFa(d.subject)}</span>
                            <span className="chip bg-slate-100 px-2 py-0.5 text-slate-500 ring-1 ring-slate-200">
                              پایهٔ {toFarsiNumber(d.grade ?? '—')}
                            </span>
                          </div>
                          <h3 className="mt-1.5 truncate text-[13.5px] font-black text-slate-800" title={d.title}>{d.title}</h3>
                          <p className="mt-0.5 truncate text-[10.5px] font-medium text-slate-400" title={d.topic_title}>{d.topic_title}</p>
                        </div>
                      </div>
                      <span className="chip shrink-0 bg-slate-100 text-slate-500 ring-1 ring-slate-200">{faDate(d.created_at)}</span>
                    </div>

                    <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                      {[
                        { label: 'کل', value: toFarsiNumber(st.total_assigned ?? 0), tone: 'text-slate-700' },
                        { label: 'در انتظار', value: toFarsiNumber(st.pending_count ?? 0), tone: 'text-amber-700' },
                        { label: 'انجام‌شده', value: toFarsiNumber(st.completed_count ?? 0), tone: 'text-emerald-700' },
                        {
                          label: 'میانگین',
                          value: typeof st.average_score === 'number' ? toFarsiNumber(Math.round(st.average_score)) : '—',
                          tone: 'text-brand-800',
                        },
                      ].map(({ label, value, tone }) => (
                        <div key={label} className="rounded-2xl bg-slate-50/80 px-1 py-2">
                          <p className={`text-[13px] font-black ${tone}`}>{value}</p>
                          <p className="mt-0.5 text-[9px] font-bold text-slate-400">{label}</p>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => openResults(d)}
                      className={`group/btn relative mt-3 inline-flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-2xl bg-gradient-to-l ${theme.grad} px-3 py-2.5 text-[11px] font-black text-white shadow-card transition hover:shadow-lift`}
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -translate-x-full rotate-12 bg-white/25 transition-transform duration-500 group-hover/btn:translate-x-[420%]"
                      />
                      <BarChart3 className="relative h-4 w-4" />
                      <span className="relative">مشاهده نتایج و تحلیل بدفهمی کلاسی</span>
                    </button>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════ مودالِ ساختِ فهم‌سنجی — ۴ گام: مفهوم → روش → سؤال‌ها → کلاس ══════════ */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="my-6 w-full max-w-2xl rounded-3xl bg-white p-6 shadow-lift">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-black text-slate-800">تجویز فهم‌سنجی مفهومی جدید</h2>
                <p className="mt-1 text-[10.5px] font-medium leading-6 text-slate-400">
                  {createMode === 'bank'
                    ? 'سؤال‌ها از بانک سؤال مدرسه چیده می‌شوند و بلافاصله بدون هزینه برای دانش‌آموزان کلاس منتشر می‌شوند.'
                    : 'سؤال‌ها یک‌بار با هوش مصنوعی ساخته می‌شوند و برای همهٔ دانش‌آموزانِ انتخاب‌شده ارسال می‌شوند.'}
                </p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="بستن" className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* ── نشانگرِ گام‌ها ── */}
            <ol className="mt-4 flex items-center gap-1.5">
              {CREATE_STEPS.map((step, index) => {
                const done = createStep > step.key
                const active = createStep === step.key
                const label =
                  step.key === 3 ? (createMode === 'bank' ? 'سؤال‌ها' : 'دانش‌آموزان') : step.label
                return (
                  <li key={step.key} className="flex flex-1 items-center gap-1.5">
                    <span
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-black transition ${
                        done
                          ? 'bg-emerald-600 text-white'
                          : active
                            ? 'bg-slate-800 text-white'
                            : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : toFarsiNumber(step.key)}
                    </span>
                    <span
                      className={`whitespace-nowrap text-[10px] font-black ${
                        active ? 'text-slate-800' : 'text-slate-400'
                      }`}
                    >
                      {label}
                    </span>
                    {index < CREATE_STEPS.length - 1 && <span className="h-px flex-1 bg-slate-200" />}
                  </li>
                )
              })}
            </ol>

            {/* ── گام ۱: پایه، درس و مفهوم ── */}
            {createStep === 1 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="block">
                  <span className="label">رشته</span>
                  <CustomDropdown
                    value={form.field}
                    onChange={(v) => patchForm({ field: v })}
                    options={EXAM_FIELD_OPTIONS}
                    ariaLabel="رشته"
                  />
                </div>
                <div className="block">
                  <span className="label">پایه</span>
                  <CustomDropdown
                    value={form.grade}
                    onChange={(v) => patchForm({ grade: Number(v) })}
                    options={EXAM_GRADE_OPTIONS}
                    ariaLabel="پایه"
                  />
                </div>
                <div className="block">
                  <span className="label">درس</span>
                  {singleAllowedSubject ? (
                    <div className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-black text-emerald-800">
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      درس تخصصی شما: {subjectFa(singleAllowedSubject)}
                    </div>
                  ) : (
                    <CustomDropdown
                      value={form.subject}
                      onChange={(v) => patchForm({ subject: v })}
                      options={diagSubjectOptions}
                      ariaLabel="درس"
                      placeholder="درسی برای این پایه نیست"
                    />
                  )}
                </div>
                <div className="block">
                  <span className="label">فصل</span>
                  <CustomDropdown
                    value={form.chapter_id}
                    onChange={(v) => patchForm({ chapter_id: v })}
                    options={diagChapterOptions}
                    ariaLabel="فصل"
                    placeholder="فصلی برای این درس نیست"
                  />
                </div>
                <div className="block">
                  <span className="label">مبحث درسی</span>
                  <CustomDropdown
                    value={form.topic_id}
                    onChange={(v) => patchForm({ topic_id: v })}
                    options={diagTopicOptions}
                    ariaLabel="مبحث درسی"
                    disabled={!form.chapter_id}
                    placeholder={form.chapter_id ? 'مبحثی برای این فصل نیست' : 'اول فصل را انتخاب کن'}
                  />
                </div>
                <label className="block sm:col-span-2">
                  <span className="label">عنوان فهم‌سنجی</span>
                  <input
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="مثلاً فهم‌سنجی کلاس یازدهم — دایره"
                    className="input"
                  />
                </label>
              </div>
            )}

            {/* ── گام ۲: انتخاب روش ساخت (Radio Cards) ── */}
            {createStep === 2 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="روش ساخت فهم‌سنجی">
                <button
                  type="button"
                  role="radio"
                  aria-checked={createMode === 'ai'}
                  onClick={() => setCreateMode('ai')}
                  className={`relative rounded-2xl border-2 p-4 text-right transition ${
                    createMode === 'ai'
                      ? 'border-emerald-600 bg-emerald-50/60 shadow-card'
                      : 'border-slate-200 bg-white hover:border-emerald-300'
                  }`}
                >
                  <span
                    className={`absolute left-3 top-3 grid h-5 w-5 place-items-center rounded-full border-2 ${
                      createMode === 'ai' ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white'
                    }`}
                  >
                    {createMode === 'ai' && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
                  </span>
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <span className="mt-2 block text-[11.5px] font-black text-slate-800">
                    تولید هوشمند سوالات جدید با هوش مصنوعی
                  </span>
                  <span className="mt-1 block text-[10px] font-medium leading-5 text-slate-400">
                    طراحی ۱۰ سؤال اختصاصی جدید در پنج بعد شناختی برای همین مفهوم.
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={createMode === 'bank'}
                  onClick={() => {
                    setCreateMode('bank')
                    if (bankDimensions.length === 0 && form.topic_id) loadBankQuestions()
                  }}
                  className={`relative rounded-2xl border-2 p-4 text-right transition ${
                    createMode === 'bank'
                      ? 'border-emerald-600 bg-emerald-50/60 shadow-card'
                      : 'border-slate-200 bg-white hover:border-emerald-300'
                  }`}
                >
                  <span
                    className={`absolute left-3 top-3 grid h-5 w-5 place-items-center rounded-full border-2 ${
                      createMode === 'bank' ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white'
                    }`}
                  >
                    {createMode === 'bank' && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
                  </span>
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-100 text-sky-700">
                    <Boxes className="h-5 w-5" />
                  </span>
                  <span className="mt-2 block text-[11.5px] font-black text-slate-800">
                    چینش دستی از بانک سوالات مدرسه (رایگان و فوری)
                  </span>
                  <span className="mt-1 block text-[10px] font-medium leading-5 text-slate-400">
                    انتخاب ۲ سؤال از هر بُعد از سؤال‌های آرشیوشدهٔ همین مفهوم — بدون هزینه و بدون انتظار.
                  </span>
                </button>
              </div>
            )}

            {/* ── گام ۳ (حالت بانک): ۵ آکاردئون ابعاد شناختی ── */}
            {createStep === 3 && createMode === 'bank' && (
              <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2">
                  <span className="text-[10.5px] font-black text-slate-600">
                    در هر بُعد دقیقاً ۲ سؤال انتخاب کن — مجموعِ انتخاب‌شده:{' '}
                    {toFarsiNumber(selectedBankIds.length)} از ۱۰
                  </span>
                  {bankReady && (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-black text-emerald-800">
                      آمادهٔ تجویز ✓
                    </span>
                  )}
                </div>

                {bankLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-[11.5px] font-bold text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-600" /> در حال واکشی سؤال‌های بانک…
                  </div>
                ) : bankError ? (
                  <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 ring-1 ring-rose-200" role="alert">
                    {bankError}
                  </p>
                ) : bankDimensions.length === 0 ? (
                  <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200">
                    برای این مفهوم سؤالی در بانک یافت نشد؛ لطفاً با هوش مصنوعی آزمون جدید بسازید.
                  </p>
                ) : (
                  <div className="mt-3 max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                    {bankDimensions.map((dim) => {
                      const selected = bankSelectedByDim[dim.index] || 0
                      const required = dim.required || 2
                      const complete = selected === required
                      const isOpen = openDims[dim.index] ?? true
                      return (
                        <div key={dim.index} className="overflow-hidden rounded-2xl border border-slate-200">
                          <button
                            type="button"
                            onClick={() => setOpenDims((m) => ({ ...m, [dim.index]: !isOpen }))}
                            className="flex w-full items-center justify-between gap-2 bg-slate-50/70 px-3 py-2.5 text-right transition hover:bg-slate-100"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                                {toFarsiNumber(dim.index)}
                              </span>
                              <span className="truncate text-[11px] font-black text-slate-700">{dim.title}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[9.5px] font-black ${
                                  complete
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-white text-slate-500 ring-1 ring-slate-200'
                                }`}
                              >
                                {complete ? '۲/۲ ✓' : `انتخاب شده: ${toFarsiNumber(selected)}/۲`}
                              </span>
                              {isOpen ? (
                                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                              )}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="border-t border-slate-100 bg-white px-3 py-2">
                              {!dim.enough && (
                                <p className="mb-2 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-200">
                                  سوالات کافی در بانک موجود نیست؛ لطفاً با هوش مصنوعی آزمون جدید بسازید.
                                </p>
                              )}
                              {(dim.questions || []).length === 0 ? (
                                <p className="px-1 py-1.5 text-[10px] font-medium text-slate-400">
                                  سؤالی در این بُعد آرشیو نشده است.
                                </p>
                              ) : (
                                <div className="space-y-1">
                                  {(dim.questions || []).map((q) => {
                                    const checked = selectedBankIds.includes(q.id)
                                    const disabled = !checked && selected >= required
                                    return (
                                      <label
                                        key={q.id}
                                        className={`flex items-start gap-2 rounded-xl px-2 py-1.5 text-[10.5px] font-bold transition ${
                                          disabled
                                            ? 'cursor-not-allowed text-slate-300'
                                            : 'cursor-pointer text-slate-600 hover:bg-slate-50'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          disabled={disabled}
                                          onChange={() => toggleBankQuestion(dim, q.id)}
                                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-700 disabled:opacity-40"
                                        />
                                        <span className="min-w-0 whitespace-pre-wrap leading-6">{q.text}</span>
                                      </label>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── گام ۳ (حالت هوش مصنوعی): انتخاب دانش‌آموزان ── */}
            {createStep === 3 && createMode === 'ai' && (
              <div className="mt-4 rounded-2xl border border-slate-200 p-3">
                <label className="flex items-center gap-2 text-[11px] font-black text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.all}
                    onChange={(e) => setForm((f) => ({ ...f, all: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  انتخاب همهٔ دانش‌آموزان ({toFarsiNumber(classRows.length)} نفر)
                </label>
                {!form.all && (
                  <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                    {classRows.map((r) => {
                      const sid = r.student?.id
                      const name = r.student?.full_name?.trim() || r.student?.username || '—'
                      const checked = form.student_ids.includes(sid)
                      return (
                        <label key={sid} className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setForm((f) => ({
                                ...f,
                                student_ids: checked
                                  ? f.student_ids.filter((x) => x !== sid)
                                  : [...f.student_ids, sid],
                              }))
                            }
                            className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                          />
                          {name}
                          <span className="text-[9px] font-medium text-slate-400">
                            {r.grade ? `پایهٔ ${toFarsiNumber(r.grade)}` : ''}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── گام ۴: کلاسِ دریافت‌کننده و تأیید نهایی ── */}
            {createStep === 4 && (
              <div className="mt-4 space-y-3">
                <div className="rounded-2xl bg-slate-50 px-3 py-2.5 text-[10.5px] font-bold leading-6 text-slate-500">
                  <span className="font-black text-slate-700">
                    {bankConcept?.name || form.topic_title || 'مفهوم انتخابی'}
                  </span>
                  <span className="mx-1 text-slate-300">·</span>
                  {subjectFa(form.subject)} · پایهٔ {toFarsiNumber(form.grade)}
                  <span className="mx-1 text-slate-300">·</span>
                  {createMode === 'bank'
                    ? `${toFarsiNumber(selectedBankIds.length)} سؤال از بانک`
                    : '۱۰ سؤال جدید با هوش مصنوعی'}
                </div>

                {createMode === 'bank' ? (
                  <div className="block">
                    <span className="label">کلاسِ دریافت‌کننده</span>
                    <CustomDropdown
                      value={targetClassId}
                      onChange={setTargetClassId}
                      options={classroomOptions}
                      ariaLabel="کلاس دریافت‌کننده"
                      placeholder="کلاسی برای شما ثبت نشده است"
                    />
                    <p className="mt-1.5 text-[9.5px] font-medium leading-5 text-slate-400">
                      سؤال‌ها برای همهٔ دانش‌آموزانِ این کلاس منتشر می‌شود.
                    </p>
                  </div>
                ) : (
                  <p className="rounded-2xl border border-slate-200 px-3 py-2.5 text-[10.5px] font-bold text-slate-500">
                    {form.all
                      ? `برای همهٔ ${toFarsiNumber(classRows.length)} دانش‌آموز کلاس ارسال می‌شود.`
                      : `برای ${toFarsiNumber(form.student_ids.length)} دانش‌آموزِ انتخاب‌شده ارسال می‌شود.`}
                  </p>
                )}
              </div>
            )}

            {createError && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 ring-1 ring-rose-200" role="alert">
                {createError}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {createStep > 1 && (
                <button
                  type="button"
                  onClick={() => goCreateStep(createStep - 1)}
                  disabled={creating}
                  className="rounded-2xl border border-slate-200 px-4 py-2.5 text-[11px] font-black text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  مرحلهٔ قبل
                </button>
              )}

              {createStep < 4 ? (
                <button
                  type="button"
                  onClick={() => goCreateStep(createStep + 1)}
                  disabled={creating || (createStep === 3 && createMode === 'bank' && !bankReady)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-slate-800 py-3 text-[12px] font-black text-white shadow-card transition hover:bg-slate-900 disabled:opacity-50"
                >
                  مرحلهٔ بعد
                </button>
              ) : createMode === 'bank' ? (
                <button
                  type="button"
                  onClick={submitCreateFromBank}
                  disabled={creating || !bankReady}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3 text-[12px] font-black text-white shadow-card transition hover:bg-emerald-800 disabled:opacity-60"
                >
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Boxes className="h-4 w-4" />}
                  {creating ? 'در حال ثبت و انتشار فهم‌سنجی…' : 'تأیید و تجویز فهم‌سنجی'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submitCreate}
                  disabled={creating}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3 text-[12px] font-black text-white shadow-card transition hover:bg-emerald-800 disabled:opacity-70"
                >
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {creating ? 'در حال نگارش الگوی مفهومی ۵ مرحله‌ای توسط هوش مصنوعی…' : 'تولید هوشمند و ارسال سراسری'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════ مودالِ نتایج و تحلیل بدفهمی کلاسی ══════════ */}
      {resultsFor && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="my-6 w-full max-w-3xl rounded-3xl bg-white p-6 shadow-lift">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-black text-emerald-700">
                  {subjectFa(resultsFor.subject)} <span className="text-slate-300">·</span> پایهٔ {toFarsiNumber(resultsFor.grade ?? '—')}
                </p>
                <h2 className="mt-1 truncate text-[14px] font-black text-slate-800">{resultsFor.title}</h2>
                <p className="mt-0.5 truncate text-[10.5px] font-medium text-slate-400">{resultsFor.topic_title}</p>
              </div>
              <button type="button" onClick={() => setResultsFor(null)} aria-label="بستن" className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            {resultsLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[12px] font-bold text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" /> در حال دریافت نتایج…
              </div>
            ) : resultsError ? (
              <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">
                {resultsError}
              </p>
            ) : results ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: 'کل تخصیص', value: toFarsiNumber(results.summary?.total_assigned ?? 0) },
                    { label: 'در انتظار', value: toFarsiNumber(results.summary?.pending_count ?? 0) },
                    { label: 'انجام‌شده', value: toFarsiNumber(results.summary?.completed_count ?? 0) },
                    {
                      label: 'میانگین نمره',
                      value: typeof results.summary?.average_score === 'number'
                        ? toFarsiNumber(Math.round(results.summary.average_score))
                        : '—',
                    },
                  ].map(({ label, value }) => (
                    <div key={label} className="rounded-2xl bg-slate-50 px-2 py-2.5 text-center">
                      <p className="text-[14px] font-black text-slate-800">{value}</p>
                      <p className="mt-0.5 text-[9px] font-bold text-slate-400">{label}</p>
                    </div>
                  ))}
                </div>

                {Object.keys(results.summary?.tier_distribution ?? {}).length > 0 && (
                  <div className="mt-3 rounded-2xl border border-slate-200/70 p-3">
                    <p className="text-[10.5px] font-black text-slate-600">توزیع سطحِ فهمِ کلاس</p>
                    <div className="mt-2 space-y-1.5">
                      {Object.entries(results.summary.tier_distribution).map(([tier, count]) => {
                        const meta = tierOf(tier)
                        const total = Math.max(results.summary.completed_count || 1, 1)
                        return (
                          <div key={tier} className="flex items-center gap-2">
                            <span className="w-32 shrink-0 text-[10px] font-black text-slate-500">{meta.label}</span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${Math.round((count / total) * 100)}%` }} />
                            </div>
                            <span className="w-6 text-left text-[10px] font-black text-slate-400">{toFarsiNumber(count)}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200/70">
                  <table className="w-full min-w-[560px] text-right">
                    <thead>
                      <tr className="bg-slate-50/80 text-[10px] font-black text-slate-400">
                        <th className="px-4 py-2.5">دانش‌آموز</th>
                        <th className="px-4 py-2.5">وضعیت</th>
                        <th className="px-4 py-2.5">نمره</th>
                        <th className="px-4 py-2.5">سطح</th>
                        <th className="px-4 py-2.5">زمان تکمیل</th>
                        <th className="px-4 py-2.5 text-left">کارنامه</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(results.results ?? []).map((r) => {
                        const tier = tierOf(r.tier)
                        const done = r.status === 'completed'
                        return (
                          <tr key={r.assignment_id} className="text-[11px]">
                            <td className="px-4 py-3 font-black text-slate-700">{r.student_name}</td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black ring-1 ${done ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
                                {done ? <CheckCircle2 className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                                {done ? 'انجام‌شده' : r.status === 'in_progress' ? 'در حال انجام' : 'در انتظار'}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-bold text-slate-600">{fmtScore(r.score)}</td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-[9px] font-black ring-1 ${tier.chip}`}>{tier.label}</span>
                            </td>
                            <td className="px-4 py-3 text-[10px] font-medium text-slate-500">{r.completed_at ? faDate(r.completed_at) : '—'}</td>
                            <td className="px-4 py-3 text-left">
                              {done && r.session_id ? (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/staff/report/${r.student_id}/${r.session_id}`)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[10px] font-black text-emerald-800 transition hover:bg-emerald-100"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" /> مشاهده کارنامه تحلیلی
                                </button>
                              ) : (
                                <span className="text-[9px] font-bold text-slate-300">در انتظار آزمون</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ══════════ تب ۴: آزمون‌های تستی و آنلاین ══════════ */}
      {tab === 'exams' && (
        <div className="space-y-4">
          <section className="relative overflow-hidden rounded-4xl border border-sky-100 bg-gradient-to-bl from-sky-50 via-white to-emerald-50 p-5 shadow-panel">
            <span
              aria-hidden
              className="pointer-events-none absolute -right-14 -top-16 h-40 w-40 animate-breathe rounded-full bg-sky-200/40 blur-3xl"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white shadow-glow">
                  <ClipboardCheck className="h-6 w-6" />
                </span>
                <div>
                  <h2 className="text-[14px] font-black text-slate-800">آزمون‌های تستی و آنلاین</h2>
                  <p className="text-[10px] font-medium text-slate-400">
                    سؤال چهارگزینه‌ای با دامِ مفهومی؛ هر گزینهٔ نادرست یک بدفهمی را شناسایی می‌کند.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExamSaveError('')
                  setExamForm((f) => clampSubject(presetFromClassroom(f)))
                  setShowExamModal(true)
                }}
                className="group/cta relative inline-flex items-center gap-1.5 overflow-hidden rounded-2xl bg-gradient-to-l from-slate-800 to-slate-900 px-4 py-2.5 text-[11px] font-black text-white shadow-card transition hover:-translate-y-0.5 hover:shadow-lift"
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -translate-x-full rotate-12 bg-white/20 transition-transform duration-500 group-hover/cta:translate-x-[420%]"
                />
                <PlusCircle className="relative h-4 w-4" />
                <span className="relative">ساخت آزمون تستی جدید</span>
              </button>
            </div>
          </section>

          {examError && (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">{examError}</p>
          )}

          {examLoading || classExams === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[12px] font-bold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-sky-600" /> در حال دریافت آزمون‌ها…
            </div>
          ) : classExams.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white/60 px-5 py-12 text-center">
              <ClipboardCheck className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-[12px] font-black text-slate-600">هنوز آزمون تستی نساخته‌ای.</p>
              <p className="mt-1 text-[10.5px] font-medium text-slate-400">با «ساخت آزمون تستی جدید» شروع کن؛ AI می‌تواند سؤال‌ها و دام‌ها را پیشنهاد بدهد.</p>
            </div>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2">
              {classExams.map((ex) => {
                const theme = examTheme(ex.subject)
                const SubjectIcon = theme.Icon
                const avg = ex.stats?.average_score
                const subs = ex.stats?.submission_count ?? 0
                return (
                  <article
                    key={ex.id}
                    className="group relative overflow-hidden rounded-4xl border border-slate-200/70 bg-white p-5 shadow-panel transition duration-300 hover:-translate-y-1.5 hover:border-transparent hover:shadow-lift"
                  >
                    <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-l ${theme.grad}`} />
                    <span
                      aria-hidden
                      className={`pointer-events-none absolute -left-16 -top-16 h-44 w-44 rounded-full bg-gradient-to-br ${theme.grad} opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-20`}
                    />
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0 opacity-[0.04]"
                      style={{
                        backgroundImage: 'radial-gradient(circle, #0f172a 1px, transparent 1px)',
                        backgroundSize: '16px 16px',
                      }}
                    />

                    <div className="relative flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${theme.grad} text-white shadow-card transition-transform duration-300 group-hover:scale-105 group-hover:rotate-3`}
                        >
                          <SubjectIcon className="h-6 w-6" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`chip px-2 py-0.5 ${theme.chip}`}>{subjectFa(ex.subject)}</span>
                            <span className="chip bg-slate-100 px-2 py-0.5 text-slate-500 ring-1 ring-slate-200">
                              پایهٔ {toFarsiNumber(ex.grade ?? '—')}
                            </span>
                          </div>
                          <h3 className="mt-1.5 truncate text-[14px] font-black text-slate-800" title={ex.title}>{ex.title}</h3>
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                            <Layers className="h-3 w-3" /> {toFarsiNumber(ex.question_count)} سؤال · {toFarsiNumber(ex.duration_minutes)} دقیقه
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-center">
                        <ScoreRing value={typeof avg === 'number' ? avg : undefined} />
                        <p className="mt-1 text-[9px] font-black text-slate-400">میانگین کلاس</p>
                      </div>
                    </div>

                    <div className="relative mt-3.5 grid grid-cols-3 gap-2 text-center">
                      {[
                        { Icon: ListChecks, label: 'سؤال', value: toFarsiNumber(ex.question_count) },
                        { Icon: Timer, label: 'دقیقه', value: toFarsiNumber(ex.duration_minutes) },
                        { Icon: Users, label: 'پاسخ‌نامه', value: toFarsiNumber(subs) },
                      ].map(({ Icon, label, value }) => (
                        <div key={label} className="rounded-2xl bg-slate-50/90 px-1 py-2 ring-1 ring-slate-100 transition-colors group-hover:bg-white">
                          <p className="inline-flex items-center gap-1 text-[13px] font-black text-slate-800">
                            <Icon className="h-3.5 w-3.5 text-slate-400" /> {value}
                          </p>
                          <p className="mt-0.5 text-[9px] font-bold text-slate-400">{label}</p>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => openExamDrawer(ex)}
                      className={`group/btn relative mt-3.5 inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-l ${theme.grad} px-3 py-2.5 text-[11.5px] font-black text-white shadow-card transition hover:shadow-lift`}
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -translate-x-full rotate-12 bg-white/25 transition-transform duration-500 group-hover/btn:translate-x-[420%]"
                      />
                      <Target className="relative h-4 w-4" />
                      <span className="relative">مشاهده کارنامه و تجویز هوشمند</span>
                      <ChevronLeft className="relative h-4 w-4 transition-transform group-hover/btn:-translate-x-1" />
                    </button>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════ تب ۴: طراحی آزمون ══════════ */}
      {tab === 'builder' && <ExamBuilder embedded />}

      {/* ══════════ مودالِ ساختِ آزمون تستی ══════════ */}
      {showExamModal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="my-6 w-full max-w-2xl rounded-3xl bg-white p-6 shadow-lift">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-black text-slate-800">ساخت آزمون تستی جدید</h2>
                <p className="mt-1 text-[10.5px] font-medium text-slate-400">پیش‌نویسِ AI را بازبینی کن یا سؤال را دستی بنویس؛ هر گزینهٔ نادرست یک دامِ مفهومی دارد.</p>
              </div>
              <button type="button" onClick={() => setShowExamModal(false)} aria-label="بستن" className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex gap-1.5 rounded-2xl bg-slate-100 p-1">
              {[
                { key: 'ai', label: 'تولید هوشمند با AI', Icon: Sparkles },
                { key: 'manual', label: 'نوشتن دستی', Icon: ClipboardEdit },
              ].map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setExamMode(key)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-black transition ${
                    examMode === key ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="block">
                <span className="label">رشته</span>
                <CustomDropdown
                  value={examForm.field}
                  onChange={(v) => patchExamForm({ field: v })}
                  options={EXAM_FIELD_OPTIONS}
                  ariaLabel="رشته"
                />
              </div>
              <div className="block">
                <span className="label">پایه</span>
                <CustomDropdown
                  value={examForm.grade}
                  onChange={(v) => patchExamForm({ grade: Number(v) })}
                  options={EXAM_GRADE_OPTIONS}
                  ariaLabel="پایه"
                />
              </div>
              <div className="block">
                <span className="label">درس</span>
                {singleAllowedSubject ? (
                  <div className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-black text-emerald-800">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    درس تخصصی شما: {subjectFa(singleAllowedSubject)}
                  </div>
                ) : (
                  <CustomDropdown
                    value={examForm.subject}
                    onChange={(v) => patchExamForm({ subject: v })}
                    options={examSubjectOptions}
                    ariaLabel="درس"
                    placeholder="درسی برای این پایه نیست"
                  />
                )}
              </div>
              <div className="block">
                <span className="label">فصل</span>
                <CustomDropdown
                  value={examForm.chapter_id}
                  onChange={(v) => patchExamForm({ chapter_id: v })}
                  options={examChapterOptions}
                  ariaLabel="فصل"
                  placeholder="فصلی برای این درس نیست"
                />
              </div>
              <div className="block">
                <span className="label">مبحث</span>
                <CustomDropdown
                  value={examForm.topic_id}
                  onChange={(v) => patchExamForm({ topic_id: v })}
                  options={examTopicOptions}
                  ariaLabel="مبحث"
                  disabled={!examForm.chapter_id}
                  placeholder={examForm.chapter_id ? 'مبحثی برای این فصل نیست' : 'اول فصل را انتخاب کن'}
                />
              </div>
              <label className="block">
                <span className="label">عنوان آزمون</span>
                <input value={examForm.title} onChange={(e) => setExamForm((f) => ({ ...f, title: e.target.value }))} placeholder="مثلاً آزمون تستی فصل ۱" className="input" />
              </label>
              <label className="block">
                <span className="label">مدت (دقیقه)</span>
                <input type="number" min="1" max="180" value={examForm.duration} onChange={(e) => setExamForm((f) => ({ ...f, duration: Number(e.target.value) }))} className="input" />
              </label>
              {examMode === 'ai' && (
                <label className="block">
                  <span className="label">تعداد سوالات آزمون</span>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    inputMode="numeric"
                    value={examForm.count}
                    onChange={(e) => {
                      const raw = Number(e.target.value)
                      setExamForm((f) => ({
                        ...f,
                        count: Number.isFinite(raw)
                          ? Math.min(30, Math.max(1, Math.trunc(raw)))
                          : 1,
                      }))
                    }}
                    aria-label="تعداد سوالات آزمون"
                    className="input"
                  />
                  <span className="mt-1 block text-[10px] font-medium text-slate-400">
                    بین ۱ تا ۳۰ سؤال — {toFarsiNumber(examForm.count)} سؤال در این آزمون
                  </span>
                </label>
              )}
            </div>

            <div className="mt-4 grid gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3 sm:grid-cols-2">
              <div className="block">
                <span className="label">تاریخ و ساعت شروع آزمون</span>
                <PersianDateTimePicker
                  value={examForm.starts_at}
                  onChange={(next) => setExamForm((f) => ({ ...f, starts_at: next }))}
                  placeholder="بدون محدودیت زمان"
                  ariaLabel="تاریخ و ساعت شروع آزمون"
                />
              </div>
              <div className="block">
                <span className="label">تاریخ و ساعت پایان آزمون</span>
                <PersianDateTimePicker
                  value={examForm.ends_at}
                  onChange={(next) => setExamForm((f) => ({ ...f, ends_at: next }))}
                  placeholder="بدون محدودیت زمان"
                  ariaLabel="تاریخ و ساعت پایان آزمون"
                />
              </div>
            </div>

            {examMode === 'ai' && (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-slate-700">ترکیب منبع سؤال</span>
                  <span className="chip bg-sky-50 text-sky-800 ring-1 ring-sky-200 tabular-nums">
                    {toFarsiNumber(examAiCount)} از {toFarsiNumber(examTotalQuestions)} سؤال تألیفی AI
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={examTotalQuestions}
                  step={1}
                  value={examAiCount}
                  onChange={(e) => {
                    const nextAi = Number(e.target.value)
                    // ذخیرهٔ درصدِ گردشده؛ نمایشِ تعداد همیشه از همین نسبت و تعداد کل مشتق می‌شود.
                    setExamForm((f) => ({
                      ...f,
                      ai_ratio: Math.round((nextAi * 100) / examTotalQuestions),
                    }))
                  }}
                  className="mt-2 w-full accent-sky-700"
                  aria-label="تعداد سؤال‌های تألیفی هوش مصنوعی"
                />
                <div className="mt-1 flex items-center justify-between text-[9.5px] font-bold text-slate-500">
                  <span className="tabular-nums text-sky-700" aria-live="polite">
                    {toFarsiNumber(examAiCount)} سؤال هوش مصنوعی
                  </span>
                  <span className="tabular-nums" aria-live="polite">
                    {toFarsiNumber(examBankCount)} سؤال بانک آزمون
                  </span>
                </div>
                <p className="mt-1.5 text-[9px] font-medium leading-4 text-slate-400">
                  بانک مؤسسات معتبر: ماز، قلم‌چی، گاج، خیلی سبز و کنکور سراسری. سامانه دقیقاً همین نسبت را رعایت می‌کند و منبع هر سؤال را در پیش‌نمایش نشان می‌دهد.
                </p>
              </div>
            )}

            {examMode === 'ai' && (
              <button
                type="button"
                onClick={generateDraft}
                disabled={aiLoading}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-sky-700 py-3 text-[12px] font-black text-white transition hover:bg-sky-800 disabled:opacity-70"
              >
                {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {aiLoading ? 'در حال تولید سؤال و دام‌های مفهومی…' : 'تولید هوشمند سوالات بر اساس دام‌های مفهومی'}
              </button>
            )}

            {examMode === 'manual' && (
              <div className="mt-3 rounded-2xl border border-slate-200 p-3">
                <p className="text-[11px] font-black text-slate-700">سؤال دستی</p>
                <textarea
                  rows={2}
                  value={manualQ.text}
                  onChange={(e) => setManualQ((q) => ({ ...q, text: e.target.value }))}
                  placeholder="متن سؤال…"
                  className="input mt-2 resize-y"
                />
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {manualQ.options.map((opt, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="manual-correct"
                        checked={Number(manualQ.correct) === i}
                        onChange={() => setManualQ((q) => ({ ...q, correct: i }))}
                        aria-label={`گزینهٔ درست ${i + 1}`}
                        className="h-4 w-4 text-emerald-700"
                      />
                      <input
                        value={opt}
                        onChange={(e) => setManualQ((q) => ({ ...q, options: q.options.map((o, idx) => (idx === i ? e.target.value : o)) }))}
                        placeholder={`گزینهٔ ${toFarsiNumber(i + 1)}`}
                        className="input"
                      />
                    </div>
                  ))}
                </div>
                <button type="button" onClick={addManualQuestion} className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[10.5px] font-black text-emerald-800">
                  افزودن سؤال به آزمون
                </button>
              </div>
            )}

            {draftQuestions.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-[11px] font-black text-slate-600">سؤال‌های آماده ({toFarsiNumber(draftQuestions.length)})</p>
                {draftQuestions.map((q, qi) => (
                  <div key={`${q.id}-${qi}`} className="rounded-2xl border border-slate-200 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`chip ring-1 ${
                              (q.source_tag || 'تألیفی AI') === 'تألیفی AI'
                                ? 'bg-sky-50 text-sky-800 ring-sky-200'
                                : q.source_tag === 'دستی معلم'
                                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                                  : 'bg-amber-50 text-amber-800 ring-amber-200'
                            }`}
                            title="این تگ فقط در پیش‌نمایش دیده می‌شود"
                          >
                            {q.source_tag || 'تألیفی AI'}
                          </span>
                        </div>
                        <div className="text-[11px] font-black leading-6 text-slate-700">
                          <span className="text-slate-400">{toFarsiNumber(qi + 1)}. </span>
                          <MathText content={q.text || ''} className="font-black text-slate-700" />
                        </div>
                      </div>
                      <button type="button" onClick={() => setDraftQuestions((list) => list.filter((_, idx) => idx !== qi))} aria-label="حذف سؤال" className="text-slate-300 hover:text-rose-500">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                      {q.options.map((o, oi) => {
                        const correct = oi === Number(q.correct_option_index)
                        return (
                          <div
                            key={oi}
                            className={`flex items-start gap-1.5 rounded-xl border px-2 py-1.5 ${correct ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50/60'}`}
                          >
                            <span className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[9px] font-black ${correct ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                              {toFarsiNumber(oi + 1)}
                            </span>
                            <MathText content={o || ''} className={`min-w-0 flex-1 text-[10.5px] font-bold ${correct ? 'text-emerald-900' : 'text-slate-600'}`} />
                          </div>
                        )
                      })}
                    </div>
                    {Object.keys(q.distractors_misconception ?? {}).length > 0 && (
                      <div className="mt-1.5 space-y-0.5 rounded-xl border border-amber-100 bg-amber-50/60 px-2 py-1.5">
                        <p className="text-[9px] font-black text-amber-800">دام‌های مفهومی:</p>
                        {Object.entries(q.distractors_misconception).map(([k, t]) =>
                          t?.misconception_text ? (
                            <p key={k} className="text-[9.5px] font-medium leading-5 text-amber-700">
                              گزینهٔ {toFarsiNumber(Number(k) + 1)}: <MathText content={t.misconception_text} className="text-amber-700" />
                            </p>
                          ) : null,
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {examSaveError && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 ring-1 ring-rose-200" role="alert">{examSaveError}</p>
            )}

            <button
              type="button"
              onClick={saveExam}
              disabled={savingExam || draftQuestions.length === 0}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3 text-[12px] font-black text-white shadow-card transition hover:bg-emerald-800 disabled:opacity-50"
            >
              {savingExam ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
              ذخیره و انتشار آزمون
            </button>
          </div>
        </div>
      )}

      {/* ══════════ کشوی نتایج آزمون + تجویز ══════════ */}
      {openExam && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="my-6 w-full max-w-3xl rounded-3xl bg-white p-6 shadow-lift">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-black text-sky-700">{subjectFa(openExam.subject)} · پایهٔ {toFarsiNumber(openExam.grade ?? '—')}</p>
                <h2 className="mt-1 truncate text-[14px] font-black text-slate-800">{openExam.title}</h2>
              </div>
              <button type="button" onClick={() => setOpenExam(null)} aria-label="بستن" className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            {drawerLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[12px] font-bold text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-sky-600" /> در حال دریافت پاسخ‌نامه‌ها و تحلیل دام‌ها…
              </div>
            ) : drawerError ? (
              <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">{drawerError}</p>
            ) : (
              <>
                <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/70">
                  <table className="w-full min-w-[480px] text-right">
                    <thead>
                      <tr className="bg-slate-50/80 text-[10px] font-black text-slate-400">
                        <th className="px-4 py-2.5">دانش‌آموز</th>
                        <th className="px-4 py-2.5">نمره</th>
                        <th className="px-4 py-2.5">زمان ثبت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(examSubs?.submissions ?? []).length === 0 ? (
                        <tr><td colSpan={3} className="px-4 py-8 text-center text-[11px] font-bold text-slate-400">هنوز پاسخ‌نامه‌ای ثبت نشده است.</td></tr>
                      ) : (examSubs?.submissions ?? []).map((sub) => (
                        <tr key={sub.id} className="text-[11px]">
                          <td className="px-4 py-3 font-black text-slate-700">{sub.student_name}</td>
                          <td className="px-4 py-3 font-bold text-slate-600">{toFarsiNumber(Math.round(sub.score))} از ۱۰۰</td>
                          <td className="px-4 py-3 text-[10px] font-medium text-slate-500">{faDate(sub.submitted_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4">
                  <h3 className="flex items-center gap-1.5 text-[12px] font-black text-amber-900">
                    <Target className="h-4 w-4" /> تحلیل ریشه‌ای دام‌های تستی و تجویز جبرانی
                  </h3>
                  {(recs?.recommendations ?? []).length === 0 ? (
                    <p className="mt-2 text-[10.5px] font-medium text-amber-800/80">دامی در پاسخ‌ها پیدا نشد؛ کلاس در این آزمون دچار بدفهمیِ مشترک نیست.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {recs.recommendations.map((rec) => {
                        const key = rec.topic_id + rec.misconception_text
                        return (
                          <li key={key} className="rounded-xl bg-white p-3 ring-1 ring-amber-100">
                            {/* متنِ تحلیلیِ دام و موضوع ممکن است حاویِ لاتک باشند؛ با KaTeX رندر می‌شوند */}
                            <MathText content={`بدفهمی: ${rec.misconception_text || rec.topic_title}`} className="text-[11px] font-black text-slate-800" />
                            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1 text-[10px] font-medium text-slate-500">
                              <MathText content={`موضوع: ${rec.topic_title}`} className="text-[10px] font-medium text-slate-500" />
                              <span>· {toFarsiNumber(rec.student_count)} دانش‌آموز: {rec.affected_students.map((s) => s.student_name).join('، ')}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => applyPrescription(rec)}
                              disabled={prescribing === key}
                              className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-[10px] font-black text-white transition hover:bg-amber-700 disabled:opacity-60"
                            >
                              {prescribing === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5" />}
                              تجویز فوری فهم‌سنجی ۵ مرحله‌ای برای این دانش‌آموزان
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  {prescribeMsg && (
                    <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-[10.5px] font-black text-emerald-800 ring-1 ring-emerald-200" role="status">
                      {prescribeMsg} برای پیگیری به تب «تکالیف و فهم‌سنجی‌ها» برو.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── فاز ۵۰-ب: مودالِ پروندهٔ شناختیِ دانش‌آموز (کلیک روی نام در نقشهٔ حرارتی) ── */}
      <StudentCognitiveProfileModal
        open={Boolean(profileRow)}
        onClose={() => setProfileRow(null)}
        classroomId={activeClassroomId}
        studentRow={profileRow}
      />
    </div>
  )
}

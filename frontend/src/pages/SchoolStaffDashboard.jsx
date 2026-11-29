import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  School,
  Users,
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
  BookOpenCheck,
  CalendarClock,
  ArrowUpRight,
  Layers,
  ListChecks,
  GraduationCap,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import ExamBuilder from './ExamBuilder'
import { toFarsiNumber, subjectLabel } from '../utils/faNumbers'
import client, { friendlyError } from '../api/client'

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

const fmtFaName = (full) => full.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('‌')

const faDate = (iso) => (iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : '—')

const TABS = [
  { key: 'overview', label: 'وضعیت ادراک مفهومی و نتایج اخیر', Icon: Activity },
  { key: 'students', label: 'کلاس‌ها و دانش‌آموزان', Icon: Users },
  { key: 'assignments', label: 'تکالیف و فهم‌سنجی‌ها', Icon: ListChecks },
  { key: 'builder', label: 'طراحی آزمون', Icon: ClipboardEdit },
]

// سازگاری: بازگشت از کارنامه با state.tab === 'results' باید تبِ دانش‌آموزان را باز کند.
const normalizeTab = (value) => {
  if (value === 'results') return 'students'
  return TABS.some((t) => t.key === value) ? value : 'overview'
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

  const loadResults = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true)
    setError('')
    try {
      const { data } = await client.get('/api/teacher/student-results')
      setRows(Array.isArray(data?.students) ? data.students : [])
      setSummary(data?.summary ?? null)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadResults()
  }, [loadResults])

  const reviewCount = rows.filter((r) => ['island', 'remedial'].includes(statusKey(r))).length

  const distribution = useMemo(() => {
    const counts = { stable: 0, growing: 0, island: 0, remedial: 0, insufficient: 0 }
    rows.forEach((r) => {
      counts[statusKey(r)] += 1
    })
    const total = rows.length || 1
    return COMPREHENSION_ORDER.map((key) => ({
      key,
      count: counts[key],
      pct: Math.round((counts[key] / total) * 100),
    }))
  }, [rows])

  // میانگینِ عمقِ درک کلاس — فقط دانش‌آموزانی که آزمونِ ثبت‌شده دارند
  const depth = useMemo(() => {
    const withExam = rows.filter((r) => r.last_session_id)
    if (!withExam.length) return { key: 'insufficient', label: 'بدون داده', score: 0 }
    const avg =
      withExam.reduce((sum, r) => sum + (COMPREHENSION[statusKey(r)] ?? COMPREHENSION.insufficient).score, 0) /
      withExam.length
    const key =
      avg >= 3.5 ? 'stable' : avg >= 2.5 ? 'growing' : avg >= 1.5 ? 'island' : avg >= 0.75 ? 'remedial' : 'insufficient'
    return { key, label: COMPREHENSION[key].label, score: avg }
  }, [rows])

  const recent = useMemo(
    () =>
      rows
        .filter((r) => r.last_session_id)
        .sort((a, b) => String(b.exam_date ?? '').localeCompare(String(a.exam_date ?? '')))
        .slice(0, 6),
    [rows],
  )

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (needsReviewOnly && !['island', 'remedial'].includes(statusKey(r))) return false
      if (!needle) return true
      const haystack = [r.student?.full_name, r.student?.username, r.concept_name, subjectLabel(r)]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [rows, needsReviewOnly, query])

  const roleLabel = user?.role === 'admin' ? 'مدیر مدرسه' : user?.role === 'school_staff' ? 'کادر مدرسه' : 'دبیر'
  const displayName = user?.full_name?.trim() || user?.username || 'همکار'

  const stats = [
    {
      key: 'students',
      Icon: Users,
      value: summary ? summary.students_total : rows.length,
      label: 'دانش‌آموز فعال',
      hint: summary ? `${toFarsiNumber(summary.stable_count)} با تسلط پایدار` : 'در حال بارگذاری',
      tone: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    },
    {
      key: 'sessions',
      Icon: ClipboardCheck,
      value: summary ? summary.sessions_completed_total : 0,
      label: 'فهم‌سنجی انجام‌شده',
      hint: summary ? `${toFarsiNumber(summary.reports_last_30_days)} مورد در ۳۰ روز اخیر` : 'در حال بارگذاری',
      tone: 'bg-sky-50 text-sky-700 ring-sky-100',
    },
    {
      key: 'depth',
      Icon: TrendingUp,
      value: loading ? '…' : depth.label,
      label: 'میانگین عمق درک کلاس',
      hint: loading ? '' : 'بر پایهٔ چهار سطح رنگی',
      tone: 'bg-violet-50 text-violet-700 ring-violet-100',
      accent: true,
    },
    {
      key: 'alerts',
      Icon: AlertTriangle,
      value: reviewCount,
      label: 'هشدار بدفهمی شناسایی‌شده',
      hint: 'دانش‌آموز نیازمند بازآموزی',
      tone: 'bg-rose-50 text-rose-700 ring-rose-100',
    },
  ]

  return (
    <div className="animate-fade-up space-y-5">
      {/* ══════════ Hero ══════════ */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-bl from-emerald-700 via-emerald-700 to-teal-800 px-6 py-6 text-white shadow-lift sm:px-8">
        <div className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 right-10 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" aria-hidden />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[10px] font-black ring-1 ring-white/20">
              <School className="h-3.5 w-3.5" /> پنل {roleLabel}
            </span>
            <h1 className="mt-3 text-2xl font-black leading-9 sm:text-[28px]">سلام، {displayName} 👋</h1>
            <p className="mt-1.5 max-w-xl text-[12px] font-medium leading-6 text-emerald-50/90">
              تصویرِ زندهٔ فهمِ کلاس را این‌جا ببین؛ هر کارت فقط شواهدِ کیفی نشان می‌دهد — بدون نمره، درصد یا رتبه.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadResults(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-white/15 px-4 py-2.5 text-[12px] font-black ring-1 ring-white/20 transition hover:bg-white/25 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> به‌روزرسانی
            </button>
            <button
              type="button"
              onClick={() => setTab('students')}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-[12px] font-black text-emerald-800 shadow-card transition hover:bg-emerald-50"
            >
              <Users className="h-4 w-4" /> نتایج دانش‌آموزان
              <ChevronLeft className="h-4 w-4" />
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

      {/* ══════════ چهار کارت آمار کلیدی ══════════ */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="آمار کلیدی کلاس">
        {stats.map(({ key, Icon, value, label, hint, tone, accent }) => (
          <div
            key={key}
            className="group rounded-3xl border border-slate-200/70 bg-white p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-lift"
          >
            <div className="flex items-center justify-between">
              <span className={`inline-flex rounded-2xl p-2 ring-1 ${tone}`}>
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
                  ? 'bg-emerald-700 text-white shadow-lift'
                  : 'text-slate-500 hover:bg-emerald-50/70 hover:text-emerald-800'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={active ? 2.2 : 1.8} />
              {label}
            </button>
          )
        })}
      </div>

      {/* ══════════ تب ۱: وضعیت ادراک مفهومی + نتایج اخیر ══════════ */}
      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-5">
          {/* توزیع سطوح */}
          <section className="card space-y-4 p-5 lg:col-span-2" aria-label="توزیع سطوح درک">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[13px] font-black text-slate-800">
                <Layers className="h-[18px] w-[18px] text-emerald-700" /> توزیع سطوح درک کلاس
              </h2>
              <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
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

            <div className="rounded-2xl bg-emerald-50/60 p-3 text-[10px] font-medium leading-5 text-emerald-900 ring-1 ring-emerald-100">
              <Sparkles className="mb-1 inline h-3.5 w-3.5" /> روی هر سطح بزن تا همان گروه در تب «کلاس‌ها و
              دانش‌آموزان» فیلتر شود.
            </div>
          </section>

          {/* نتایج اخیر */}
          <section className="card p-5 lg:col-span-3" aria-label="آزمون‌های اخیر">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[13px] font-black text-slate-800">
                <CalendarClock className="h-[18px] w-[18px] text-emerald-700" /> آخرین فهم‌سنجی‌ها
              </h2>
              <button
                type="button"
                onClick={() => setTab('students')}
                className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 transition hover:text-emerald-900"
              >
                همهٔ دانش‌آموزان <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {loading ? (
              <div className="flex flex-col items-center gap-3 py-12 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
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
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[10px] font-black text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100"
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
      )}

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
          ) : rows.length === 0 ? (
            <p className="px-5 py-14 text-center text-[12px] font-bold text-slate-400">
              هنوز دانش‌آموزی در دیتابیس ثبت نشده است.
            </p>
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

      {/* ══════════ تب ۳: تکالیف و فهم‌سنجی‌های فعال ══════════ */}
      {tab === 'assignments' && (
        <div className="space-y-4">
          <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-2xl bg-emerald-50 p-2.5 text-emerald-700 ring-1 ring-emerald-100">
                <ListChecks className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[13px] font-black text-slate-800">تکالیف و فهم‌سنجی‌های فعال</h2>
                <p className="text-[10px] font-medium text-slate-400">
                  در فاز بعدی، ساخت تکلیف و پیگیریِ کلاس از همین‌جا انجام می‌شود.
                </p>
              </div>
            </div>
            <span className="chip bg-slate-100 text-slate-500 ring-1 ring-slate-200">به‌زودی</span>
          </section>

          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                Icon: BookOpenCheck,
                title: 'تکلیف مفهومی کلاس',
                text: 'انتخاب مبحث، تولید دفترچه و ارسال پیوند به دانش‌آموزان.',
              },
              {
                Icon: Activity,
                title: 'پیگیری زندهٔ کلاس',
                text: 'دیدن آزمون‌های نیمه‌تمام و یادآوری به دانش‌آموزان.',
              },
              {
                Icon: Layers,
                title: 'گروه‌بندی هوشمند',
                text: 'دسته‌بندی دانش‌آموزان بر اساس بدفهمی مشترک برای بازآموزی.',
              },
            ].map(({ Icon, title, text }) => (
              <div key={title} className="rounded-3xl border border-dashed border-slate-200 bg-white/60 p-5">
                <span className="inline-flex rounded-2xl bg-slate-50 p-2 text-slate-400 ring-1 ring-slate-100">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <p className="mt-3 text-[12px] font-black text-slate-700">{title}</p>
                <p className="mt-1 text-[10px] font-medium leading-6 text-slate-400">{text}</p>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setTab('builder')}
            className="flex w-full items-center justify-center gap-2 rounded-3xl border border-emerald-200 bg-emerald-50/60 py-4 text-[12px] font-black text-emerald-800 transition hover:bg-emerald-100"
          >
            <ClipboardEdit className="h-4 w-4" /> همین حالا یک آزمون بساز
          </button>
        </div>
      )}

      {/* ══════════ تب ۴: طراحی آزمون ══════════ */}
      {tab === 'builder' && <ExamBuilder embedded />}
    </div>
  )
}

/**
 * مودالِ «پروندهٔ شناختیِ دانش‌آموز» — فاز ۵۰-ب.
 *
 * با کلیکِ دبیر روی نامِ دانش‌آموز در نقشهٔ حرارتی باز می‌شود و دو حالت دارد:
 *  ۱) «میانگین کل (تجمیعی)» — تبِ پیش‌فرضِ فعال (selectedSessionId='all')؛
 *     رادار و نمراتِ میانگینِ همهٔ فهم‌سنجی‌های تکمیل‌شدهٔ دانش‌آموز در این کلاس.
 *  ۲) هر «فهم‌سنجیِ» خاص — با کلیک روی کپسولِ فهم‌سنجی، خلاصهٔ آماریِ فشرده
 *     (نمرهٔ کل، تراز، بج‌های جمع‌بندی)، رادار و ابعادِ پنج‌گانهٔ همان فهم‌سنجی و
 *     دکمهٔ «مشاهدهٔ کارنامه کامل و رسمی این فهم‌سنجی» نمایش داده می‌شود.
 *
 * منبعِ داده: GET /api/teacher/classrooms/{classroom_id}/students/{student_id}/cognitive-profile
 * قراردادِ پاسخ: { student: {id, full_name, ...},
 *   aggregated: {overall_score, dimensions: {intuition, representation, causality,
 *     variables, error_analysis}, sessions_count, ...},
 *   sessions: [{id, concept_title, created_at, score, tier, dimensions: {...}, ...}] }
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  X,
  Loader2,
  AlertTriangle,
  Radar,
  Printer,
  ClipboardList,
  Brain,
  Activity,
  Info,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react'
import { toFarsiNumber } from '../utils/faNumbers'
import { masteryTierOf } from '../utils/masteryTier'
import client, { friendlyError } from '../api/client'
import { CognitiveRadarChart } from './report/DimensionsSection'
import MathText from './MathText'

/** رشتهٔ تحصیلی → برچسبِ فارسی (هم‌راستا با CLASSROOM_MAJORS در بک‌اند: math/empirical). */
const MAJOR_FA = {
  math: 'ریاضی و فیزیک',
  mathematics: 'ریاضی و فیزیک',
  empirical: 'علوم تجربی',
  experimental: 'علوم تجربی',
  tajrobi: 'علوم تجربی',
}

/** پنج بُعدِ فهم — کلیدِ قراردادیِ بک‌اند (dimensions dict) + ترتیبِ رسمیِ کارنامه. */
const COG_DIMENSIONS = [
  { key: 'intuition', title: 'شهود و درک تصویر کلان', radar: 'شهود' },
  { key: 'representation', title: 'ساده‌سازی و انتقال به زبان خودمانی', radar: 'ساده‌سازی' },
  { key: 'causality', title: 'پیش‌بینی علت و معلولی رفتار پدیده', radar: 'علت‌ومعلولی' },
  { key: 'variables', title: 'تشخیص متغیر اصلی از داده‌های فریبنده', radar: 'متغیر اصلی' },
  { key: 'error_analysis', title: 'شناسایی خطا و کالبدشکافی استدلال', radar: 'کالبدشکافی خطا' },
]

/** رنگ‌بندیِ سطحِ هر بُعد — دقیقاً بر پایهٔ بازه‌های مشترکِ utils/masteryTier. */
const DIM_TIER = {
  mastered: { label: 'عالی', bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', card: 'border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-white', score: 'text-emerald-700' },
  good: { label: 'خوب', bar: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200', card: 'border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-white', score: 'text-indigo-700' },
  average: { label: 'متوسط', bar: 'bg-amber-400', chip: 'bg-amber-50 text-amber-800 ring-amber-200', card: 'border-amber-200/80 bg-gradient-to-br from-amber-50/70 via-white to-white', score: 'text-amber-700' },
  weak: { label: 'ضعیف', bar: 'bg-orange-400', chip: 'bg-orange-50 text-orange-800 ring-orange-200', card: 'border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-white', score: 'text-orange-700' },
  basic: { label: 'عدم تسلط', bar: 'bg-rose-500', chip: 'bg-rose-50 text-rose-800 ring-rose-200', card: 'border-rose-200/80 bg-gradient-to-br from-rose-50/70 via-white to-white', score: 'text-rose-700' },
  none: { label: 'بدون داده', bar: 'bg-slate-300', chip: 'bg-slate-100 text-slate-500 ring-slate-200', card: 'border-slate-200 bg-slate-50/60', score: 'text-slate-400' },
}

const dimTierKey = (score) => masteryTierOf(score)?.key ?? 'none'

/** وضعیتِ کلی — هم‌سانِ ماتریسِ شناختیِ کلاس و بازه‌های مشترکِ تسلط. */
const STATUS_META = {
  emerald: { pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500' },
  indigo: { pill: 'bg-indigo-50 text-indigo-800 ring-indigo-200', dot: 'bg-indigo-500' },
  amber: { pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-400' },
  orange: { pill: 'bg-orange-50 text-orange-800 ring-orange-200', dot: 'bg-orange-400' },
  rose: { pill: 'bg-rose-50 text-rose-800 ring-rose-200', dot: 'bg-rose-500' },
  nodata: { pill: 'bg-slate-100 text-slate-500 ring-slate-200', dot: 'bg-slate-300' },
}

const STATUS_BY_TIER = {
  mastered: STATUS_META.emerald,
  good: STATUS_META.indigo,
  average: STATUS_META.amber,
  weak: STATUS_META.orange,
  basic: STATUS_META.rose,
}

const statusMetaOf = (score) => {
  const tier = masteryTierOf(score)
  return tier ? STATUS_BY_TIER[tier.key] : STATUS_META.nodata
}

/** حکمِ هر پاسخ → استایلِ چیپ. */
const VERDICT_CHIP = {
  CORRECT: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  HALF_CORRECT: 'bg-amber-50 text-amber-800 ring-amber-200',
  WRONG: 'bg-rose-50 text-rose-800 ring-rose-200',
  INSUFFICIENT_EVIDENCE: 'bg-slate-100 text-slate-500 ring-slate-200',
}

const AVATAR_GRAD = ['from-indigo-500 to-violet-600', 'from-emerald-500 to-teal-600', 'from-amber-500 to-orange-600', 'from-sky-500 to-blue-600', 'from-rose-500 to-pink-600']

const fmtFaName = (full) =>
  String(full || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('‌')

const faDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : '—'

const cogPct = (score) =>
  typeof score === 'number' && Number.isFinite(score) ? `${toFarsiNumber(Math.round(score))}٪` : '—'

/**
 * مودالِ پروندهٔ شناختی.
 * @param {{open: boolean, onClose: Function, classroomId: string|null, studentRow: object|null}} props
 */
export default function StudentCognitiveProfileModal({ open, onClose, classroomId, studentRow }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // 'all' = نمایِ میانگینِ تجمیعی (پیش‌فرضِ فعال)؛ در غیر این صورت شناسهٔ فهم‌سنجی.
  const [selectedSessionId, setSelectedSessionId] = useState('all')
  // باز/بسته بودنِ منوی کشوییِ انتخابِ فهم‌سنجی.
  const [menuOpen, setMenuOpen] = useState(false)
  const selectRef = useRef(null)

  // ── واکشیِ پرونده هنگامِ بازشدنِ مودال ──
  useEffect(() => {
    if (!open || !classroomId || !studentRow?.student_id) return undefined
    let cancelled = false
    setLoading(true)
    setError('')
    setData(null)
    setSelectedSessionId('all')
    setMenuOpen(false)
    client
      .get(`/api/teacher/classrooms/${classroomId}/students/${studentRow.student_id}/cognitive-profile`)
      .then((res) => {
        if (!cancelled) setData(res.data)
      })
      .catch((err) => {
        if (!cancelled) setError(friendlyError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, classroomId, studentRow?.student_id])

  // ── بستن با Escape ──
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // ── بستنِ منوی کشویی با کلیکِ بیرون از آن ──
  useEffect(() => {
    if (!menuOpen) return undefined
    const onDown = (e) => {
      if (selectRef.current && !selectRef.current.contains(e.target)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  const sessions = useMemo(() => (Array.isArray(data?.sessions) ? data.sessions : []), [data])

  const selectedIndex = useMemo(
    () => (selectedSessionId === 'all' ? -1 : sessions.findIndex((s) => String(s.id) === String(selectedSessionId))),
    [sessions, selectedSessionId],
  )
  const currentSession = selectedIndex >= 0 ? sessions[selectedIndex] : null

  // جابه‌جاییِ سریع بین فهم‌سنجی‌ها بدونِ بازکردنِ منو.
  const goToSession = (delta) => {
    const next = sessions[selectedIndex + delta]
    if (next) setSelectedSessionId(next.id)
  }

  const student = data?.student
  const aggregated = data?.aggregated

  // دیتای نمایِ فعال — دقیقاً وابسته به selectedSessionId:
  // 'all' → میانگینِ تجمیعی؛ شناسهٔ فهم‌سنجی → همان فهم‌سنجی.
  const currentViewData = useMemo(() => {
    if (!data) return null
    if (selectedSessionId === 'all') return data.aggregated ?? null
    return sessions.find((s) => String(s.id) === String(selectedSessionId)) ?? null
  }, [data, selectedSessionId, sessions])
  const isSessionView = Boolean(currentViewData) && selectedSessionId !== 'all'

  // پنج بُعد در ترتیبِ کارنامه از دیکشنریِ dimensionsِ نمایِ فعال.
  const dimensions = useMemo(() => {
    const dims = currentViewData?.dimensions ?? {}
    return COG_DIMENSIONS.map((d) => ({ ...d, score: dims[d.key] ?? null }))
  }, [currentViewData])
  const statusMeta = statusMetaOf(currentViewData?.overall_score)
  const majorLabel = MAJOR_FA[student?.major] || ''

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`پروندهٔ شناختی ${studentRow?.name || 'دانش‌آموز'}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* ── هدر: نام، کلاس، رشته و تعدادِ کلِ آزمون‌ها ── */}
        <div className="relative flex items-center gap-3 border-b border-slate-100 bg-gradient-to-l from-indigo-50/70 via-white to-emerald-50/60 px-5 py-4">
          <span
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-bl text-[11px] font-black text-white ${
              AVATAR_GRAD[(studentRow?.student_id ?? 0) % AVATAR_GRAD.length]
            }`}
          >
            {fmtFaName(studentRow?.name || student?.full_name)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[14px] font-black text-slate-800">
              {studentRow?.name || student?.full_name || 'دانش‌آموز'}
            </h2>
            <p className="truncate text-[10px] font-medium text-slate-500">
              کلاس {student?.classroom_name || '—'}
              {student?.grade ? ` · پایه ${toFarsiNumber(student.grade)}` : ''}
              {majorLabel ? ` · ${majorLabel}` : ''}
              {typeof aggregated?.sessions_count === 'number'
                ? ` · ${toFarsiNumber(aggregated.sessions_count)} آزمونِ تکمیل‌شده`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-white text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
            title="بستن"
            aria-label="بستن مودال"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ── نوار ابزارِ انتخابِ فهم‌سنجی: دکمهٔ تجمیعی + منوی کشویی + پیکان‌های قبلی/بعدی ── */}
        {data && sessions.length > 0 && (
          <div
            className="flex flex-col gap-2 border-b border-slate-100 px-5 py-3 sm:flex-row sm:items-center"
            aria-label="انتخاب فهم‌سنجی"
          >
            <button
              type="button"
              aria-pressed={selectedSessionId === 'all'}
              onClick={() => {
                setSelectedSessionId('all')
                setMenuOpen(false)
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-2xl px-3.5 py-2 text-[10.5px] font-black ring-1 transition sm:shrink-0 ${
                selectedSessionId === 'all'
                  ? 'bg-indigo-600 text-white ring-indigo-600 shadow-sm'
                  : 'bg-white text-slate-600 ring-slate-200 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-800'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              <span>📊 میانگین کل (تجمیعی)</span>
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {/* منوی کشوییِ سفارشی — بدونِ اسکرول افقی و بدونِ بریدگیِ عنوان */}
              <div
                ref={selectRef}
                className="relative min-w-0 flex-1"
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && menuOpen) {
                    e.stopPropagation()
                    setMenuOpen(false)
                  }
                }}
              >
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="listbox"
                  aria-expanded={menuOpen}
                  className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-right ring-1 transition ${
                    menuOpen || currentSession
                      ? 'bg-white ring-indigo-300 shadow-sm'
                      : 'bg-white ring-slate-200 hover:ring-indigo-200'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    {currentSession ? (
                      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[9px] font-black text-indigo-700">
                          آزمون {toFarsiNumber(selectedIndex + 1)}
                        </span>
                        <span className="min-w-0 truncate text-[10.5px] font-black text-slate-800">
                          {currentSession.concept_title}
                        </span>
                        <span className="text-[9.5px] font-bold text-slate-400">{faDate(currentSession.created_at)}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-black ring-1 ${DIM_TIER[dimTierKey(currentSession.score)]?.chip || 'bg-slate-50 text-slate-600 ring-slate-200'}`}>
                          {cogPct(currentSession.score)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-[10.5px] font-black text-slate-500">انتخاب فهم‌سنجی از فهرست…</span>
                    )}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {menuOpen && (
                  <div
                    role="listbox"
                    aria-label="فهرست فهم‌سنجی‌ها"
                    className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    {sessions.map((s, i) => {
                      const active = String(s.id) === String(selectedSessionId)
                      const tierKey = dimTierKey(s.score)
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => {
                            setSelectedSessionId(s.id)
                            setMenuOpen(false)
                          }}
                          className={`mb-1 flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-right transition last:mb-0 ${
                            active ? 'bg-indigo-50 ring-1 ring-indigo-200' : 'hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[9.5px] font-black ${
                              active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {toFarsiNumber(i + 1)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block whitespace-normal break-words text-[10.5px] font-black leading-5 text-slate-800">
                              {s.concept_title}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9px] font-bold text-slate-400">
                              <span>{faDate(s.created_at)}</span>
                              <span>·</span>
                              <span className={`rounded-full px-1.5 py-0.5 ring-1 ${DIM_TIER[tierKey]?.chip || 'bg-slate-50 text-slate-600 ring-slate-200'}`}>
                                {DIM_TIER[tierKey]?.label} · {cogPct(s.score)}
                              </span>
                            </span>
                          </span>
                          {active && <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* ناوبریِ سریعِ قبلی/بعدی */}
              <button
                type="button"
                onClick={() => goToSession(-1)}
                disabled={selectedIndex <= 0}
                title="فهم‌سنجی قبلی"
                aria-label="فهم‌سنجی قبلی"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-slate-600"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => goToSession(1)}
                disabled={selectedIndex < 0 || selectedIndex >= sessions.length - 1}
                title="فهم‌سنجی بعدی"
                aria-label="فهم‌سنجی بعدی"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-slate-600"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── بدنهٔ مودال ── */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="grid place-items-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
              <p className="mt-3 text-[11px] font-bold text-slate-400">در حالِ بارگذاریِ پروندهٔ شناختی…</p>
            </div>
          ) : error ? (
            <div className="grid place-items-center py-12 text-center">
              <AlertTriangle className="h-7 w-7 text-rose-400" />
              <p className="mt-3 max-w-sm text-[11.5px] font-bold leading-6 text-slate-600">{error}</p>
            </div>
          ) : sessions.length === 0 ? (
            /* ── حالتِ خالی: دانش‌آموزی که هیچ فهم‌سنجیِ تکمیل‌شده‌ای ندارد ── */
            <div className="grid place-items-center py-12 text-center">
              <Brain className="h-9 w-9 text-slate-300" />
              <p className="mt-3 text-[12.5px] font-black text-slate-600">
                هنوز هیچ فهم‌سنجیِ تکمیل‌شده‌ای ثبت نشده است
              </p>
              <p className="mt-1 max-w-sm text-[10.5px] font-medium leading-6 text-slate-400">
                {studentRow?.name || 'این دانش‌آموز'} تاکنون آزمونِ فهم‌سنجیِ کامل‌شده‌ای در این کلاس ندارد.
                پس از نخستین فهم‌سنجی، پروندهٔ شناختی و رادارِ پنج‌بُعدی همین‌جا ساخته می‌شود.
              </p>
            </div>
          ) : currentViewData ? (
            <div className="space-y-4">
              {/* نوارِ وضعیتِ نمایِ فعال */}
              {isSessionView ? (
                /* ── خلاصهٔ آماریِ فشردهٔ فهم‌سنجیِ انتخابی ── */
                <div className="rounded-2xl border border-slate-100 bg-gradient-to-l from-indigo-50/60 via-white to-emerald-50/40 px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[24px] font-black leading-none tabular-nums text-indigo-700">
                        {cogPct(currentViewData.overall_score)}
                      </span>
                      <span className="text-[9.5px] font-bold text-slate-400">نمره کل</span>
                    </div>
                    <span className="hidden h-9 w-px bg-slate-200 sm:block" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[9px] font-bold text-slate-400">تراز عملکردی</p>
                      <p className="truncate text-[11px] font-black text-violet-700">
                        {currentViewData.tier || currentViewData.status || '—'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {([
                        ['CORRECT', 'درست'],
                        ['HALF_CORRECT', 'نیمه‌درست'],
                        ['WRONG', 'نیاز به تمرین'],
                        ['INSUFFICIENT_EVIDENCE', 'نامشخص'],
                      ]).map(([key, fa]) => {
                        const count = currentViewData.verdict_counts?.[key] ?? 0
                        if (!count) return null
                        return (
                          <span
                            key={key}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-black ring-1 ${VERDICT_CHIP[key]}`}
                          >
                            {fa}: {toFarsiNumber(count)}
                          </span>
                        )
                      })}
                    </div>
                  </div>
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] font-medium text-slate-500">
                    <ClipboardList className="h-3.5 w-3.5 text-indigo-500" />
                    <MathText text={currentViewData.concept_title} className="inline-block" />
                    <span className="text-slate-300">·</span>
                    <span>{faDate(currentViewData.created_at)}</span>
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
                  <p className="min-w-0 text-[11px] font-black text-slate-700">
                    <Activity className="ml-1 inline h-3.5 w-3.5 text-indigo-500" />
                    میانگین کل — بر پایهٔ {toFarsiNumber(aggregated?.sessions_count ?? 0)} فهم‌سنجیِ تکمیل‌شده
                  </p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black ring-1 ${statusMeta.pill}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                    {currentViewData.status}
                    <bdi className="opacity-70">({cogPct(currentViewData.overall_score)})</bdi>
                  </span>
                </div>
              )}

              {/* رادار + نمراتِ دقیقِ پنج بُعد — بلافاصله با تغییرِ تب به‌روز می‌شود */}
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
                {/* ستونِ رادار */}
                <div className="lg:col-span-5">
                  <CognitiveRadarChart
                    accent="indigo"
                    items={dimensions.map((d) => ({ title: d.radar, score: d.score }))}
                  />
                </div>
                {/* ستونِ نمراتِ دقیقِ پنج بُعد */}
                <div className="space-y-2.5 lg:col-span-7">
                  {dimensions.map((d, i) => {
                    const tier = DIM_TIER[dimTierKey(d.score)]
                    return (
                      <article key={d.key} className={`rounded-2xl border p-3 ${tier.card}`}>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="min-w-0 text-[11.5px] font-black leading-5 text-slate-800">
                            <span
                              className={`ml-1.5 inline-grid h-5 w-5 translate-y-0.5 place-items-center rounded-lg text-[9px] text-white ${tier.bar}`}
                            >
                              {toFarsiNumber(i + 1)}
                            </span>
                            {d.title}
                          </h4>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[9.5px] font-black ring-1 ${tier.chip}`}
                          >
                            {tier.label}
                          </span>
                        </div>
                        <div className="mt-2">
                          <div className="mb-1 flex items-baseline justify-between">
                            <span className="text-[9.5px] font-bold text-slate-400">
                              {isSessionView ? 'درصدِ این فهم‌سنجی' : 'میانگینِ همهٔ فهم‌سنجی‌ها'}
                            </span>
                            <span className={`text-[10.5px] font-black tabular-nums ${tier.score}`}>
                              {cogPct(d.score)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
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
              </div>

              {/* ── بخشِ مخصوصِ فهم‌سنجیِ خاص: راهنمای دبیر + کارنامهٔ رسمی ── */}
              {isSessionView ? (
                <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label="راهنمای بررسی کارنامهٔ این فهم‌سنجی">
                  <p className="flex items-start gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5 text-[10.5px] font-bold leading-6 text-slate-600">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                    <span>
                      برای بررسی کالبدشکافی گام‌به‌گام سوالات، پاسخ‌های تشریحی و چاپ کارنامه رسمی، از دکمه زیر
                      استفاده کنید.
                    </span>
                  </p>
                  <Link
                    to={`/staff/report/${student?.id ?? studentRow?.student_id}/${currentViewData.id}`}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-indigo-600 to-emerald-600 px-4 py-2.5 text-[11.5px] font-black text-white shadow-sm transition hover:opacity-90"
                  >
                    <Printer className="h-4 w-4" />
                    مشاهدهٔ کارنامه کامل و رسمی این فهم‌سنجی
                  </Link>
                </section>
              ) : (
                /* ── در نمایِ میانگین: خلاصهٔ گواهیِ آخرین تحلیل ── */
                sessions[0]?.executive_summary ? (
                  <p className="rounded-2xl border border-indigo-100 bg-indigo-50/50 px-4 py-3 text-[10.5px] font-bold leading-6 text-slate-600">
                    💡 جمع‌بندیِ آخرین تحلیل (
                    <MathText text={sessions[0].concept_title} className="inline-block" />
                    ): {sessions[0].executive_summary}
                  </p>
                ) : null
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Flag,
  GraduationCap,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  UserRound,
  X,
  Zap,
} from 'lucide-react'
import client, { friendlyError } from '../api/client'
import { toFarsiNumber, subjectFa } from '../utils/faNumbers'

/** نرخِ تخمینیِ دلار به تومان — فقط برای نمایشِ تقریبیِ هزینهٔ هوش مصنوعی. */
const USD_TO_TOMAN_RATE = 100000

const SCHOOL_TYPE_LABEL = {
  public: 'دولتی',
  private: 'غیردولتی',
  sampad: 'تیزهوشان',
  nemooneh: 'نمونه دولتی',
}

const GENDER_LABEL = { boys: 'پسرانه', girls: 'دخترانه', mixed: 'مختلط' }

const MAJOR_LABEL = { math: 'ریاضی', empirical: 'تجربی' }

const GRADE_WORD = { 10: 'دهم', 11: 'یازدهم', 12: 'دوازدهم' }

const TICKET_TYPE_LABEL = {
  bug: 'خطای فنی',
  question_issue: 'اشکال در سؤال',
  cooperation: 'درخواست همکاری',
  suggestion: 'پیشنهاد',
  other: 'سایر',
}

const TICKET_TYPE_TONE = {
  bug: 'bg-rose-50 text-rose-700 ring-rose-200',
  question_issue: 'bg-amber-50 text-amber-800 ring-amber-200',
  cooperation: 'bg-sky-50 text-sky-700 ring-sky-200',
  suggestion: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  other: 'bg-slate-100 text-slate-600 ring-slate-200',
}

const TICKET_STATUS_META = {
  pending: { label: 'در انتظار بررسی', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  investigating: { label: 'در حال بررسی', tone: 'bg-sky-50 text-sky-700 ring-sky-200' },
  resolved: { label: 'حل‌شده', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
}

const TICKET_FILTERS = [
  { key: 'all', label: 'همه' },
  { key: 'pending', label: 'در انتظار' },
  { key: 'investigating', label: 'در حال بررسی' },
  { key: 'resolved', label: 'حل‌شده' },
]

const faNum = (v) => toFarsiNumber(Number(v ?? 0))

const faDecimal = (v, digits = 4) =>
  toFarsiNumber(Number(v ?? 0).toFixed(digits)).replace('.', '٫')

const faToman = (usd) =>
  toFarsiNumber(Math.round(Number(usd ?? 0) * USD_TO_TOMAN_RATE).toLocaleString('en-US'))

const faDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'medium' }) : '—'

const gradeFa = (g) => GRADE_WORD[Number(g)] ?? toFarsiNumber(g)

function StatCard({ emoji, label, value, hint, accent }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/20 bg-white/10 px-4 py-3.5 ring-1 ring-white/10 backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className={`grid h-9 w-9 place-items-center rounded-xl text-[17px] ${accent}`}>{emoji}</span>
        <span className="text-[10px] font-black text-indigo-100/70">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-black leading-none text-white">{value}</p>
      {hint && <p className="mt-1.5 text-[10.5px] font-bold text-indigo-100/75">{hint}</p>}
    </div>
  )
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm">
      <div
        className={`my-6 w-full rounded-3xl bg-white p-6 shadow-lift ${wide ? 'max-w-5xl' : 'max-w-lg'}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-black text-brand-900">{title}</h3>
            {subtitle && <p className="mt-1 text-[11.5px] font-medium text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  )
}

const thCls = 'px-4 py-2.5 whitespace-nowrap'
const tdCls = 'px-4 py-3 whitespace-nowrap'

export default function SuperAdminDashboard() {
  const [overview, setOverview] = useState(null)
  const [schools, setSchools] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState('')

  // ── تبِ تیکت‌های پشتیبانی ──
  const [activeTab, setActiveTab] = useState('schools')
  const [tickets, setTickets] = useState([])
  const [ticketStats, setTicketStats] = useState(null)
  const [ticketsLoading, setTicketsLoading] = useState(false)
  const [ticketsError, setTicketsError] = useState('')
  const [ticketFilter, setTicketFilter] = useState('all')
  const [ticketBusyId, setTicketBusyId] = useState(null)
  const [expandedTicketId, setExpandedTicketId] = useState(null)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailSchool, setDetailSchool] = useState(null)
  const [detailData, setDetailData] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailTab, setDetailTab] = useState('classes')

  const showToast = useCallback((message) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [overviewRes, schoolsRes] = await Promise.all([
        client.get('/api/super-admin/overview'),
        client.get('/api/super-admin/schools'),
      ])
      setOverview(overviewRes.data)
      setSchools(Array.isArray(schoolsRes.data) ? schoolsRes.data : [])
    } catch (err) {
      setError(friendlyError(err, 'دریافتِ آمارِ پلتفرم ناموفق بود.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const loadTickets = useCallback(async (statusValue) => {
    setTicketsLoading(true)
    setTicketsError('')
    try {
      const params = { limit: 100 }
      if (statusValue && statusValue !== 'all') params.status_filter = statusValue
      const { data } = await client.get('/api/super-admin/tickets', { params })
      setTickets(Array.isArray(data?.tickets) ? data.tickets : [])
      setTicketStats(data?.stats ?? null)
    } catch (err) {
      setTicketsError(friendlyError(err))
      setTickets([])
    } finally {
      setTicketsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'tickets') loadTickets(ticketFilter)
  }, [activeTab, ticketFilter, loadTickets])

  const setTicketStatus = async (ticket, nextStatus) => {
    if (!ticket || ticketBusyId) return
    setTicketBusyId(ticket.id)
    try {
      await client.patch(`/api/super-admin/tickets/${ticket.id}/status`, { status: nextStatus })
      showToast('وضعیتِ تیکت به‌روزرسانی شد.')
      await loadTickets(ticketFilter)
    } catch (err) {
      showToast(friendlyError(err))
    } finally {
      setTicketBusyId(null)
    }
  }

  const filteredSchools = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return schools
    return schools.filter((school) =>
      [school.name, school.province, school.city]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    )
  }, [schools, query])

  const openDetail = async (school) => {
    setDetailSchool(school)
    setDetailData(null)
    setDetailTab('classes')
    setDetailOpen(true)
    setDetailLoading(true)
    try {
      const res = await client.get(`/api/super-admin/schools/${school.id}`)
      setDetailData(res.data)
    } catch (err) {
      showToast(friendlyError(err, 'دریافتِ جزئیاتِ مدرسه ناموفق بود.'))
      setDetailOpen(false)
    } finally {
      setDetailLoading(false)
    }
  }

  const copyJoinCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
      showToast(`کد دعوت ${code} کپی شد.`)
    } catch {
      showToast(`کد دعوت: ${code}`)
    }
  }

  const totals = overview ?? {}
  const totalTestsAndDiagnostics =
    Number(totals.total_exams_created ?? 0) +
    Number(totals.total_diagnostics_generated ?? 0) +
    Number(totals.total_diagnostic_sessions ?? 0)

  return (
    <div className="animate-fade-up space-y-5">
      {/* ── هدرِ مدیریتِ کلِ پلتفرم ── */}
      <section className="relative overflow-hidden rounded-4xl border border-indigo-300/30 bg-gradient-to-bl from-indigo-700 via-indigo-800 to-slate-900 px-6 py-7 text-white shadow-lift sm:px-9">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 animate-breathe rounded-full bg-indigo-400/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-20 bottom-0 h-60 w-60 animate-breathe rounded-full bg-sky-300/20 blur-3xl"
          style={{ animationDelay: '1.2s' }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[10.5px] font-black text-indigo-50 ring-1 ring-white/25 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" /> داشبوردِ مدیرِ کلِ پلتفرم
            </span>
            <h1 className="mt-3 text-2xl font-black leading-snug sm:text-[30px]">
              پایشِ کلانِ مدارس و مصرفِ هوش مصنوعی
            </h1>
            <p className="mt-2 max-w-2xl text-[12px] font-bold leading-6 text-indigo-100/90">
              تصویرِ یکجا از همهٔ مدارس، دانش‌آموزان، دبیران، آزمون‌ها و هزینهٔ فراخوانیِ مدل‌ها.
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-3.5 py-2 text-[12px] font-black text-white ring-1 ring-white/25 transition hover:bg-white/25"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> به‌روزرسانی
          </button>
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard
            emoji="🏫"
            label="مدارس فعال"
            value={faNum(totals.total_schools)}
            hint={`${faNum(totals.total_classrooms)} کلاس`}
            accent="bg-indigo-400/25"
          />
          <StatCard
            emoji="👥"
            label="دانش‌آموزان کل"
            value={faNum(totals.total_students)}
            hint="ثبت‌نام‌شده در پلتفرم"
            accent="bg-emerald-400/25"
          />
          <StatCard
            emoji="👨‍🏫"
            label="دبیران کل"
            value={faNum(totals.total_teachers)}
            hint="دبیرانِ فعال"
            accent="bg-sky-400/25"
          />
          <StatCard
            emoji="📝"
            label="آزمون‌ها و فهم‌سنجی‌ها"
            value={faNum(totalTestsAndDiagnostics)}
            hint={`${faNum(totals.total_exams_created)} آزمون تستی · ${faNum(
              totals.total_diagnostics_generated
            )} دفترچهٔ دبیر · ${faNum(totals.total_diagnostic_sessions)} فهم‌سنجی تکمیل‌شده`}
            accent="bg-amber-400/25"
          />
          <StatCard
            emoji="⚡"
            label="مصرف و هزینهٔ هوش مصنوعی"
            value={
              <span dir="ltr" className="font-black">
                ${faDecimal(totals.total_ai_cost_usd, 4)}
              </span>
            }
            hint={
              <>
                ≈ {faNum(totals.total_ai_cost_toman ?? Math.round((totals.total_ai_cost_usd ?? 0) * (totals.usd_rate_toman ?? USD_TO_TOMAN_RATE))).toLocaleString('en-US')} تومان
                <br />
                <span className="text-indigo-100/60">
                  (بر اساس نرخ روز دلار: {faNum(totals.usd_rate_toman ?? USD_TO_TOMAN_RATE).toLocaleString('en-US')} تومان)
                </span>
                <br />
                {faNum(totals.total_ai_generation_calls)} فراخوانی
              </>
            }
            accent="bg-fuchsia-400/25"
          />
        </div>
      </section>

      {/* ── تب‌های داشبورد ── */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/70 bg-white p-1.5 shadow-soft">
        {[
          { key: 'schools', label: 'مدارسِ پلتفرم', Icon: Building2 },
          { key: 'tickets', label: 'تیکت‌های پشتیبانی', Icon: MessageSquare },
        ].map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            aria-pressed={activeTab === key}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-black transition ${
              activeTab === key
                ? 'bg-indigo-600 text-white shadow-card'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" /> {label}
            {key === 'tickets' && Number(ticketStats?.pending ?? 0) > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9.5px] font-black text-amber-950">
                {faNum(ticketStats.pending)}
              </span>
            )}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] font-bold text-rose-700">
          {error}
        </div>
      )}

      {/* ── جست‌وجو و فیلتر ── */}
      {activeTab === 'schools' && (
      <section className="rounded-3xl border border-slate-200/70 bg-white p-4 shadow-soft sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-black text-brand-900">مدارسِ پلتفرم</h2>
            <p className="mt-1 text-[11.5px] font-medium text-slate-500">
              جست‌وجو بر اساسِ نامِ مدرسه، استان یا شهر
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="نام مدرسه، استان یا شهر…"
              className="input w-full pr-10"
              aria-label="جست‌وجوی مدرسه"
            />
          </div>
        </div>

        {loading ? (
          <div className="mt-4 grid gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
        ) : filteredSchools.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center text-[12.5px] font-bold text-slate-500">
            {query.trim()
              ? 'مدرسه‌ای با این عبارت یافت نشد.'
              : 'هنوز مدرسه‌ای در پلتفرم ثبت نشده است.'}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/70">
            <table className="w-full min-w-[1080px] text-right">
              <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                <tr>
                  <th className={thCls}>نام مدرسه</th>
                  <th className={thCls}>شهر و استان</th>
                  <th className={thCls}>تعداد کلاس‌ها</th>
                  <th className={thCls}>دانش‌آموزان</th>
                  <th className={thCls}>دبیران</th>
                  <th className={thCls}>آزمون‌های تستی</th>
                  <th className={thCls}>فهم‌سنجی‌های عمیق</th>
                  <th className={thCls}>دفعات و هزینهٔ هوش مصنوعی</th>
                  <th className={thCls}>عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                {filteredSchools.map((school) => (
                  <tr key={school.id} className="transition hover:bg-slate-50/70">
                    <td className={tdCls}>
                      <div className="flex items-center gap-2">
                        <span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-black text-brand-900">{school.name || '—'}</p>
                          <p className="mt-0.5 text-[10px] font-bold text-slate-400">
                            {SCHOOL_TYPE_LABEL[school.school_type] ?? 'دولتی'} ·{' '}
                            {GENDER_LABEL[school.gender] ?? 'مختلط'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={tdCls}>
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {[school.city, school.province].filter(Boolean).join('، ') || '—'}
                      </span>
                    </td>
                    <td className={tdCls}>{faNum(school.classrooms_count)}</td>
                    <td className={tdCls}>{faNum(school.students_count)}</td>
                    <td className={tdCls}>{faNum(school.teachers_count)}</td>
                    <td className={tdCls}>
                      <span className="font-black text-slate-800">{faNum(school.exams_count)}</span>
                      <span className="mr-1 text-[10.5px] font-bold text-slate-400">
                        ({faNum(school.exam_submissions_count)} پاسخنامه)
                      </span>
                    </td>
                    <td className={tdCls}>
                      <span className="font-black text-slate-800">
                        {faNum(school.diagnostic_sessions_count)}
                      </span>
                      <span className="mr-1 text-[10.5px] font-bold text-emerald-600">
                        (تکمیل‌شده از {faNum(school.diagnostic_sessions_total)} اجرا)
                      </span>
                    </td>
                    <td className={tdCls}>
                      <div className="flex flex-col gap-0.5">
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <Zap className="h-3.5 w-3.5 text-fuchsia-500" />
                          {faNum(school.ai_usage?.total_ai_calls)} فراخوانی
                        </span>
                        <span dir="ltr" className="text-[11px] font-black text-fuchsia-700">
                          ${faDecimal(school.ai_usage?.total_cost_usd, 4)}
                        </span>
                      </div>
                    </td>
                    <td className={tdCls}>
                      <button
                        type="button"
                        onClick={() => openDetail(school)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-[11.5px] font-black text-white transition hover:bg-indigo-700"
                      >
                        بررسی و جزئیات
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* ── تبِ تیکت‌های پشتیبانی ── */}
      {activeTab === 'tickets' && (
        <section className="space-y-4">
          <div className="rounded-3xl border border-slate-200/70 bg-white p-4 shadow-soft sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-black text-brand-900">تیکت‌های پشتیبانی</h2>
                <p className="mt-1 text-[11.5px] font-medium text-slate-500">
                  پیام‌های «ارتباط با ما» و گزارش‌های اشکالِ سؤال؛ با فیلترِ وضعیت و مشاهدهٔ متنِ سؤال.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadTickets(ticketFilter)}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2 text-[11.5px] font-black text-slate-600 transition hover:bg-slate-50"
              >
                <RefreshCw className={`h-4 w-4 ${ticketsLoading ? 'animate-spin' : ''}`} /> به‌روزرسانی
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {TICKET_FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTicketFilter(key)}
                  aria-pressed={ticketFilter === key}
                  className={`rounded-2xl border px-3 py-2.5 text-right transition ${
                    ticketFilter === key
                      ? 'border-indigo-300 bg-indigo-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-[10.5px] font-black text-slate-500">{label}</span>
                  <span className="mt-1 block text-[17px] font-black leading-none text-brand-900">
                    {faNum(ticketStats?.[key] ?? 0)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {ticketsLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white py-16 text-[13px] font-bold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" /> در حال دریافتِ تیکت‌ها…
            </div>
          ) : ticketsError ? (
            <div className="flex flex-col items-center gap-3 rounded-3xl border border-rose-200 bg-rose-50 py-12 text-center">
              <Loader2 className="h-7 w-7 text-rose-500" />
              <p className="text-[13px] font-bold text-rose-700">{ticketsError}</p>
              <button
                type="button"
                onClick={() => loadTickets(ticketFilter)}
                className="rounded-2xl bg-white px-4 py-2 text-[12px] font-black text-rose-700 ring-1 ring-rose-200"
              >
                تلاش دوباره
              </button>
            </div>
          ) : tickets.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white py-16 text-center">
              <MessageSquare className="h-8 w-8 text-slate-300" />
              <p className="text-[14px] font-black text-slate-600">تیکتی در این وضعیت وجود ندارد.</p>
              <p className="text-[12px] text-slate-400">با تغییرِ فیلترِ وضعیت، تیکت‌های دیگر را ببینید.</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {tickets.map((ticket) => {
                const statusMeta = TICKET_STATUS_META[ticket.status] ?? TICKET_STATUS_META.pending
                const typeTone = TICKET_TYPE_TONE[ticket.ticket_type] ?? TICKET_TYPE_TONE.other
                const busy = ticketBusyId === ticket.id
                const expanded = expandedTicketId === ticket.id
                return (
                  <article
                    key={ticket.id}
                    className="rounded-3xl border border-slate-200/70 bg-white p-4 shadow-soft"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1 ${typeTone}`}>
                          <Flag className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-black text-brand-900">
                            {ticket.title || TICKET_TYPE_LABEL[ticket.ticket_type] || 'تیکت'}
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-400">
                            <span className={`rounded-lg px-1.5 py-0.5 ring-1 ${typeTone}`}>
                              {ticket.ticket_type_fa || TICKET_TYPE_LABEL[ticket.ticket_type]}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {faDate(ticket.created_at)}
                            </span>
                            {ticket.contact_info && (
                              <span className="inline-flex items-center gap-1" dir="ltr">
                                <Mail className="h-3 w-3" /> {ticket.contact_info}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ring-1 ${statusMeta.tone}`}>
                        {ticket.status_fa || statusMeta.label}
                      </span>
                    </div>

                    <p className="mt-3 whitespace-pre-line rounded-2xl bg-slate-50/80 px-3.5 py-3 text-[12px] font-medium leading-6 text-slate-700">
                      {ticket.message}
                    </p>

                    {ticket.question_id && (
                      <div className="mt-2.5 rounded-2xl border border-amber-100 bg-amber-50/50 px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedTicketId(expanded ? null : ticket.id)}
                          className="flex w-full items-center justify-between gap-2 text-[10.5px] font-black text-amber-800"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <Flag className="h-3.5 w-3.5 shrink-0" /> سؤالِ گزارش‌شده ·
                            <span dir="ltr" className="truncate font-mono">{ticket.question_id}</span>
                          </span>
                          <span className="shrink-0 text-amber-700">{expanded ? 'بستن' : 'متنِ سؤال'}</span>
                        </button>
                        {expanded && (
                          <p className="mt-2 whitespace-pre-line border-t border-amber-200/70 pt-2 text-[11.5px] font-medium leading-6 text-amber-950">
                            {ticket.question_context || 'متنِ سؤال در گزارش ثبت نشده است.'}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || ticket.status === 'pending'}
                        onClick={() => setTicketStatus(ticket, 'pending')}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-[10.5px] font-black text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      >
                        در انتظار
                      </button>
                      <button
                        type="button"
                        disabled={busy || ticket.status === 'investigating'}
                        onClick={() => setTicketStatus(ticket, 'investigating')}
                        className="rounded-xl bg-sky-600 px-3 py-1.5 text-[10.5px] font-black text-white transition hover:bg-sky-700 disabled:opacity-40"
                      >
                        در حال بررسی
                      </button>
                      <button
                        type="button"
                        disabled={busy || ticket.status === 'resolved'}
                        onClick={() => setTicketStatus(ticket, 'resolved')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[10.5px] font-black text-white transition hover:bg-emerald-700 disabled:opacity-40"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        حل شد
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ── مودالِ بازرسیِ مدرسه ── */}
      {detailOpen && (
        <Modal
          wide
          title={detailSchool?.name || 'جزئیاتِ مدرسه'}
          subtitle={
            detailData
              ? `سازنده: ${detailData.creator?.full_name || '—'} (${detailData.creator?.username || '—'}) · تاریخِ ثبت: ${faDate(
                  detailData.school?.created_at
                )}`
              : 'در حال دریافتِ اطلاعات…'
          }
          onClose={() => setDetailOpen(false)}
        >
          {detailLoading || !detailData ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] font-bold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" /> در حال بارگذاری…
            </div>
          ) : (
            <>
              <div className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/70 bg-white p-1.5 shadow-soft">
                {[
                  { key: 'classes', label: 'کلاس‌ها و کدهای دعوت', Icon: KeyRound },
                  { key: 'teachers', label: 'دبیران و دروس تخصصی', Icon: GraduationCap },
                  { key: 'ai', label: 'لاگ تفصیلی مصرف هوش مصنوعی', Icon: Activity },
                ].map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-black transition ${
                      detailTab === key
                        ? 'bg-indigo-600 text-white shadow-card'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" /> {label}
                  </button>
                ))}
              </div>

              {detailTab === 'classes' && (
                <div className="mt-4">
                  {detailData.classrooms.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
                      هنوز کلاسی برای این مدرسه ساخته نشده است.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-slate-200/70">
                      <table className="w-full text-right">
                        <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                          <tr>
                            <th className={thCls}>نام کلاس</th>
                            <th className={thCls}>پایه</th>
                            <th className={thCls}>رشته</th>
                            <th className={thCls}>کد دعوت</th>
                            <th className={thCls}>دانش‌آموزان</th>
                            <th className={thCls}>تاریخ ساخت</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                          {detailData.classrooms.map((classroom) => (
                            <tr key={classroom.id}>
                              <td className={tdCls}>{classroom.name || '—'}</td>
                              <td className={tdCls}>{gradeFa(classroom.grade)}</td>
                              <td className={tdCls}>{MAJOR_LABEL[classroom.major] ?? '—'}</td>
                              <td className={tdCls}>
                                <button
                                  type="button"
                                  onClick={() => copyJoinCode(classroom.join_code)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[12px] font-black tracking-[0.12em] text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                                >
                                  {classroom.join_code || '—'}
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                              </td>
                              <td className={tdCls}>{faNum(classroom.students_count)}</td>
                              <td className={tdCls}>{faDate(classroom.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'teachers' && (
                <div className="mt-4">
                  {detailData.teachers.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
                      هنوز دبیری به کلاس‌های این مدرسه تخصیص نیافته است.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-slate-200/70">
                      <table className="w-full text-right">
                        <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                          <tr>
                            <th className={thCls}>دبیر</th>
                            <th className={thCls}>نام کاربری</th>
                            <th className={thCls}>دروس تخصصی</th>
                            <th className={thCls}>کلاس‌های تخصیص‌یافته</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                          {detailData.teachers.map((teacher) => (
                            <tr key={teacher.id}>
                              <td className={tdCls}>
                                <span className="inline-flex items-center gap-1.5">
                                  <UserRound className="h-4 w-4 text-indigo-500" />
                                  {teacher.full_name || '—'}
                                </span>
                              </td>
                              <td className={tdCls} dir="ltr">
                                {teacher.username || '—'}
                              </td>
                              <td className={tdCls}>
                                <div className="flex flex-wrap gap-1">
                                  {(teacher.subjects ?? []).length === 0 ? (
                                    <span className="text-slate-400">—</span>
                                  ) : (
                                    teacher.subjects.map((subject) => (
                                      <span
                                        key={subject}
                                        className="rounded-lg bg-indigo-50 px-2 py-0.5 text-[10.5px] font-black text-indigo-700 ring-1 ring-indigo-100"
                                      >
                                        {subjectFa(subject) || subject}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>
                              <td className={tdCls}>
                                <div className="flex flex-wrap gap-1">
                                  {(teacher.classrooms ?? []).length === 0 ? (
                                    <span className="text-slate-400">—</span>
                                  ) : (
                                    teacher.classrooms.map((classroom) => (
                                      <span
                                        key={classroom.id}
                                        className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10.5px] font-black text-slate-600"
                                      >
                                        {classroom.name} · {gradeFa(classroom.grade)}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'ai' && (
                <div className="mt-4">
                  {detailData.ai_audit.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
                      هیچ تولیدِ فهم‌سنجی با هوش مصنوعی برای این مدرسه ثبت نشده است.
                    </div>
                  ) : (
                    <>
                      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl bg-fuchsia-50/70 px-4 py-2.5 text-[11.5px] font-black text-fuchsia-800 ring-1 ring-fuchsia-100">
                        <span className="inline-flex items-center gap-1.5">
                          <ClipboardList className="h-4 w-4" /> {faNum(detailData.ai_audit.length)}{' '}
                          تولیدِ ثبت‌شده
                        </span>
                        <span dir="ltr">
                          ${faDecimal(
                            detailData.ai_audit.reduce(
                              (sum, row) => sum + Number(row.generation_cost_usd ?? 0),
                              0
                            ),
                            4
                          )}
                        </span>
                        <span>
                          ≈{' '}
                          {faToman(
                            detailData.ai_audit.reduce(
                              (sum, row) => sum + Number(row.generation_cost_usd ?? 0),
                              0
                            )
                          )}{' '}
                          تومان
                        </span>
                      </div>
                      <div className="overflow-x-auto rounded-2xl border border-slate-200/70">
                        <table className="w-full text-right">
                          <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                            <tr>
                              <th className={thCls}>تاریخ</th>
                              <th className={thCls}>مبحثِ تولیدشده</th>
                              <th className={thCls}>دبیر</th>
                              <th className={thCls}>مدل هوش مصنوعی</th>
                              <th className={thCls}>هزینه (دلار)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                            {detailData.ai_audit.map((row) => (
                              <tr key={row.id}>
                                <td className={tdCls}>{faDate(row.created_at)}</td>
                                <td className={tdCls}>
                                  <span className="font-black text-brand-900">
                                    {row.topic_title || row.title || '—'}
                                  </span>
                                  {row.subject && (
                                    <span className="mr-1.5 text-[10.5px] font-bold text-slate-400">
                                      ({subjectFa(row.subject) || row.subject})
                                    </span>
                                  )}
                                </td>
                                <td className={tdCls}>{row.teacher_name || '—'}</td>
                                <td className={tdCls}>
                                  <span
                                    dir="ltr"
                                    className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-bold text-slate-600"
                                  >
                                    {row.model_name || '—'}
                                  </span>
                                </td>
                                <td className={tdCls} dir="ltr">
                                  ${faDecimal(row.generation_cost_usd, 4)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </Modal>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-2xl bg-slate-900 px-5 py-3 text-[12.5px] font-black text-white shadow-lift">
          <span className="inline-flex items-center gap-2">
            <Check className="h-4 w-4 text-emerald-400" /> {toast}
          </span>
        </div>
      )}
    </div>
  )
}

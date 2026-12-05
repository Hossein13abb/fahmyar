import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Flag,
  Loader2,
  MinusCircle,
  Printer,
  Send,
  XCircle,
} from 'lucide-react'
import client, { friendlyError } from '../api/client'
import { toFarsiNumber, subjectFa } from '../utils/faNumbers'
import MathText from '../components/MathText'
import ReportQuestionModal from '../components/cognitive/ReportQuestionModal'
import PrintExamResult from '../print/PrintExamResult.jsx'

/** کارتِ مرورِ یک سؤال در کارنامهٔ تحلیلی — وضعیت، گزینه‌ها، دام و پاسخِ تشریحی. */
function ReviewCard({ q, i }) {
  // correctIdx/pickedIdx از قبل در stats (از per_question پس از submit) حل شده‌اند
  const correctIdx = q.correctIdx ?? -1
  const selectedIdx = q.pickedIdx ?? -1
  const status = !q.answered
    ? { icon: <MinusCircle className="h-4 w-4" />, text: 'بدون پاسخ', cls: 'bg-slate-100 text-slate-600' }
    : q.is_correct
      ? { icon: <CheckCircle2 className="h-4 w-4" />, text: 'پاسخ درست', cls: 'bg-emerald-50 text-emerald-800' }
      : { icon: <XCircle className="h-4 w-4" />, text: 'پاسخ نادرست', cls: 'bg-rose-50 text-rose-800' }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4">
      {/* سرِ کارت: شماره + نشانِ وضعیت + انتخابِ دانش‌آموز */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-[10.5px] font-black text-white">
          {toFarsiNumber(i + 1)}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9.5px] font-black ${status.cls}`}>
          {status.icon}
          {status.text}
        </span>
        {q.answered && Number.isInteger(selectedIdx) && (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[9.5px] font-black text-slate-600">
            انتخاب شما: گزینهٔ {toFarsiNumber(selectedIdx + 1)}
          </span>
        )}
        {!q.is_correct && q.trap && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[9.5px] font-black text-amber-800 ring-1 ring-amber-200">
            <AlertTriangle className="h-3 w-3" /> دام مفهومی
          </span>
        )}
      </div>

      {/* صورتِ سؤال */}
      <div className="mt-2.5 text-[13px] font-black leading-7 text-slate-800">
        <MathText content={q.text} />
      </div>

      {/* گزینه‌ها با نشانِ «انتخاب شما» و تیکِ پاسخِ صحیح */}
      <div className="mt-3 grid gap-1.5">
        {(q.options ?? []).map((opt, oi) => {
          const isCorrect = oi === correctIdx
          const isPicked = Boolean(q.answered) && oi === selectedIdx
          return (
            <div
              key={oi}
              className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-[12px] font-bold ${
                isCorrect
                  ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900'
                  : isPicked
                    ? 'border-rose-300 bg-rose-50/80 text-rose-900'
                    : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9.5px] font-black ${
                  isCorrect ? 'bg-emerald-600 text-white' : isPicked ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {toFarsiNumber(oi + 1)}
              </span>
              <MathText content={opt} className="min-w-0 flex-1" />
              {isPicked && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[8.5px] font-black text-white ${
                    isCorrect ? 'bg-emerald-600' : 'bg-rose-500'
                  }`}
                >
                  انتخاب شما
                </span>
              )}
              {isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
              {isPicked && !isCorrect && <XCircle className="h-4 w-4 shrink-0 text-rose-500" />}
            </div>
          )
        })}
      </div>

      {/* تحلیلِ دام — فقط وقتی دانش‌آموز در دام افتاده باشد */}
      {!q.is_correct && q.trap?.misconception_text && (
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-3.5 py-3">
          <p className="text-[10.5px] font-black text-amber-900">⚠️ تحلیل دام مفهومی طراح</p>
          <MathText content={q.trap.misconception_text} className="mt-1 text-[11.5px] leading-6 text-amber-900/90" />
        </div>
      )}

      {/* پاسخ تشریحی */}
      {String(q.explanation || '').trim() && (
        <div className="math-content mt-2.5 rounded-2xl border border-violet-100 bg-violet-50/60 px-3.5 py-3">
          <p className="text-[10.5px] font-black text-violet-900">💡 راه حل تشریحی</p>
          <MathText content={q.explanation} className="mt-1 text-[11.5px] leading-6 text-slate-700" />
        </div>
      )}
    </div>
  )
}

/** آزمون تستیِ آنلاین — تایمر، ناوبریِ سؤال، بازبینی و ثبتِ نهایی. */
export default function ExamPlayer() {
  const { examId } = useParams()
  const navigate = useNavigate()

  const [exam, setExam] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [result, setResult] = useState(null)
  const [remaining, setRemaining] = useState(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [printReport, setPrintReport] = useState(false)
  const submittedRef = useRef(false)

  useEffect(() => {
    let alive = true
    client
      .get(`/api/exams/${examId}`)
      .then(({ data }) => alive && setExam(data))
      .catch((err) => alive && setError(friendlyError(err)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [examId])

  const questions = useMemo(() => exam?.questions ?? [], [exam])
  const total = questions.length
  const answeredCount = Object.keys(answers).length
  const current = total ? questions[index] : null

  // کارنامهٔ تحلیلی — آمارها، درصد با نمرهٔ منفی و ترازِ مفهومی از پاسخِ submit
  const stats = useMemo(() => {
    if (!result) return null
    // کلید و انتخابِ دانش‌آموز فقط پس از submit (از پاسخِ سرور) در کارنامه خوانده می‌شود
    const perQ = (result.per_question ?? []).map((q) => ({
      ...q,
      correctIdx: q.correct_option_index ?? null,
      pickedIdx: q.selected_option ?? null,
    }))
    const totalQ = result.total_questions || perQ.length || total
    const correct = perQ.filter((q) => q.answered && q.is_correct).length
    const wrong = perQ.filter((q) => q.answered && !q.is_correct).length
    const blank = perQ.filter((q) => !q.answered).length
    const traps = (result.detected_misconceptions ?? []).length
    // نمرهٔ منفی استاندارد: هر ۳ پاسخ نادرست یک پاسخ درست را می‌سوزاند
    const burned = Math.min(Math.floor(wrong / 3), correct)
    const percent = totalQ ? Math.max(0, Math.round(((correct - burned) / totalQ) * 100)) : 0
    const tier =
      percent >= 80
        ? { label: 'قوی', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' }
        : percent >= 60
          ? { label: 'خوب', cls: 'bg-sky-50 text-sky-800 ring-sky-200' }
          : percent >= 40
            ? { label: 'متوسط', cls: 'bg-amber-50 text-amber-800 ring-amber-200' }
            : { label: 'نیازمند تمرین', cls: 'bg-rose-50 text-rose-800 ring-rose-200' }
    return { perQ, correct, wrong, blank, traps, burned, percent, tier }
  }, [result, total])

  const submit = useCallback(async () => {
    if (submittedRef.current) return
    submittedRef.current = true
    setSubmitting(true)
    setError('')
    try {
      const { data } = await client.post(`/api/exams/${examId}/submit`, { answers })
      setResult(data)
    } catch (err) {
      submittedRef.current = false
      setError(friendlyError(err))
    } finally {
      setSubmitting(false)
      setConfirming(false)
    }
  }, [answers, examId])

  // تایمر
  useEffect(() => {
    if (!exam?.duration_minutes || result) return undefined
    const deadline = Date.now() + exam.duration_minutes * 60 * 1000
    setRemaining(exam.duration_minutes * 60)
    const timer = setInterval(() => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0) {
        clearInterval(timer)
        submit()
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [exam?.duration_minutes, result, submit])

  // چاپِ کارنامه: مانتِ برگه در portal → آماده‌شدنِ فونت‌ها → window.print()
  // (همان سازوکارِ ExamBuilder؛ با afterprint برگه از DOM برداشته می‌شود)
  useEffect(() => {
    if (!printReport) return undefined
    let cancelled = false
    const openPrint = () => {
      if (!cancelled) window.print()
    }
    const timer = window.setTimeout(() => {
      if (document.fonts?.ready) document.fonts.ready.then(openPrint, openPrint)
      else openPrint()
    }, 80)
    const handleAfterPrint = () => setPrintReport(false)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [printReport])

  const mmss = (seconds) => {
    if (seconds === null) return '—'
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return toFarsiNumber(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`)
  }

  if (loading) {
    return (
      <div className="flex min-h-[22rem] flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
        <p className="text-[12px] font-bold text-slate-500">در حال آماده‌سازی آزمون…</p>
      </div>
    )
  }

  if (error && !exam) {
    const upcoming = error.includes('فعال خواهد شد')
    const closed = error.includes('به پایان رسیده')
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        {upcoming || closed ? (
          <Clock3 className={`mx-auto h-10 w-10 ${closed ? 'text-rose-500' : 'text-emerald-600'}`} />
        ) : (
          <AlertTriangle className="mx-auto h-9 w-9 text-amber-500" />
        )}
        <p className="mt-2 text-[12px] font-bold leading-7 text-amber-900">{error}</p>
        <button onClick={() => navigate('/dashboard')} className="mt-4 rounded-2xl border border-emerald-200 px-5 py-2.5 text-[11px] font-black text-emerald-800">
          بازگشت به داشبورد
        </button>
      </div>
    )
  }

  if (result && stats) {
    const dateLabel = new Date().toLocaleDateString('fa-IR')
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        {/* ── هدرِ کارنامه ── */}
        <section className="card overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-l from-emerald-50/80 via-white to-white p-5">
            <div className="min-w-0">
              <p className="text-[10.5px] font-black text-emerald-700">کارنامهٔ تحلیلی آزمون</p>
              <h1 className="mt-0.5 truncate text-[16px] font-black text-slate-800">{exam.title}</h1>
              <p className="mt-0.5 text-[10.5px] font-medium text-slate-400">
                {subjectFa(exam.subject)} <span className="text-slate-300">·</span> پایهٔ {toFarsiNumber(exam.grade ?? '—')}
              </p>
              <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black ring-1 ${stats.tier.cls}`}>
                تراز مفهومی: {stats.tier.label}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-emerald-700 px-5 py-3 text-center text-white shadow-lift">
                <p className="text-[24px] font-black leading-7">{toFarsiNumber(Math.round(result.score))}</p>
                <p className="mt-0.5 text-[9px] font-bold opacity-80">نمرهٔ تراز از ۱۰۰</p>
              </div>
              <div className="rounded-2xl bg-white px-5 py-3 text-center ring-1 ring-emerald-200">
                <p className="text-[24px] font-black leading-7 text-emerald-800">{toFarsiNumber(stats.percent)}٪</p>
                <p className="mt-0.5 text-[9px] font-bold text-slate-500">درصد عملکرد</p>
              </div>
            </div>
          </div>

          {/* چهار کارت آماری */}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-4 sm:grid-cols-4">
            <div className="rounded-2xl bg-emerald-50 px-3 py-3 text-center">
              <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-600" />
              <p className="mt-1 text-[18px] font-black text-emerald-800">{toFarsiNumber(stats.correct)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-emerald-700">پاسخ‌های درست</p>
            </div>
            <div className="rounded-2xl bg-rose-50 px-3 py-3 text-center">
              <XCircle className="mx-auto h-4 w-4 text-rose-500" />
              <p className="mt-1 text-[18px] font-black text-rose-800">{toFarsiNumber(stats.wrong)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-rose-700">پاسخ‌های نادرست</p>
            </div>
            <div className="rounded-2xl bg-slate-100 px-3 py-3 text-center">
              <MinusCircle className="mx-auto h-4 w-4 text-slate-400" />
              <p className="mt-1 text-[18px] font-black text-slate-700">{toFarsiNumber(stats.blank)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-slate-500">بدون پاسخ</p>
            </div>
            <div className="rounded-2xl bg-amber-50 px-3 py-3 text-center">
              <AlertTriangle className="mx-auto h-4 w-4 text-amber-500" />
              <p className="mt-1 text-[18px] font-black text-amber-800">{toFarsiNumber(stats.traps)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-amber-700">دام‌های مفهومی</p>
            </div>
          </div>

          {stats.burned > 0 && (
            <p className="border-t border-slate-100 px-4 py-2.5 text-[10px] font-bold text-slate-500">
              درصد عملکرد با نمرهٔ منفی محاسبه شده است: هر ۳ پاسخ نادرست یک پاسخ درست را می‌سوزاند
              ({toFarsiNumber(stats.burned)} پاسخ درستِ شما سوخت).
            </p>
          )}
          <p className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[10px] font-medium leading-5 text-slate-500">
            نتیجه برای دبیرت ارسال شد. این کارنامه فقط عملکردِ تستی را نشان می‌دهد، نه عمقِ فهم.
          </p>
        </section>

        {/* ── مرور و تحلیلِ سوال‌به‌سوال ── */}
        {stats.perQ.length > 0 && (
          <section className="card p-5">
            <h2 className="text-[14px] font-black text-slate-800">کالبدشکافی سؤالات و پاسخ تشریحی</h2>
            <p className="mt-1 text-[10.5px] font-medium text-slate-400">
              مرورِ مویرگیِ تک‌تک سؤال‌ها: انتخابِ شما، پاسخِ صحیح، دام‌های طراح و راه حلِ تشریحی
            </p>
            <div className="mt-4 space-y-3">
              {stats.perQ.map((q, i) => (
                <ReviewCard key={q.question_id ?? i} q={q} i={i} />
              ))}
            </div>
          </section>
        )}

        {/* ── دکمه‌های ناوبری ── */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate('/dashboard')}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-white px-5 py-2.5 text-[11px] font-black text-emerald-800 hover:bg-emerald-50"
          >
            بازگشت به پیشخوان <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPrintReport(true)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-700 px-5 py-2.5 text-[11px] font-black text-white hover:bg-emerald-800"
          >
            <Printer className="h-4 w-4" /> چاپ کارنامه و پاسخ‌نامه تشریحی (PDF)
          </button>
        </div>

        {/* برگهٔ چاپی — در portal به body مانت می‌شود تا قاعدهٔ print.css کار کند */}
        {printReport &&
          createPortal(<PrintExamResult exam={exam} result={result} stats={stats} dateLabel={dateLabel} />, document.body)}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-black text-emerald-700">
            {subjectFa(exam.subject)} <span className="text-slate-300">·</span> پایهٔ {toFarsiNumber(exam.grade ?? '—')}
          </p>
          <h1 className="mt-0.5 truncate text-[15px] font-black text-slate-800">{exam.title}</h1>
          <p className="mt-0.5 text-[10.5px] font-medium text-slate-400">
            {toFarsiNumber(answeredCount)} از {toFarsiNumber(total)} سؤال پاسخ داده شده
          </p>
        </div>
        <div className={`flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-[13px] font-black ring-1 ${
          remaining !== null && remaining <= 60
            ? 'bg-rose-50 text-rose-800 ring-rose-200'
            : 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        }`}>
          <Clock3 className="h-4 w-4" /> {mmss(remaining)}
        </div>
      </header>

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <p className="text-[10.5px] font-black text-slate-400">
              سؤال {toFarsiNumber(index + 1)} از {toFarsiNumber(total)}
            </p>
            {current && (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-[9.5px] font-bold text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                title="گزارش اشکال این سؤال"
              >
                <Flag className="h-3 w-3" />
                گزارش اشکال
              </button>
            )}
          </div>
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${total ? ((index + 1) / total) * 100 : 0}%` }} />
          </div>
        </div>

        {current && (
          <>
            <div className="mt-4 text-[14px] font-black leading-8 text-slate-800">
              <MathText content={current.text} />
            </div>
            <div className="mt-4 grid gap-2">
              {(current.options ?? []).map((opt, i) => {
                const picked = answers[current.id] === i
                return (
                  <label
                    key={i}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-[12.5px] font-bold transition ${
                      picked
                        ? 'border-emerald-400 bg-emerald-50/80 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-200 hover:bg-emerald-50/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`q-${current.id}`}
                      checked={picked}
                      onChange={() => setAnswers((a) => ({ ...a, [current.id]: i }))}
                      className="h-4 w-4 border-slate-300 text-emerald-700"
                    />
                    <span className="w-6 shrink-0 text-[10px] font-black text-slate-400">{toFarsiNumber(i + 1)}</span>
                    <MathText content={opt} />
                  </label>
                )
              })}
            </div>
          </>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            disabled={index === 0}
            className="rounded-xl border border-slate-200 px-4 py-2 text-[11px] font-black text-slate-600 disabled:opacity-40"
          >
            قبلی
          </button>
          {index < total - 1 ? (
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
              className="rounded-xl bg-slate-800 px-4 py-2 text-[11px] font-black text-white hover:bg-slate-900"
            >
              سؤال بعدی
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-[11px] font-black text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Send className="h-4 w-4" /> ثبت نهایی و ارسال پاسخ‌نامه
            </button>
          )}
        </div>
      </div>

      {/* ناوبریِ سؤال‌ها */}
      <div className="card p-4">
        <p className="text-[10px] font-black text-slate-400">ناوبریِ سؤال‌ها</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {questions.map((q, i) => {
            const done = answers[q.id] !== undefined
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setIndex(i)}
                className={`h-8 w-8 rounded-xl text-[10px] font-black transition ${
                  i === index
                    ? 'bg-emerald-700 text-white'
                    : done
                      ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {toFarsiNumber(i + 1)}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={submitting}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 py-2.5 text-[11px] font-black text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
        >
          <Send className="h-4 w-4" /> ثبت نهایی و ارسال پاسخ‌نامه
        </button>
      </div>

      {error && (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">
          {error}
        </p>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-lift">
            <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
            <p className="mt-3 text-[13px] font-black text-slate-800">پاسخ‌نامه ثبت نهایی شود؟</p>
            <p className="mt-1 text-[10.5px] font-medium leading-6 text-slate-500">
              {toFarsiNumber(total - answeredCount)} سؤال بی‌پاسخ مانده است. پس از ثبت، امکان ویرایش نیست.
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirming(false)} className="flex-1 rounded-xl border border-slate-200 py-2.5 text-[11px] font-black text-slate-600">
                بازبینی
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={submitting}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2.5 text-[11px] font-black text-white disabled:opacity-60"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                ثبت نهایی
              </button>
            </div>
          </div>
        </div>
      )}

      <ReportQuestionModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        questionId={current ? `quiz:${examId}:${current.id}` : `quiz:${examId}`}
        questionContext={current ? String(current.text || '') : ''}
        order={current ? index + 1 : null}
      />
    </div>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock3, Loader2, Send } from 'lucide-react'
import client, { friendlyError } from '../api/client'
import { toFarsiNumber, subjectFa } from '../utils/faNumbers'
import MathText from '../components/MathText'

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
    return (
      <div className="card mx-auto max-w-lg p-8 text-center">
        <AlertTriangle className="mx-auto h-9 w-9 text-amber-500" />
        <p className="mt-2 text-[12px] font-bold text-amber-900">{error}</p>
        <button onClick={() => navigate('/dashboard')} className="mt-4 rounded-2xl border border-emerald-200 px-5 py-2.5 text-[11px] font-black text-emerald-800">
          بازگشت به داشبورد
        </button>
      </div>
    )
  }

  if (result) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <section className="card p-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h1 className="mt-3 text-[16px] font-black text-slate-800">پاسخ‌نامه ثبت شد</h1>
          <p className="mt-1 text-[11px] font-medium text-slate-500">
            نتیجه برای دبیرت ارسال شد. این نمره فقط عملکردِ تستی را نشان می‌دهد، نه عمقِ فهم.
          </p>
          <div className="mt-5 grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-emerald-50 px-2 py-3">
              <p className="text-[18px] font-black text-emerald-800">{toFarsiNumber(Math.round(result.score))}</p>
              <p className="mt-0.5 text-[9px] font-bold text-emerald-700">نمره از ۱۰۰</p>
            </div>
            <div className="rounded-2xl bg-slate-50 px-2 py-3">
              <p className="text-[18px] font-black text-slate-800">{toFarsiNumber(result.correct_count)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-slate-500">پاسخ درست</p>
            </div>
            <div className="rounded-2xl bg-amber-50 px-2 py-3">
              <p className="text-[18px] font-black text-amber-800">{toFarsiNumber((result.detected_misconceptions ?? []).length)}</p>
              <p className="mt-0.5 text-[9px] font-bold text-amber-700">دامِ مفهومی</p>
            </div>
          </div>
          <button onClick={() => navigate('/dashboard')} className="mt-5 inline-flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-5 py-2.5 text-[11px] font-black text-white hover:bg-emerald-800">
            بازگشت به داشبورد <ArrowLeft className="h-4 w-4" />
          </button>
        </section>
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
          <p className="text-[10.5px] font-black text-slate-400">
            سؤال {toFarsiNumber(index + 1)} از {toFarsiNumber(total)}
          </p>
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
    </div>
  )
}

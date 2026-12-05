import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Flag, Loader2, Send, X } from 'lucide-react'
import client, { friendlyError } from '../../api/client'
import { toFarsiNumber } from '../../utils/faNumbers'

/** دلایلِ رایجِ ایرادِ سؤال — کاربر یکی را انتخاب می‌کند و توضیحِ کوتاه می‌نویسد. */
const REASONS = [
  { value: 'scientific', label: 'غلطِ علمی', title: 'ایرادِ علمی در سؤال' },
  { value: 'typo', label: 'اشتباهِ نگارشی', title: 'اشتباهِ نگارشی در سؤال' },
  { value: 'formula', label: 'مشکلِ فرمول/شکل', title: 'مشکلِ فرمول یا شکلِ سؤال' },
  { value: 'options', label: 'گزینه‌های نادرست', title: 'ایراد در گزینه‌ها یا پاسخِ صحیح' },
  { value: 'other', label: 'مواردِ دیگر', title: 'گزارشِ اشکالِ سؤال' },
]

/**
 * مودالِ جمع‌وجورِ «گزارش اشکالِ سؤال».
 *
 * شناسه و متنِ سؤال به‌صورتِ خودکار به بک‌اند ارسال می‌شود
 * (``POST /api/support/report-question``) تا کارشناس بدونِ پرسشِ دوباره،
 * همان سؤال را ببیند.
 */
export default function ReportQuestionModal({
  open = false,
  onClose,
  questionId,
  questionContext = '',
  order = null,
}) {
  const [reason, setReason] = useState('scientific')
  const [message, setMessage] = useState('')
  const [contact, setContact] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  // با هر بار بازشدن، فرم از نو شروع شود (وگرنه گزارشِ قبلی می‌ماند).
  useEffect(() => {
    if (!open) return
    setReason('scientific')
    setMessage('')
    setContact('')
    setError('')
    setDone(false)
    setSending(false)
  }, [open, questionId])

  const chosen = useMemo(
    () => REASONS.find((item) => item.value === reason) ?? REASONS[0],
    [reason],
  )

  if (!open) return null

  const submit = async (event) => {
    event.preventDefault()
    if (sending) return
    if (message.trim().length < 3) {
      setError('لطفاً توضیحِ کوتاهی دربارهٔ اشکالِ سؤال بنویسید.')
      return
    }
    setSending(true)
    setError('')
    try {
      const title = order
        ? `${chosen.title} — سؤال ${toFarsiNumber(order)}`
        : chosen.title
      await client.post('/api/support/report-question', {
        question_id: String(questionId || order || 'unknown'),
        title,
        message: message.trim(),
        question_context: questionContext || null,
        contact_info: contact.trim() || null,
      })
      setDone(true)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="گزارش اشکال سؤال"
    >
      <div className="w-full max-w-md rounded-3xl border border-white/40 bg-white p-5 shadow-panel">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-rose-50 text-rose-600">
              <Flag className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-[14px] font-black text-slate-800">گزارش اشکال سؤال</h3>
              <p className="mt-0.5 text-[10.5px] font-medium text-slate-500">
                {order ? `سؤال ${toFarsiNumber(order)} — ` : ''}متن و شناسهٔ سؤال خودکار پیوست می‌شود.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {done ? (
          <div className="py-6 text-center">
            <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-600" />
            <p className="mt-3 text-[13px] font-black text-emerald-900">گزارشِ شما ثبت شد</p>
            <p className="mt-1 text-[10.5px] font-medium leading-6 text-slate-500">
              سؤال برای بازبینیِ کارشناس ارسال شد. از دقتِ شما سپاسگزاریم.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-2xl bg-emerald-700 px-5 py-2.5 text-[11px] font-black text-white hover:bg-emerald-800"
            >
              بستن
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-3">
            <div>
              <p className="mb-1.5 text-[10px] font-black text-slate-500">نوعِ ایراد</p>
              <div className="flex flex-wrap gap-1.5">
                {REASONS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setReason(item.value)}
                    aria-pressed={reason === item.value}
                    className={`rounded-xl px-2.5 py-1.5 text-[10.5px] font-black transition ${
                      reason === item.value
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[10px] font-black text-slate-500" htmlFor="rq-message">
                توضیحِ کوتاه
              </label>
              <textarea
                id="rq-message"
                className="input min-h-[86px] resize-y text-[12px] leading-6"
                placeholder="مثلاً: گزینهٔ ۲ به‌جای پاسخِ درست، خودش هم غلط است…"
                value={message}
                maxLength={2000}
                onChange={(e) => setMessage(e.target.value)}
              />
              <p className="mt-1 text-left text-[9.5px] font-bold text-slate-400 tabular-nums">
                {toFarsiNumber(message.length)} / {toFarsiNumber(2000)}
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-[10px] font-black text-slate-500" htmlFor="rq-contact">
                شمارهٔ تماس (اختیاری)
              </label>
              <input
                id="rq-contact"
                className="input text-[12px]"
                inputMode="tel"
                placeholder="۰۹۱۲…"
                value={contact}
                maxLength={200}
                onChange={(e) => setContact(e.target.value)}
              />
            </div>

            {error && (
              <p className="flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-[10.5px] font-bold text-rose-700 ring-1 ring-rose-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-[11px] font-black text-slate-600"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={sending}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-[11px] font-black text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                ثبتِ گزارش
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

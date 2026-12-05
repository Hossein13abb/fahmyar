import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bug,
  CheckCircle2,
  Handshake,
  HelpCircle,
  Lightbulb,
  Loader2,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
} from 'lucide-react'
import client, { friendlyError } from '../api/client'
import { toFarsiNumber } from '../utils/faNumbers'

const TOPICS = [
  { value: 'bug', label: 'گزارش خطای فنی', Icon: Bug, hint: 'مشکلی در صفحه‌ها، ورود، ثبت پاسخ یا خروجی‌ها' },
  { value: 'question_issue', label: 'اشکال در سؤال یا کارنامه', Icon: HelpCircle, hint: 'غلط علمی، ابهام، اشتباه نگارشی یا فرمول' },
  { value: 'cooperation', label: 'درخواست همکاری', Icon: Handshake, hint: 'همکاری مدرسه، مؤسسه یا تولید محتوا' },
  { value: 'suggestion', label: 'پیشنهاد و انتقاد', Icon: Lightbulb, hint: 'ایده‌ای برای بهتر شدن فهم‌یار' },
  { value: 'other', label: 'موضوع دیگر', Icon: MessageSquare, hint: 'هر موضوعی که در دسته‌های بالا نیست' },
]

/** صفحهٔ «ارتباط با ما» — عمومی، بدون نیاز به ورود. */
export default function ContactUsView() {
  const [topic, setTopic] = useState('suggestion')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [contact, setContact] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  const current = TOPICS.find((t) => t.value === topic) ?? TOPICS[0]

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (message.trim().length < 3) {
      setError('متن پیام را کامل‌تر بنویس (حداقل ۳ نویسه).')
      return
    }
    setSending(true)
    try {
      await client.post('/api/support/ticket', {
        ticket_type: topic,
        title: title.trim(),
        message: message.trim(),
        contact_info: contact.trim() || null,
      })
      setSuccess(true)
      setTitle('')
      setMessage('')
      setContact('')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-600 transition hover:border-emerald-300 hover:text-emerald-800"
        >
          <ArrowRight className="h-3.5 w-3.5" /> بازگشت
        </Link>
        <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
          <Sparkles className="h-3 w-3" /> پاسخ‌گویی در اولین فرصت
        </span>
      </div>

      <section className="card overflow-hidden p-0">
        <div className="border-b border-slate-100 bg-gradient-to-l from-emerald-50 via-white to-teal-50 px-6 py-7">
          <h1 className="text-[20px] font-black text-emerald-950">ارتباط با ما</h1>
          <p className="mt-1.5 text-[12px] font-medium leading-7 text-slate-500">
            هر پیشنهاد، انتقاد یا گزارش خطایی که بفرستی مستقیم به تیم فهم‌یار می‌رسد.
            اگر تیکت را با شمارهٔ تماس ثبت کنی، برای پیگیری با تو تماس می‌گیریم.
          </p>
        </div>

        {success ? (
          <div className="px-6 py-10 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-3 text-[15px] font-black text-emerald-950">پیام شما ثبت شد</h2>
            <p className="mt-1.5 text-[11.5px] font-medium leading-7 text-slate-500">
              تیکت شما در صف بررسی قرار گرفت. کارشناسان در اولین فرصت آن را بررسی می‌کنند.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setSuccess(false)}
                className="rounded-2xl border border-emerald-200 bg-white px-4 py-2.5 text-[11px] font-black text-emerald-800 transition hover:bg-emerald-50"
              >
                ارسال پیام دیگر
              </button>
              <Link
                to="/"
                className="rounded-2xl bg-emerald-700 px-4 py-2.5 text-[11px] font-black text-white transition hover:bg-emerald-800"
              >
                بازگشت به فهم‌یار
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 px-6 py-6">
            <div>
              <span className="label">موضوع پیام</span>
              <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                {TOPICS.map(({ value, label, Icon, hint }) => {
                  const on = topic === value
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTopic(value)}
                      aria-pressed={on}
                      className={`flex items-start gap-2.5 rounded-2xl border p-3 text-right transition ${
                        on
                          ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-100'
                          : 'border-slate-200 bg-white hover:border-emerald-200 hover:bg-emerald-50/40'
                      }`}
                    >
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${on ? 'text-emerald-700' : 'text-slate-400'}`} />
                      <span className="min-w-0">
                        <span className={`block text-[11.5px] font-black ${on ? 'text-emerald-900' : 'text-slate-700'}`}>{label}</span>
                        <span className="mt-0.5 block text-[9.5px] font-medium leading-4 text-slate-400">{hint}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <label className="block">
              <span className="label">عنوان (اختیاری)</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={300}
                placeholder={`مثلاً ${current.label}`}
                className="input"
              />
            </label>

            <label className="block">
              <span className="label">متن پیام</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={6}
                maxLength={4000}
                required
                placeholder="مشکل یا پیشنهادت را دقیق بنویس تا سریع‌تر رسیدگی شود…"
                className="input resize-y leading-7"
              />
              <span className="mt-1 block text-[9.5px] font-bold text-slate-400">
                {toFarsiNumber(message.length)} از {toFarsiNumber(4000)} نویسه
              </span>
            </label>

            <label className="block">
              <span className="label">شمارهٔ تماس (اختیاری)</span>
              <div className="relative">
                <Mail className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300" />
                <input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  maxLength={200}
                  dir="ltr"
                  placeholder="0912… یا ایمیل"
                  className="input pr-9 text-left"
                />
              </div>
            </label>

            {error && (
              <p className="rounded-2xl bg-rose-50 px-4 py-3 text-[11px] font-bold text-rose-800 ring-1 ring-rose-200" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3 text-[12px] font-black text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? 'در حال ارسال…' : 'ارسال پیام به پشتیبانی'}
            </button>
          </form>
        )}
      </section>
    </div>
  )
}

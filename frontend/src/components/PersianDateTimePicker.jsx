import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Clock, X } from 'lucide-react'
import { toFarsiNumber } from '../utils/faNumbers'
import {
  JALALI_MONTHS,
  WEEK_DAYS,
  currentJalaliYear,
  gregorianToJalali,
  jalaliFirstWeekday,
  jalaliMonthLength,
  jalaliToGregorian,
  nowJalaliParts,
} from '../utils/jalali'

const pad2 = (n) => String(n).padStart(2, '0')

/** مقدار ISO/تاریخ → اجزای شمسی؛ در صورت خالی/نامعتبر `null`. */
function partsFromValue(value) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  const { jy, jm, jd } = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate())
  return { jy, jm, jd, hh: d.getHours(), mm: d.getMinutes() }
}

/** اجزای شمسی → رشتهٔ ISO استاندارد (UTC) */
function isoFromParts({ jy, jm, jd, hh, mm }) {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd)
  return new Date(gy, gm - 1, gd, hh, mm, 0, 0).toISOString()
}

/** نمایش فارسی: «۱۵ فروردین ۱۴۰۵ — ساعت ۰۸:۰۰» */
export function formatPersianDateTime(value) {
  const p = partsFromValue(value)
  if (!p) return ''
  return `${toFarsiNumber(p.jd)} ${JALALI_MONTHS[p.jm - 1]} ${toFarsiNumber(p.jy)} — ساعت ${toFarsiNumber(
    pad2(p.hh),
  )}:${toFarsiNumber(pad2(p.mm))}`
}

/**
 * انتخاب‌گر تاریخ و ساعت شمسی (جلالی).
 * مقدارِ دریافتی/خروجی یک رشتهٔ ISO استاندارد است تا مستقیماً به بک‌اند برود.
 */
export default function PersianDateTimePicker({
  value = '',
  onChange,
  placeholder = 'بدون محدودیت زمان',
  disabled = false,
  ariaLabel = 'انتخاب تاریخ و ساعت',
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => partsFromValue(value) ?? nowJalaliParts())
  const boxRef = useRef(null)

  const label = useMemo(() => formatPersianDateTime(value), [value])

  // با باز شدن پنل، پیش‌نویس از مقدار فعلی (یا لحظهٔ کنونی) ساخته می‌شود
  useEffect(() => {
    if (open) setDraft(partsFromValue(value) ?? nowJalaliParts())
  }, [open, value])

  // بستن با کلیک بیرون یا Escape
  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const commit = (patch) => {
    const next = { ...draft, ...patch }
    next.jd = Math.min(next.jd, jalaliMonthLength(next.jy, next.jm))
    setDraft(next)
    onChange?.(isoFromParts(next))
  }

  const clear = () => {
    onChange?.('')
    setOpen(false)
  }

  const useNow = () => {
    const now = nowJalaliParts()
    setDraft(now)
    onChange?.(isoFromParts(now))
    setOpen(false)
  }

  const years = useMemo(() => {
    const base = currentJalaliYear()
    const set = new Set([base - 1, base, base + 1, base + 2, draft.jy])
    return [...set].sort((a, b) => a - b)
  }, [draft.jy])

  const dayCount = jalaliMonthLength(draft.jy, draft.jm)
  const offset = jalaliFirstWeekday(draft.jy, draft.jm)
  const days = useMemo(() => Array.from({ length: dayCount }, (_, i) => i + 1), [dayCount])

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        className="input flex items-center justify-between gap-2 text-right disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className={`truncate ${label ? 'font-bold text-brand-900' : 'text-slate-400'}`}>
          {label || placeholder}
        </span>
        <CalendarDays className={`h-4 w-4 shrink-0 ${label ? 'text-brand-600' : 'text-slate-400'}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel}
          className="absolute right-0 z-50 mt-2 w-[19.5rem] rounded-2xl border border-slate-200 bg-white p-3 shadow-panel"
        >
          <div className="flex items-center gap-2">
            <select
              value={draft.jm}
              onChange={(e) => commit({ jm: Number(e.target.value) })}
              aria-label="ماه شمسی"
              className="input flex-1 py-2 text-[13px] font-bold"
            >
              {JALALI_MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={draft.jy}
              onChange={(e) => commit({ jy: Number(e.target.value) })}
              aria-label="سال شمسی"
              className="input w-24 py-2 text-[13px] font-bold tabular-nums"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {toFarsiNumber(y)}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-2 grid grid-cols-7 gap-1 text-center">
            {WEEK_DAYS.map((w) => (
              <span key={w} className="py-1 text-[10px] font-black text-slate-400">
                {w}
              </span>
            ))}
            {Array.from({ length: offset }).map((_, i) => (
              <span key={`pad-${i}`} />
            ))}
            {days.map((d) => {
              const active = d === draft.jd
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => commit({ jd: d })}
                  aria-pressed={active}
                  className={`rounded-xl py-1.5 text-[12.5px] font-bold tabular-nums transition ${
                    active
                      ? 'bg-brand-700 text-white shadow-sm'
                      : 'text-brand-900 hover:bg-brand-50'
                  }`}
                >
                  {toFarsiNumber(d)}
                </button>
              )
            })}
          </div>

          <div className="mt-2 flex items-center gap-2 rounded-xl bg-slate-50 px-2 py-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <select
              value={draft.hh}
              onChange={(e) => commit({ hh: Number(e.target.value) })}
              aria-label="ساعت"
              className="input w-20 py-1.5 text-center text-[13px] font-bold tabular-nums"
            >
              {Array.from({ length: 24 }, (_, i) => (
                <option key={i} value={i}>
                  {toFarsiNumber(pad2(i))}
                </option>
              ))}
            </select>
            <span className="text-[13px] font-black text-slate-400">:</span>
            <select
              value={draft.mm}
              onChange={(e) => commit({ mm: Number(e.target.value) })}
              aria-label="دقیقه"
              className="input w-20 py-1.5 text-center text-[13px] font-bold tabular-nums"
            >
              {Array.from({ length: 60 }, (_, i) => (
                <option key={i} value={i}>
                  {toFarsiNumber(pad2(i))}
                </option>
              ))}
            </select>
            <span className="ms-auto text-[10px] font-bold text-slate-400">۲۴ ساعته</span>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={useNow}
                className="rounded-xl bg-brand-50 px-2.5 py-1.5 text-[10.5px] font-black text-brand-800 transition hover:bg-brand-100"
              >
                انتخاب زمان کنونی
              </button>
              <button
                type="button"
                onClick={clear}
                className="inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-[10.5px] font-black text-slate-500 transition hover:bg-slate-100"
              >
                <X className="h-3 w-3" /> بدون محدودیت
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl bg-slate-800 px-3 py-1.5 text-[10.5px] font-black text-white transition hover:bg-slate-900"
            >
              تأیید
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

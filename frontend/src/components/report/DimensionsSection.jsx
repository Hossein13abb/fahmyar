import { AlertCircle, CheckCircle2, HelpCircle, Layers, Radar } from 'lucide-react'
import { toFarsiNumber } from '../../utils/faNumbers'

/**
 * کالبدشکافی و رادار شناختی — بخشِ یکپارچهٔ ابعاد پنج‌گانهٔ فهم.
 *
 * چرا بازنویسی شد
 * ---------------
 * پیش از این، ابعادِ پنج‌گانه فقط به‌صورتِ پنج کارتِ متنی نمایش داده
 * می‌شد و «رادار شناختی» به‌عنوانِ نمایِ کلیِ توازنِ مهارت‌ها وجود نداشت.
 * این نسخه دو نما را در یک بخشِ واحد تلفیق می‌کند:
 *   ۱. **رادار شناختی** (ستونِ راست) — نمودارِ ۵ضلعیِ ابعاد فهم که در یک
 *      نگاه توازنِ شناختی دانش‌آموز را نشان می‌دهد، همراه با میانگینِ توازن.
 *   ۲. **کارت‌های ابعاد** (ستونِ چپ) — هر یک از ۵ بعد با نمره، درصد، نوارِ
 *      پیشرفتِ رنگی و برچسبِ کالیبره‌شده (عالی/خوب/متوسط/ضعیف/عدم تسلط).
 *
 * چیدمان: ``grid grid-cols-1 lg:grid-cols-12 gap-6 items-start`` —
 * رادار ``lg:col-span-5`` و کارت‌ها ``lg:col-span-7``.
 */

const LEVEL_STYLE = {
  mastered: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
    iconClass: 'text-emerald-600',
    label: 'عالی',
    bar: 'bg-emerald-500',
    card: 'border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-white',
    dot: 'bg-emerald-500',
  },
  good: {
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: CheckCircle2,
    iconClass: 'text-sky-600',
    label: 'خوب',
    bar: 'bg-sky-500',
    card: 'border-sky-200/80 bg-gradient-to-br from-sky-50/70 via-white to-white',
    dot: 'bg-sky-500',
  },
  shaky: {
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: HelpCircle,
    iconClass: 'text-amber-600',
    label: 'متوسط',
    bar: 'bg-amber-400',
    card: 'border-amber-200/80 bg-gradient-to-br from-amber-50/70 via-white to-white',
    dot: 'bg-amber-400',
  },
  weak: {
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
    icon: HelpCircle,
    iconClass: 'text-orange-600',
    label: 'ضعیف',
    bar: 'bg-orange-400',
    card: 'border-orange-200/80 bg-gradient-to-br from-orange-50/70 via-white to-white',
    dot: 'bg-orange-400',
  },
  needs_work: {
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: AlertCircle,
    iconClass: 'text-rose-600',
    label: 'عدم تسلط',
    bar: 'bg-rose-400',
    card: 'border-rose-200/80 bg-gradient-to-br from-rose-50/70 via-white to-white',
    dot: 'bg-rose-400',
  },
}

/** نگاشتِ وضعیتِ بک‌اند به سطحِ نمایشی — فقط وقتی درصدی برای سنجش نباشد. */
const LEVEL_FROM_STATUS = {
  mastered: 'mastered',
  developing: 'shaky',
  needs_work: 'needs_work',
}

// بازه‌های ۵گانهٔ عملکرد (فاز ۵۳) — سطحِ هر کارت مستقیم از درصدِ همان بعد
// خوانده می‌شود: ≥۸۵ عالی · ≥۷۰ خوب · ≥۴۵ متوسط · ≥۲۰ ضعیف · زیرِ ۲۰ عدمِ تسلط.
const LEVEL_FROM_SCORE = [
  { min: 85, level: 'mastered' },
  { min: 70, level: 'good' },
  { min: 45, level: 'shaky' },
  { min: 20, level: 'weak' },
  { min: 0, level: 'needs_work' },
]

const levelFromScore = (pct) => {
  if (pct === null || pct === undefined) return null
  const n = Number(pct)
  if (Number.isNaN(n)) return null
  return (LEVEL_FROM_SCORE.find((b) => n >= b.min) ?? LEVEL_FROM_SCORE[LEVEL_FROM_SCORE.length - 1]).level
}

function normalize(dim, fallbackTitles) {
  // اولویت با درصدِ واقعیِ همان بعد؛ وضعیتِ بک‌اند فقط وقتی عددی نیست.
  const level =
    levelFromScore(dim.score_pct) ??
    dim.mastery_level ??
    LEVEL_FROM_STATUS[String(dim.status ?? '').toLowerCase()] ??
    null
  const style = level ? LEVEL_STYLE[level] : null
  return {
    key: dim.id ?? dim.key ?? fallbackTitles.index,
    title: dim.title ?? dim.label ?? fallbackTitles[dim.key] ?? 'مهارت ذهنی',
    subtitle: dim.subtitle ?? '',
    insight: String(dim.finding ?? dim.insight ?? '').trim(),
    level,
    style,
    score: typeof dim.score_pct === 'number' ? dim.score_pct : null,
  }
}

/** پالتِ رادار — زمردی (کارنامهٔ دانش‌آموز) و نیلی (پنلِ دبیر). */
const RADAR_ACCENTS = {
  emerald: {
    stroke: '#059669',
    fill: 'rgba(16, 185, 129, 0.18)',
    chip: 'border-emerald-100 bg-emerald-50/60',
    chipLabel: 'text-emerald-700',
    chipValue: 'text-emerald-800',
  },
  indigo: {
    stroke: '#4f46e5',
    fill: 'rgba(79, 70, 229, 0.16)',
    chip: 'border-indigo-100 bg-indigo-50/60',
    chipLabel: 'text-indigo-700',
    chipValue: 'text-indigo-800',
  },
}

/**
 * نمودارِ رادارِ ۵ضلعیِ ابعاد شناختی — مشترک میانِ کارنامه و پنلِ دبیر.
 *
 * یک SVGِ پاسخگو با viewBox که شاملِ شبکهٔ پنتاگونیِ متحدالمرکز، محورها،
 * چندضلعیِ داده و برچسبِ هر رأس است. اگر بعدی درصد نداشته باشد، در
 * محاسبهٔ میانگین شرکت نمی‌کند و رأسش روی مرکز قرار می‌گیرد.
 */
export function CognitiveRadarChart({ items, accent = 'emerald' }) {
  const tone = RADAR_ACCENTS[accent] ?? RADAR_ACCENTS.emerald
  const size = 320
  const cx = size / 2
  const cy = size / 2
  const R = 110
  const rings = 4

  // زاویهٔ هر رأس: از بالای صفحه و در جهتِ ساعتگرد.
  const angleFor = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / items.length
  const pointAt = (i, radius) => ({
    x: cx + radius * Math.cos(angleFor(i)),
    y: cy + radius * Math.sin(angleFor(i)),
  })

  const vertices = items.map((item, i) => {
    const pct = item.score ?? 0
    const r = Math.max(0, Math.min(100, pct)) / 100 * R
    return pointAt(i, r)
  })

  const dataPolygon = vertices.map((p) => `${p.x},${p.y}`).join(' ')

  // چندضلعیِ شبکه برای هر حلقه
  const ringsPolygons = Array.from({ length: rings }, (_, r) => {
    const radius = ((r + 1) / rings) * R
    return items.map((_, i) => {
      const p = pointAt(i, radius)
      return `${p.x},${p.y}`
    }).join(' ')
  })

  // محورها از مرکز به هر رأسِ بیرونی
  const axes = items.map((_, i) => pointAt(i, R))

  // میانگینِ توازن فقط از ابعادی که درصدِ واقعی دارند
  const scored = items.filter((i) => i.score !== null)
  const avg = scored.length > 0
    ? Math.round(scored.reduce((s, i) => s + Number(i.score), 0) / scored.length)
    : null

  return (
    <div className="flex flex-col items-center">
      {/* کادرِ نمودار با پس‌زمینهٔ لطیف */}
      <div className="relative w-full max-w-[320px] rounded-2xl border border-slate-200/70 bg-gradient-to-br from-slate-50 via-white to-brand-50/40 p-4">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full" role="img" aria-label="نمودار رادار شناختی">
          {/* حلقه‌های شبکه */}
          {ringsPolygons.map((points, idx) => (
            <polygon
              key={`ring-${idx}`}
              points={points}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth={1}
              strokeDasharray={idx === rings - 1 ? '0' : '3 3'}
              opacity={0.6}
            />
          ))}
          {/* محورها */}
          {axes.map((p, i) => (
            <line
              key={`axis-${i}`}
              x1={cx}
              y1={cy}
              x2={p.x}
              y2={p.y}
              stroke="#cbd5e1"
              strokeWidth={1}
              opacity={0.6}
            />
          ))}
          {/* چندضلعیِ داده */}
          <polygon
            points={dataPolygon}
            fill={tone.fill}
            stroke={tone.stroke}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {/* نقاطِ داده */}
          {vertices.map((p, i) => (
            <circle key={`pt-${i}`} cx={p.x} cy={p.y} r={3.5} fill={tone.stroke} stroke="#fff" strokeWidth={1.5} />
          ))}
          {/* برچسب‌های رأس‌ها */}
          {items.map((item, i) => {
            const p = pointAt(i, R + 24)
            const anchor = Math.abs(p.x - cx) < 4 ? 'middle' : (p.x < cx ? 'end' : 'start')
            return (
              <text
                key={`label-${i}`}
                x={p.x}
                y={p.y}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="fill-slate-600"
                style={{ fontSize: 10.5, fontWeight: 700 }}
              >
                {item.title.length > 14 ? `${item.title.slice(0, 14)}…` : item.title}
              </text>
            )
          })}
        </svg>
      </div>

      {/* میانگینِ توازن شناختی و راهنما */}
      <div className="mt-4 w-full max-w-[320px] text-center">
        {avg !== null ? (
          <div className={`rounded-xl border px-4 py-3 ${tone.chip}`}>
            <p className={`text-[10.5px] font-bold ${tone.chipLabel}`}>میانگینِ توازنِ شناختی</p>
            <p className={`mt-1 text-2xl font-black tabular-nums ${tone.chipValue}`}>
              {toFarsiNumber(avg)}٪
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
            <p className="text-[10.5px] font-bold text-slate-500">میانگینِ توازنِ شناختی</p>
            <p className="mt-1 text-base font-black text-slate-400">—</p>
          </div>
        )}
        <p className="mt-2 text-[10.5px] leading-5 text-slate-400">
          هر رأس یکی از ۵ بعدِ فهم را نشان می‌دهد؛ هرچه چندضلعی بزرگ‌تر، توازنِ شناختیِ بهتری در مهارت‌های ذهنی.
        </p>
      </div>
    </div>
  )
}

export default function DimensionsSection({ dimensions, fallbackTitles = {} }) {
  if (!Array.isArray(dimensions) || dimensions.length === 0) return null

  const items = dimensions.map((d) => normalize(d, fallbackTitles))

  return (
    <section className="card p-5 sm:p-6">
      {/* ── سربرگ ── */}
      <div className="mb-5 flex items-start gap-3 border-b border-slate-100 pb-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-emerald-600 text-white shadow-md">
          <Radar className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-black text-brand-950">
            کالبدشکافی و رادار شناختی
          </h3>
          <p className="mt-1 text-[11.5px] font-medium leading-5 text-slate-500">
            نمایِ یکپارچهٔ ابعادِ پنج‌گانهٔ فهم — رادارِ توازنِ شناختی و کارت‌هایِ تفصیلیِ هر بعد
          </p>
        </div>
      </div>

      {/* ── چیدمانِ دو ستونه: رادار (راست) + کارت‌ها (چپ) ── */}
      <div className="grid grid-cols-1 gap-6 items-start lg:grid-cols-12">
        {/* ستونِ رادار شناختی */}
        <div className="lg:col-span-5">
          <CognitiveRadarChart items={items} />
        </div>

        {/* ستونِ وضعیتِ ابعادِ پنج‌گانه */}
        <div className="lg:col-span-7">
          <div className="space-y-3">
            {items.map((item, idx) => {
              const Style = item.style
              const Icon = Style?.icon
              return (
                <article
                  key={`${item.key}-${idx}`}
                  className={`rounded-2xl border p-4 transition-colors ${
                    Style ? Style.card : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  {/* سرِ کارت: عنوان + برچسبِ سطح */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-[13px] font-black leading-6 text-brand-950">{item.title}</h4>
                      {item.subtitle && (
                        <p className="mt-0.5 text-[10.5px] font-medium leading-5 text-slate-500">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                    {Style && Icon && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-black ${Style.badge}`}
                      >
                        <Icon className={`h-3 w-3 ${Style.iconClass}`} aria-hidden="true" />
                        {Style.label}
                      </span>
                    )}
                  </div>

                  {/* نوارِ تسلط + درصد — فقط با دادهٔ واقعی */}
                  {item.level && (
                    <div className="mt-3">
                      <div className="mb-1.5 flex items-baseline justify-between">
                        <span className="text-[10px] font-bold text-slate-400">میزانِ تسلط در این آزمون</span>
                        {item.score !== null && (
                          <span className="text-[11px] font-black tabular-nums text-slate-600">
                            {toFarsiNumber(item.score)}٪
                          </span>
                        )}
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full bg-slate-200/70"
                        role="img"
                        aria-label={`میزانِ تسلط: ${Style.label}`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${Style.bar}`}
                          style={{ width: `${Math.min(100, Math.max(6, item.score ?? 0))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* تحلیل — بدونِ داده هم جملهٔ صادقانه می‌آید، نه کارتِ خالی */}
                  <p className="mt-2 text-justify text-[12px] leading-6 text-slate-600">
                    {item.insight ||
                      'برای این مهارت در این آزمون شاهدِ کافی ثبت نشد؛ درباره‌اش داوری نمی‌کنیم.'}
                  </p>
                </article>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}

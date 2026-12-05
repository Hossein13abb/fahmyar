/**
 * سطح‌بندیِ استانداردِ تسلط — تنها منبعِ حقیقت برای همهٔ کارنامه‌ها،
 * پرونده‌های شناختی و مدال‌های پنل دبیر.
 *
 * بازه‌ها (فاز ۵۳):
 *   ۸۵ تا ۱۰۰ درصد → عالی (زمردی / سبز)
 *   ۷۰ تا ۸۴ درصد  → خوب (نیلی / آبی)
 *   ۴۵ تا ۶۹ درصد  → متوسط (کهربایی / زرد)
 *   ۲۰ تا ۴۴ درصد  → ضعیف (نارنجی)
 *   زیرِ ۲۰ درصد    → عدم تسلط / پایه (رز / قرمز)
 */
export const MASTERY_TIERS = [
  { key: 'mastered', min: 85, label: 'عالی' },
  { key: 'good', min: 70, label: 'خوب' },
  { key: 'average', min: 45, label: 'متوسط' },
  { key: 'weak', min: 20, label: 'ضعیف' },
  { key: 'basic', min: 0, label: 'عدم تسلط' },
]

/** ردهٔ تسلطِ یک درصد؛ برای مقدارِ نامعتبر null برمی‌گرداند. */
export function masteryTierOf(pct) {
  if (pct === null || pct === undefined) return null
  const n = Number(pct)
  if (!Number.isFinite(n)) return null
  return MASTERY_TIERS.find((t) => n >= t.min) ?? MASTERY_TIERS[MASTERY_TIERS.length - 1]
}

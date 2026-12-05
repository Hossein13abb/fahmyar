/**
 * تبدیل ارقام لاتین به ارقام فارسی — برای نمایش تمام اعداد UI.
 * (طبق قرارداد پروژه: عدد در UI همیشه با ارقام فارسی)
 */
const FA = '۰۱۲۳۴۵۶۷۸۹'
export const toFarsiNumber = (n) => String(n ?? '').replace(/\d/g, (d) => FA[d])

/**
 * برچسب فارسی درس‌ها برای نمایش (جایگزین مقدار فنی لاتین).
 *
 * بک‌اند ممکن است اسلاگ (`geometry`)، شناسهٔ کتاب (`geometry-11`،
 * `math-12-exp`) یا نامِ رشته (`mathematics` / `experimental`) بفرستد.
 * هر سه باید به نامِ فارسیِ کتاب برسند؛ وگرنه کارتِ تاریخچه «geometry»
 * چاپ می‌کند.
 */
export const SUBJECT_FA = {
  math: 'ریاضی',
  mathematics: 'ریاضی',
  calculus: 'حسابان',
  geometry: 'هندسه',
  discrete: 'ریاضیات گسسته',
  statistics: 'آمار و احتمال',
  probability: 'آمار و احتمال',
  physics: 'فیزیک',
  chemistry: 'شیمی',
  biology: 'زیست‌شناسی',
  experimental: 'علوم تجربی',
  literature: 'ادبیات فارسی',
  english: 'زبان انگلیسی',
  arabic: 'عربی',
}

const PERSIAN_SUBJECTS = new Set(Object.values(SUBJECT_FA))

/** اسلاگ/شناسهٔ درس → نامِ فارسیِ کتاب؛ مقدارِ ناشناخته دست‌نخورده می‌ماند. */
export const subjectFa = (s) => {
  const raw = String(s ?? '').trim()
  if (!raw) return ''
  if (PERSIAN_SUBJECTS.has(raw)) return raw
  const key = raw.toLowerCase().replace(/_/g, '-')
  if (SUBJECT_FA[key]) return SUBJECT_FA[key]
  // شناسهٔ کتاب: geometry-11 ، math-12-exp ، calculus-12 ، statistics-11
  const base = key.split('-')[0]
  return SUBJECT_FA[base] ?? raw
}

/**
 * ردیف/کارتِ حاوی معلوماتِ درس → برچسبِ فارسی.
 * اولویت با `subject_label`ِ بک‌اند است (از قبل فارسی) و در نبودش
 * `subject` خام با `subjectFa` ترجمه می‌شود.
 */
export const subjectLabel = (row) =>
  subjectFa(row?.subject_label ?? row?.subject ?? '')

/**
 * فهرستِ رسمیِ دروس (اسلاگِ بک‌اند + برچسب فارسی) — قراردادِ UI فاز ۴۴؛
 * نگهبانِ این قرارداد تستِ `test_subject_options_are_official_and_translated` است.
 */
export const SUBJECT_OPTIONS = [
  { value: 'math', label: 'ریاضی' },
  { value: 'calculus', label: 'حسابان' },
  { value: 'geometry', label: 'هندسه' },
  { value: 'discrete', label: 'ریاضیات گسسته' },
  { value: 'statistics', label: 'آمار و احتمال' },
  { value: 'physics', label: 'فیزیک' },
  { value: 'chemistry', label: 'شیمی' },
  { value: 'biology', label: 'زیست‌شناسی' },
]

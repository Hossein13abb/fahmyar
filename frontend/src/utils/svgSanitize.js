/**
 * سانیتایزرِ SVG شکلِ سؤال — تک منبعِ حقیقت برای همهٔ رندرِ شکل (آزمون،
 * کارنامه، پیش‌نمایشِ سازنده و برگهٔ چاپی).
 *
 * همان قواعدِ سمتِ سرور (``_sanitize_diagram_svg``) به جاوااسکریپت:
 *   - فقط تگ‌های پایه مجازند: svg/rect/circle/line/polyline/text
 *     (هر تگ دیگر — path، g، ellipse، image و... — کل SVG را نامعتبر می‌کند)
 *   - اسکریپت/foreignObject/هندلرهای on-event و javascript: حذف یا سقوطِ کامل
 *   - تگِ بازشونده همیشه با ساختارِ کانونیکال (viewBox 400x300) جایگزین می‌شود
 *
 * خروجیِ خالی یعنی «شکلِ نامعتبر — رندر نشود».
 */
const _ALLOWED_SVG_TAGS = new Set(['svg', 'rect', 'circle', 'line', 'polyline', 'text'])
const _CANONICAL_SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="100%" height="100%">'

export const sanitizeSvg = (raw) => {
  let s = String(raw || '').trim()
  if (!s) return ''
  // فنس‌های مارک‌داون را از دور SVG بردار
  s = s.replace(/^```(?:[a-zA-Z]*)\s*/g, '').replace(/\s*```\s*$/gm, '')
  const start = s.indexOf('<svg')
  const end = s.lastIndexOf('</svg>')
  if (start === -1 || end === -1 || end < start) return '' // SVG ناتمام/خراب — رندر نمی‌شود
  s = s.slice(start, end + '</svg>'.length)
  // حذف اسکریپت/آبجکت خارجی/هندلرهای رویداد
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
  if (/\son[a-zA-Z]+\s*=/.test(s)) return ''
  if (/javascript:/i.test(s)) return ''
  // فقط تگ‌های مجاز — هر تگ دیگر کل SVG را نامعتبر می‌کند
  const tagRe = /<\/?([A-Za-z][A-Za-z0-9-]*)/g
  let m
  while ((m = tagRe.exec(s))) {
    if (!_ALLOWED_SVG_TAGS.has(m[1].toLowerCase())) return ''
  }
  // تگ بازشونده را با ساختار کانونیکال جایگزین کن
  s = s.replace(/<svg[^>]*>/i, _CANONICAL_SVG_OPEN)
  return s
}

export default sanitizeSvg

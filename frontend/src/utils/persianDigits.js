/**
 * نمایشِ سراسریِ ارقام به‌صورت فارسی.
 *
 * بسیاری از متن‌ها (نامِ کلاس، عنوان، کد، شمارش‌ها) مستقیم از دیتابیس می‌آیند و
 * ممکن است با رقمِ لاتین ذخیره شده باشند (مثلاً مدیر «102» وارد کرده باشد).
 * این ماژول هر گرهٔ متنیِ DOM را به ارقام فارسی تبدیل و تغییراتِ بعدی (رندرهای
 * React، فچ‌ها) را هم با MutationObserver دنبال می‌کند.
 *
 * مواردِ مستثنا: فیلدهای ورودی (کاربر باید بتواند رقم لاتین تایپ کند)،
 * کد/پیش‌فرمت، و فرمول‌های KaTeX (متریکِ چیدمانِ ریاضی حفظ شود).
 */
import { toFarsiNumber } from './faNumbers'

const LATIN_DIGIT = /[0-9]/

const SKIP_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  'script',
  'style',
  'code',
  'pre',
  '.katex',
  '.katex-display',
  '[data-latin-digits]',
  '[contenteditable="true"]',
].join(',')

function convertText(node) {
  const value = node.nodeValue
  if (!value || !LATIN_DIGIT.test(value)) return
  const parent = node.parentElement
  if (!parent || parent.closest(SKIP_SELECTOR)) return
  const next = toFarsiNumber(value)
  // فقط در صورتِ تغییر مقدار را می‌نویسیم تا MutationObserver دچار حلقهٔ بی‌پایان نشود.
  if (next !== value) node.nodeValue = next
}

function convertTree(node) {
  if (!node) return
  if (node.nodeType === Node.TEXT_NODE) {
    convertText(node)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  if (node.closest(SKIP_SELECTOR)) return
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) convertText(walker.currentNode)
}

/** نصبِ تبدیل‌کننده روی کلِ صفحه؛ تابعِ cleanup برمی‌گرداند. */
export function installPersianDigits(root = document.body) {
  if (!root || typeof MutationObserver === 'undefined') return () => {}

  convertTree(root)

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') convertText(record.target)
      else record.addedNodes.forEach(convertTree)
    }
  })
  observer.observe(root, { childList: true, characterData: true, subtree: true })

  return () => observer.disconnect()
}

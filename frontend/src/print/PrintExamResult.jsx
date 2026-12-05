import MathText from '../components/MathText.jsx'
import { subjectFa } from '../utils/faNumbers.js'
import './print.css'

/**
 * کارنامهٔ تحلیلیِ چاپیِ آزمون تستی — برگهٔ نتیجهٔ دانش‌آموز.
 *
 * چاپ با سازوکارِ استانداردِ مرورگر: ExamPlayer این کامپوننت را در portal
 * به body مانت می‌کند (باید فقط فرزندِ مستقیمِ body باشد تا قاعدهٔ
 * «body > *:not(#fahmyar-print-root)» در print.css بقیهٔ صفحه را پنهان کند)
 * و بلافاصله window.print() را فراخوانی می‌کند؛ کاربر «Save as PDF» می‌زند.
 *
 * ساختار: سربرگ ← ردیفِ خلاصهٔ عملکرد ← مرورِ سوال‌به‌سوال با پاسخِ تشریحی.
 */

const faDigits = (value) =>
  String(value ?? '').replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])

/** وضعیتِ دانش‌آموز نسبت به هر سؤال برای خطِ سرِ سؤال. */
const statusOf = (q) => {
  if (!q.answered) return { label: 'بدون پاسخ', tag: null }
  if (q.is_correct) return { label: 'پاسخ درست', tag: 'correct' }
  if (q.trap) return { label: 'افتادن در دام مفهومی', tag: 'wrong' }
  return { label: 'پاسخ نادرست', tag: 'wrong' }
}

export default function PrintExamResult({ exam, result, stats, dateLabel }) {
  const perQ = (result?.per_question ?? []).filter((q) => q && typeof q === 'object')
  if (!perQ.length) return null

  const meta = [
    ['درس', subjectFa(exam?.subject) || '—'],
    ['پایه', exam?.grade ? `پایهٔ ${faDigits(exam.grade)}` : '—'],
    ['تاریخ تصحیح', dateLabel || '—'],
    ['تعداد سؤال', faDigits(result?.total_questions ?? perQ.length)],
  ]

  const summaryCells = [
    ['نمرهٔ تراز', faDigits(Math.round(result?.score ?? 0))],
    ['درصد عملکرد', `${faDigits(stats?.percent ?? 0)}٪`],
    ['تراز مفهومی', stats?.tierLabel || '—'],
    ['درست', faDigits(stats?.correct ?? 0)],
    ['نادرست', faDigits(stats?.wrong ?? 0)],
    ['بی‌پاسخ', faDigits(stats?.blank ?? 0)],
    ['دام مفهومی', faDigits(stats?.traps ?? 0)],
  ]

  return (
    <div id="fahmyar-print-root">
      <header className="print-masthead">
        <div className="print-masthead-frame">
          <div className="print-masthead-school">فهم‌یار — سامانهٔ آموزشی</div>

          <div className="print-masthead-center">
            <div className="print-masthead-exam-label">کارنامهٔ تحلیلی و مرورِ سوال‌به‌سوال</div>
            <h1 className="print-title">{exam?.title || 'آزمون تستی'}</h1>
            <div className="print-masthead-count">
              نتیجهٔ آزمونِ چهارگزینه‌ای با دام‌های مفهومی — پاسخ‌نامه و تحلیلِ کامل
            </div>
          </div>

          <dl className="print-masthead-fields">
            {meta.map(([k, v]) => (
              <div key={k} className="print-field">
                <dt>{k}:</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* ردیفِ خلاصهٔ عملکرد — هم‌خانوادهٔ کادرِ مشخصاتِ سربرگ */}
        <div className="print-student-row print-summary-row">
          {summaryCells.map(([k, v]) => (
            <div key={k} className="print-student-cell print-summary-cell">
              <span>{k}:</span>
              <span className="print-summary-value">{v}</span>
            </div>
          ))}
        </div>
      </header>

      <div className="print-section">کالبدشکافی سؤالات و پاسخ تشریحی</div>

      {perQ.map((q, i) => {
        const st = statusOf(q)
        const correctIdx = Number(q.correct_option_index)
        const selectedIdx = Number(q.selected_option)
        return (
          <div className="print-question" key={q.question_id ?? i}>
            <div className="print-q-head">
              <span className="print-q-num">سؤال {faDigits(q.order ?? i + 1)}</span>
              {' — '}
              وضعیت: {st.label}
              {q.answered && Number.isInteger(selectedIdx) && (
                <>
                  {' | '}انتخاب شما: گزینهٔ {faDigits(selectedIdx + 1)}
                </>
              )}
              {Number.isInteger(correctIdx) && (
                <>
                  {' | '}پاسخ صحیح: گزینهٔ {faDigits(correctIdx + 1)}
                </>
              )}
            </div>

            <div className="print-q-body">
              <MathText content={q.text || ''} className="print-math" />
            </div>

            <ol className="print-options">
              {(q.options || []).map((opt, oi) => (
                <li key={oi} className="print-option">
                  <span className="print-option-number">{faDigits(oi + 1)})</span>
                  <span className="print-option-value">
                    <MathText content={opt || ''} className="print-math" />
                    {oi === correctIdx && <span className="print-tag correct">پاسخ صحیح</span>}
                    {q.answered && oi === selectedIdx && (
                      <span className={`print-tag ${q.is_correct ? 'correct' : 'wrong'}`}>
                        انتخاب شما
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ol>

            {q.trap && q.trap.misconception_text && (
              <div className="print-box print-trap-box">
                <div className="print-box-label">تحلیل دام مفهومی طراح سؤال</div>
                <MathText content={q.trap.misconception_text} className="print-math" />
              </div>
            )}

            {String(q.explanation || '').trim() && (
              <div className="print-box print-expl-box">
                <div className="print-box-label">راه حل تشریحی</div>
                <MathText content={q.explanation} className="print-math" />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

import MathText from '../components/MathText.jsx'
import { subjectFa } from '../utils/faNumbers.js'
import { sanitizeSvg } from '../utils/svgSanitize.js'
import './print.css'

/**
 * برگهٔ امتحانیِ چاپی — سربرگِ سادهٔ مدرسه‌ای، بدون آرم و سربرگِ وزارت‌خانه.
 *
 * چاپ با سازوکارِ استانداردِ مرورگر انجام می‌شود: ExamBuilder این کامپوننت را
 * با props در portal به body مانت می‌کند و بلافاصله window.print() را فراخوانی
 * می‌کند؛ کاربر در دیالوگِ چاپِ مرورگر «Save as PDF» را انتخاب می‌کند.
 * هیچ وابستگی به موتور PDF سمت سرور (Playwright/Chromium) وجود ندارد.
 *
 * mode:
 *  - 'questions': فقط برگهٔ سؤالات (نسخهٔ دانش‌آموز — بدون پاسخنامه و کلید)
 *  - 'answers'  : فقط کلید و پاسخ‌نامهٔ تشریحی (خروجیِ جداگانهٔ دبیر)
 *
 * داده از props می‌آید (نه window.__EXAM__)؛ هیچ درخواست شبکه‌ای انجام نمی‌شود.
 */

const faDigits = (value) =>
  String(value ?? '').replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])

/**
 * ریاضیِ نمایشیِ چندخطی را به بلوکِ مستقل ارتقا می‌دهد.
 *
 * اگر `$$ … $$` وسطِ یک جمله بیاید، remark-math آن را درون‌خطی می‌خواند؛
 * آن‌گاه aligned/array که ارتفاعشان از جعبهٔ خط بیرون می‌زند روی سطرِ بالا و
 * پایین می‌افتند و دستگاه معادله ناخوانا می‌شود. بلوکِ ریاضی با خطِ خالی جدا
 * می‌شود تا ریاضیِ نمایشیِ واقعی بماند.
 */
const promoteDisplayMath = (value) =>
  String(value ?? '').replace(/\$\$([\s\S]*?)\$\$/g, (match, inner) =>
    /\\begin\s*\{/.test(inner) ? `\n\n${match}\n\n` : match,
  )

/* ── سربرگ برگهٔ امتحانی ─────────────────────────────────────────────────── */
function ExamHeader({ meta, mode }) {
  const fields = [
    ['درس', subjectFa(meta.subject_label) || '—'],
    ['پایه و رشته', [meta.grade_label, meta.major].filter(Boolean).join(' — ') || '—'],
    ['مدت پاسخگویی', `${faDigits(meta.duration_minutes || 0)} دقیقه`],
    ['طراح آزمون', meta.designer || 'دبیر درس'],
  ]
  return (
    <header className="print-masthead">
      <div className="print-masthead-frame">
        <div className="print-masthead-school">{meta.school_name || 'مدرسهٔ نمونه'}</div>

        <div className="print-masthead-center">
          <div className="print-masthead-exam-label">
            {mode === 'answers' ? 'پاسخ‌نامهٔ تشریحی' : 'آزمون کتبی'}
          </div>
          <h1 className="print-title">
            {meta.title || `${subjectFa(meta.subject_label) || 'درس'}${meta.grade_label ? ` — ${meta.grade_label}` : ''}`}
          </h1>
          <div className="print-masthead-count">
            {mode === 'answers'
              ? `کلید و پاسخ تشریحیِ ${faDigits(meta.question_count || 0)} سؤال`
              : `${faDigits(meta.question_count || 0)} سؤال چهارگزینه‌ای`}
          </div>
        </div>

        <dl className="print-masthead-fields">
          {fields.map(([k, v]) => (
            <div key={k} className="print-field">
              <dt>{k}:</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* کادر مشخصات دانش‌آموز — فقط روی برگهٔ سؤالات */}
      {mode !== 'answers' && (
        <div className="print-student-row">
          <div className="print-student-cell print-student-name">
            <span>نام و نام خانوادگی:</span>
            <span className="print-fill" />
          </div>
          <div className="print-student-cell">
            <span>شمارهٔ داوطلبی:</span>
            <span className="print-fill" />
          </div>
          <div className="print-student-cell print-student-class">
            <span>کلاس:</span>
            <span className="print-fill" />
          </div>
        </div>
      )}
    </header>
  )
}

function QuestionBlock({ q, index }) {
  const text = q.text || q.question_text || q.title || ''
  const options = Array.isArray(q.options) ? q.options.slice(0, 4) : []

  return (
    <div className="print-question">
      <div className="print-q-head">
        <span className="print-q-num">سؤال {faDigits(q.order ?? index)}</span>
      </div>

      <div className="print-q-body">
        <MathText content={promoteDisplayMath(text)} className="print-math" />
      </div>

      {q.figure_svg || q.diagram_svg ? (
        <figure className="print-diagram">
          <div
            className="print-diagram-inner"
            dangerouslySetInnerHTML={{ __html: sanitizeSvg(q.figure_svg || q.diagram_svg) }}
          />
        </figure>
      ) : null}

      {options.length ? (
        <ol className="print-options">
          {options.map((opt, oi) => (
            <li key={oi} className="print-option">
              <span className="print-option-number">{faDigits(oi + 1)})</span>
              <span className="print-option-value">
                <MathText content={opt || ''} className="print-math" />
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

function KeyBlock({ q, index }) {
  const ca = Number(q.correct_answer) || 1
  const raw = String(q.text || q.question_text || '')
  const preview = raw.length > 180 ? `${raw.slice(0, 177)}…` : raw
  const explanation =
    String(q.explanation || '').trim() ||
    'استدلال تشریحی برای این سؤال در سامانه ثبت نشده است.'

  return (
    <div className="print-key-item">
      <div className="print-key-head">کلید {faDigits(q.order ?? index)}</div>
      {preview ? (
        <div className="print-key-q">
          <MathText content={promoteDisplayMath(preview)} className="print-math" />
        </div>
      ) : null}
      <div className="print-key-answer">پاسخ صحیح: گزینهٔ {faDigits(ca)}</div>
      <div className="print-key-expl">
        <MathText content={promoteDisplayMath(explanation)} className="print-math" />
      </div>
    </div>
  )
}

export default function PrintExam({ doc, mode = 'questions' }) {
  const { meta = {}, questions = [] } = doc || {}
  if (!questions.length) return null

  return (
    <div id="fahmyar-print-root">
      <ExamHeader meta={meta} mode={mode} />

      {mode === 'answers' ? (
        <>
          {/* پاسخ‌نامهٔ تشریحی — خروجیِ مستقل، فقط برای دبیر */}
          <div className="print-secret">
            مختص دبیر محترم — کلید آزمون و پاسخ تشریحی (هرگز در اختیار دانش‌آموز قرار نگیرد)
          </div>
          {questions.map((q, i) => (
            <KeyBlock key={i} q={q} index={i + 1} />
          ))}
        </>
      ) : (
        /* برگهٔ سؤالات — فقط سؤال‌ها؛ هیچ پاسخنامه و کلیدی همراهش چاپ نمی‌شود */
        questions.map((q, i) => <QuestionBlock key={i} q={q} index={i + 1} />)
      )}
    </div>
  )
}

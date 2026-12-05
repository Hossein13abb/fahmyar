import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ClipboardEdit,
  Sigma,
  Atom,
  FlaskConical,
  Leaf,
  Shapes,
  Binary,
  Timer,
  Info,
  Wand2,
  Loader2,
  Printer,
  FileText,
  ChevronDown,
  Percent,
  Trash2,
  ArrowUp,
  ArrowDown,
  Check,
  RotateCcw,
  Plus,
  Save,
  X,
} from 'lucide-react'
import 'katex/dist/katex.min.css'
import MathText from '../components/MathText'
import PrintExam from '../print/PrintExam.jsx'
import CustomDropdown from '../components/CustomDropdown'
import { toFarsiNumber, subjectFa } from '../utils/faNumbers'
import { IRAN_CURRICULUM_DATA } from '../lib/curriculum/iranHighSchoolCurriculum'
import { sanitizeSvg } from '../utils/svgSanitize'
import client, { friendlyError } from '../api/client'

const FIELDS = [
  { id: 'math', label: 'ریاضی', Icon: Sigma, grad: 'from-indigo-500 to-blue-600' },
  { id: 'tajrobi', label: 'تجربی', Icon: Leaf, grad: 'from-emerald-500 to-green-600' },
]

// لیست دروس — دقیقاً بر اساس ترکیب «رشته × پایه» (محل منبع حقیقتِ UI آزمون‌ساز)
const MATH_SUBJECTS_10 = [
  { id: 'math', label: 'ریاضی', Icon: Sigma },
  { id: 'geometry', label: 'هندسه', Icon: Shapes },
  { id: 'physics', label: 'فیزیک', Icon: Atom },
  { id: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
const MATH_SUBJECTS_11 = [
  { id: 'calculus', label: 'حسابان', Icon: Sigma },
  { id: 'geometry', label: 'هندسه', Icon: Shapes },
  { id: 'statistics', label: 'آمار و احتمال', Icon: Percent },
  { id: 'physics', label: 'فیزیک', Icon: Atom },
  { id: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
const MATH_SUBJECTS_12 = [ // دوازدهم و جامع
  { id: 'calculus', label: 'حسابان', Icon: Sigma },
  { id: 'geometry', label: 'هندسه', Icon: Shapes },
  { id: 'discrete', label: 'گسسته', Icon: Binary },
  { id: 'physics', label: 'فیزیک', Icon: Atom },
  { id: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
const EXPERIMENTAL_SUBJECTS = [ // تجربی — همهٔ پایه‌ها
  { id: 'biology', label: 'زیست‌شناسی', Icon: Leaf },
  { id: 'math', label: 'ریاضیات', Icon: Sigma },
  { id: 'physics', label: 'فیزیک', Icon: Atom },
  { id: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
// «جامع» = اجتماعِ همهٔ دروس دهم، یازدهم و دوازدهمِ همان رشته — بدون تکراری
const COMPREHENSIVE_MATH = [
  { id: 'math', label: 'ریاضی', Icon: Sigma },
  { id: 'calculus', label: 'حسابان', Icon: Sigma },
  { id: 'geometry', label: 'هندسه', Icon: Shapes },
  { id: 'statistics', label: 'آمار و احتمال', Icon: Percent },
  { id: 'discrete', label: 'گسسته', Icon: Binary },
  { id: 'physics', label: 'فیزیک', Icon: Atom },
  { id: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
const dedupeById = (list) => list.filter((item, i) => list.findIndex((x) => x.id === item.id) === i)
const subjectsFor = (field, grade) => {
  const isComprehensive = grade === 'comprehensive' || grade === 'جامع'
  if (field === 'math' || field === 'ریاضی') {
    if (isComprehensive) {
      return dedupeById([...MATH_SUBJECTS_10, ...MATH_SUBJECTS_11, ...MATH_SUBJECTS_12])
    }
    if (grade === '10' || grade === 'دهم') return MATH_SUBJECTS_10
    if (grade === '11' || grade === 'یازدهم') return MATH_SUBJECTS_11
    return MATH_SUBJECTS_12
  }
  return dedupeById([...EXPERIMENTAL_SUBJECTS, ...EXPERIMENTAL_SUBJECTS, ...EXPERIMENTAL_SUBJECTS])
}

// فصل‌ها و ریزمباحث هر درس — مستقیماً از درختِ رسمیِ کتاب‌های درسی چاپ ۱۴۰۵
// (منبعِ حقیقت: lib/curriculum/iranHighSchoolCurriculum.js — همگام با بقیهٔ سامانه)
const bookSlug = (bookId) => bookId.replace(/-exp$/, '').replace(/-(10|11|12)$/, '')

const getSubjectChaptersMap = (grade, field, subjectId) => {
  const major = field === 'tajrobi' ? 'experimental' : 'mathematics'
  const isComprehensive = grade === 'comprehensive' || grade === 'جامع'
  const grades = isComprehensive ? [10, 11, 12] : [Number(grade)]
  const books = IRAN_CURRICULUM_DATA.filter(
    (book) => grades.includes(book.grade) && book.majors.includes(major) && bookSlug(book.id) === subjectId,
  )
  const chaptersMap = {}
  const multiBook = books.length > 1
  for (const book of books) {
    for (const chapter of book.chapters) {
      // اگر یک درس در چند پایه کتاب داشته باشد (حالت جامع)، عنوانِ کتاب
      // پیشوندِ فصل می‌شود تا فصل‌های هم‌نامِ پایه‌های مختلف ادغام نشوند
      const chapterTitle = multiBook ? `${book.title} — ${chapter.title}` : chapter.title
      chaptersMap[chapterTitle] = chapter.concepts.map((concept) => concept.title)
    }
  }
  return chaptersMap
}

const SUBJECT_DIFFICULTY_OPTIONS = ['آسان', 'متوسط', 'سخت', 'کنکوری']

// تبدیل ارقام انگلیسی/فارسی ورودی به عدد صحیح و نمایش فارسی در فیلدهای عددی
const parseNumericInput = (raw, fallback = 1, min = 1, max = 20) => {
  const ascii = String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^0-9]/g, '')
  if (!ascii) return fallback
  const n = Number.parseInt(ascii, 10)
  if (Number.isNaN(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

const FIELD_LABELS = { math: 'ریاضی', tajrobi: 'تجربی' }
const FIELD_PRINT_LABELS = { math: 'ریاضی و فیزیک', tajrobi: 'علوم تجربی' }

const GRADES = [
  { id: '10', label: 'دهم' },
  { id: '11', label: 'یازدهم' },
  { id: '12', label: 'دوازدهم' },
  { id: 'comprehensive', label: 'جامع' },
]
const GRADE_LABELS = Object.fromEntries(GRADES.map((g) => [g.id, g.label]))

const QUESTION_TYPES = [
  { id: 'mixed', label: 'نامشخص / ترکیبی' },
  { id: 'conceptual', label: 'مفهومی' },
  { id: 'recall', label: 'حفظی' },
  { id: 'computational', label: 'محاسباتی' },
  { id: 'problem', label: 'مسئله' },
]
const QUESTION_TYPE_LABELS = Object.fromEntries(QUESTION_TYPES.map((t) => [t.id, t.label]))

const TIME_PRESETS = [45, 60, 75, 90, 120]

const DRAFT_KEY = 'fahmyar_exam_drafts'

const fmtFa = (n) => toFarsiNumber(Number(n).toLocaleString('fa-IR'))
const loadDrafts = () => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || '[]')
  } catch {
    return []
  }
}
const loadGrade = () => {
  try {
    const raw = String(localStorage.getItem('fahmyar_grade') || '11')
    return GRADE_LABELS[raw] ? raw : '11'
  } catch {
    return '11'
  }
}
const loadField = () => {
  try {
    const raw = localStorage.getItem('fahmyar_field') || 'math'
    return raw === 'tajrobi' ? 'tajrobi' : 'math'
  } catch {
    return 'math'
  }
}

export default function ExamBuilder({ embedded = false }) {
  // ── فرم مرحلهٔ ۱ ──
  const [field, setField] = useState(loadField)                // math | tajrobi
  const [grade, setGradeState] = useState(loadGrade)           // 10 | 11 | 12 | comprehensive
  const [selectedSubjects, setSelectedSubjects] = useState(() => subjectsFor(loadField(), loadGrade()).map((x) => x.id))
  // پیکربندیِ هر درس: تعداد سؤال + سطح سوالات + ریز‌مباحث هدف (از درخت سرفصل‌ها)
  const [subjectConfigs, setSubjectConfigs] = useState(() => {
    const init = {}
    subjectsFor(loadField(), loadGrade()).forEach((o) => {
      init[o.id] = { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
    })
    return init
  })
  const [expandedChapters, setExpandedChapters] = useState({})
  // آکاردئون درس‌ها در گام ۲ — پیش‌فرض: همهٔ کارت‌های درس بسته‌اند
  const [expandedSubjects, setExpandedSubjects] = useState({})
  // تعداد سؤال‌های تألیفیِ هوش مصنوعی (بقیه از بانک آزمون) — اسلایدرِ گسسته با گام ۱
  // پیش‌فرض: همهٔ سؤال‌ها تألیفی (معادل ۱۰۰٪ قبلی)
  const [aiCount, setAiCount] = useState(() => subjectsFor(loadField(), loadGrade()).length * 2)
  const [questionType, setQuestionType] = useState('mixed')
  const [customPrompt, setCustomPrompt] = useState('')
  const [duration, setDuration] = useState(75)
  const [customDuration, setCustomDuration] = useState('')
  const [title, setTitle] = useState('')
  const [schoolName, setSchoolName] = useState(() => {
    try {
      return localStorage.getItem('fahmyar_school_name') || 'مدرسهٔ نمونه'
    } catch {
      return 'مدرسهٔ نمونه'
    }
  })

  // ── گام دوم: پیش‌نمایش و ویرایش ──
  const [step, setStep] = useState('form')                     // form | preview
  const [questions, setQuestions] = useState([])
  const [generating, setGenerating] = useState(false)
  const [generatingMessage, setGeneratingMessage] = useState('')
  const [printing, setPrinting] = useState(false)
  const [progressPercent, setProgressPercent] = useState(0)
  // دادهٔ برگهٔ چاپی — به‌محضِ ست‌شدن، PrintExam در portal مانت و دیالوگِ چاپِ مرورگر باز می‌شود
  const [printDoc, setPrintDoc] = useState(null)
  const [notice, setNotice] = useState('')
  const [drafts, setDrafts] = useState(loadDrafts)             // پیش‌نویس‌های قدیمی (فقط مشاهده/حذف)

  // ── تاریخچهٔ آزمون‌های آفلاین (آرشیو سمت سرور) ──
  const [archive, setArchive] = useState([])
  const [archiveLoading, setArchiveLoading] = useState(false)
  const [savingArchive, setSavingArchive] = useState(false)
  // شناسهٔ رکوردِ آرشیوِ آزمونِ فعال — با وجودِ آن، ذخیرهٔ بعدی «آپدیت» است نه رکوردِ تازه
  const currentArchiveIdRef = useRef('')
  // تب فعالِ کادرِ چسبانِ سایدبار: «build» (مشخصات و تولید) یا «history» (تاریخچه آزمون‌ها)
  const [sidebarTab, setSidebarTab] = useState('build')

  // ── مودال «افزودن سؤال جدید» به آزمونِ در حال پیش‌نمایش ──
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addLoading, setAddLoading] = useState(false)
  const [addForm, setAddForm] = useState({ subject: '', topic: '', difficulty: 'متوسط', count: 1, aiCount: 1 })
  // مبحث‌های درسِ انتخاب‌شده در مودال — از درخت رسمی سرفصل‌ها (همان قالبِ «فصل — ریزمبحث» گام ۱)
  const addChaptersMap = useMemo(
    () => (addForm.subject ? getSubjectChaptersMap(grade, field, addForm.subject) : {}),
    [addForm.subject, grade, field],
  )
  const addTopicOptions = useMemo(() => {
    const set = new Set()
    Object.entries(addChaptersMap).forEach(([chapterTitle, subtopics]) => {
      subtopics.forEach((st) => set.add(`${chapterTitle} — ${st}`))
    })
    return [...set]
  }, [addChaptersMap])

  const syncConfigs = (ids) =>
    setSubjectConfigs((prev) => {
      const next = {}
      ids.forEach((id) => {
        next[id] = prev[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
      })
      return next
    })

  const setGrade = (g) => {
    setGradeState(g)
    const ids = subjectsFor(field, g).map((x) => x.id)
    setSelectedSubjects(ids)
    syncConfigs(ids)
    try {
      localStorage.setItem('fahmyar_grade', g)
    } catch {
      /* فضای ذخیره در دسترس نیست */
    }
  }
  const setFieldPersist = (f) => {
    setField(f)
    const ids = subjectsFor(f, grade).map((x) => x.id)
    setSelectedSubjects(ids)
    syncConfigs(ids)
    try {
      localStorage.setItem('fahmyar_field', f)
    } catch {
      /* فضای ذخیره در دسترس نیست */
    }
  }

  const availableSubjects = useMemo(() => subjectsFor(field, grade), [field, grade])
  const subjectOptions = availableSubjects
  const selectedOptions = availableSubjects.filter((s) => selectedSubjects.includes(s.id))
  const subjectsLabel = selectedOptions.map((s) => s.label).join('، ')
  const toggleSubject = (id) => {
    const next = selectedSubjects.includes(id) ? selectedSubjects.filter((x) => x !== id) : [...selectedSubjects, id]
    setSelectedSubjects(next)
    syncConfigs(next)
  }
  const updateSubjectCount = (id, raw) =>
    setSubjectConfigs((prev) => {
      const cur = prev[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
      const n = parseNumericInput(raw, cur.count || 2, 1, 20)
      return { ...prev, [id]: { ...cur, count: n } }
    })
  const updateSubjectDifficulty = (id, diff) =>
    setSubjectConfigs((prev) => {
      const cur = prev[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
      return { ...prev, [id]: { ...cur, difficulty: diff } }
    })
  const toggleChapterExpanded = (subjectId, chapterTitle) => {
    const key = `${subjectId}::${chapterTitle}`
    setExpandedChapters((prev) => ({ ...prev, [key]: !(prev[key] ?? false) }))
  }
  const toggleSubjectExpanded = (id) =>
    setExpandedSubjects((prev) => ({ ...prev, [id]: !(prev[id] ?? false) }))
  const toggleSubTopic = (id, subTopicLabel) =>
    setSubjectConfigs((prev) => {
      const cur = prev[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
      const list = cur.subTopics ?? cur.topics ?? []
      const nextSubs = list.includes(subTopicLabel)
        ? list.filter((t) => t !== subTopicLabel)
        : [...list, subTopicLabel]
      return { ...prev, [id]: { ...cur, subTopics: nextSubs, topics: nextSubs } }
    })
  const toggleWholeChapter = (id, chapterTitle, subtopicsList) =>
    setSubjectConfigs((prev) => {
      const cur = prev[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
      const list = cur.subTopics ?? cur.topics ?? []
      const chapterItems = subtopicsList.map((st) => `${chapterTitle} — ${st}`)
      const allSelected = chapterItems.every((item) => list.includes(item))
      const nextSubs = allSelected
        ? list.filter((item) => !chapterItems.includes(item))
        : [...list, ...chapterItems.filter((item) => !list.includes(item))]
      return { ...prev, [id]: { ...cur, subTopics: nextSubs, topics: nextSubs } }
    })

  // مجموع سؤالات و پیکربندیِ هر درس برای ارسال به بک‌اند
  const subjectConfigsPayload = selectedOptions.map((o) => {
    const cfg = subjectConfigs[o.id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
    const subs = cfg.subTopics ?? cfg.topics ?? []
    return {
      subject: o.id,
      count: Math.max(1, Math.min(20, Number(cfg.count) || 2)),
      difficulty: cfg.difficulty || 'متوسط',
      subTopics: subs,
      topics: subs,
    }
  })
  const allSelectedSubTopics = subjectConfigsPayload.flatMap((c) => c.subTopics)
  const totalCount = subjectConfigsPayload.reduce((sum, c) => sum + c.count, 0)

  // اسلایدرِ منبع، گسسته است: مستقیماً «تعداد» سؤال تألیفی را کنترل می‌کند (گام ۱
  // از ۰ تا totalCount) تا برای هیچ ترکیبی درصد اعشاریِ ناممکن تولید نشود
  // (مثلاً ۲۰٪ از ۱ سؤال). درصدِ معادل برای سرور گرد می‌شود؛ ai_ratio سرور int است.
  const safeAiCount = Math.max(0, Math.min(aiCount, totalCount))
  const aiPercentage = totalCount > 0 ? Math.round((safeAiCount / totalCount) * 100) : 100

  // ── شمارندهٔ درصدیِ پیشرفت (منحنیِ مجانبی) ──
  //
  // منطق قبلی یک منحنیِ زمان‌محور بود که در ثانیهٔ ۴۰ به سقفِ ثابتِ ۹۵٪ می‌رسید و
  // می‌ایستاد. منطق جدید «مجانبی» است: در هر تیک، درصد به سقفِ ۹۰ نزدیک‌تر می‌شود
  // ولی هرگز از آن عبور نمی‌کند — یعنی حتی اگر تولید ۳ دقیقه طول بکشد، کاربر
  // پیشرفتِ واقعی می‌بیند و عدد یخ نمی‌زند.
  //
  // نکتهٔ مهم: `Math.round` روی کرانِ بالا نگذارید؛ بعد از یک بازه به خاطرِ
  // گرد کردن عدد بی‌حرکت می‌شود. گرد کردن را در لایهٔ نمایش انجام می‌دهیم.
  useEffect(() => {
    if (!generating) return undefined
    setProgressPercent(5)
    const timer = window.setInterval(() => {
      setProgressPercent((prev) => {
        const next = prev + (90 - prev) * 0.08 // هرچه به ۹۰ نزدیک‌تر، کندتر
        return next > 90 ? 90 : next
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [generating])

  // پس از مانتِ برگهٔ چاپی، پس از آماده‌شدنِ فونت‌ها، window.print() دیالوگِ
  // استانداردِ چاپِ مرورگر (با گزینهٔ Save as PDF) را باز می‌کند؛ با بستنِ
  // دیالوگ (afterprint) برگه از DOM برداشته می‌شود.
  useEffect(() => {
    if (!printDoc) return undefined
    let cancelled = false
    const openPrint = () => {
      if (!cancelled) window.print()
    }
    const timer = window.setTimeout(() => {
      if (document.fonts?.ready) document.fonts.ready.then(openPrint, openPrint)
      else openPrint()
    }, 80)
    const handleAfterPrint = () => setPrintDoc(null)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [printDoc])

  const removeDraft = (id) => {
    const next = drafts.filter((d) => d.id !== id)
    setDrafts(next)
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(next))
    } catch {
      /* فضای ذخیره در دسترس نیست */
    }
  }

  // ── تاریخچهٔ آزمون‌های آفلاین: بارگذاری، ذخیرهٔ خودکار، بازخوانی و حذف ──
  // بارگذاریِ مجددِ تاریخچه از سرور (پس از ذخیره/حذف هم صدا زده می‌شود تا لیست در جا آپدیت شود)
  const fetchOfflineHistory = async () => {
    setArchiveLoading(true)
    try {
      const { data } = await client.get('/api/teacher/offline-exams')
      setArchive(Array.isArray(data?.exams) ? data.exams : [])
    } catch (error) {
      // تاریخچه جنبهٔ کمکی دارد؛ خطا جریانِ کار را قطع نمی‌کند ولی باید در کنسول دیده شود
      console.error('[exam-history] بارگذاری تاریخچه ناموفق بود:', error)
    } finally {
      setArchiveLoading(false)
    }
  }

  // بارگذاریِ فهرستِ تاریخچه هنگام مانتِ صفحه
  useEffect(() => {
    fetchOfflineHistory()
  }, [])

  // ذخیرهٔ خودکار/دستیِ آزمونِ فعال در تاریخچه. اگر رکوردی از قبل وجود داشته باشد
  // «آپدیت» می‌شود؛ پس از موفقیت، فهرستِ تاریخچه بلافاصله رفرش می‌شود.
  const saveToOfflineHistory = async (questionsList, { showSuccess = false } = {}) => {
    if (!questionsList || questionsList.length === 0) return
    setSavingArchive(true)
    try {
      const gradeLabel = grade === 'comprehensive' ? 'جامع' : `پایهٔ ${GRADE_LABELS[grade] || grade}`
      const { data } = await client.post('/api/teacher/offline-exams/save', {
        id: currentArchiveIdRef.current,
        title: title.trim() || `آزمون ${subjectsLabel} — ${gradeLabel}`,
        grade,
        subject: subjectsLabel,
        duration_minutes: duration,
        total_questions: questionsList.length,
        questions: questionsList,
      })
      if (data?.exam?.id) currentArchiveIdRef.current = data.exam.id
      // رفرشِ فوریِ لیستِ سمت راست
      fetchOfflineHistory()
      if (showSuccess) setNotice('✓ نسخهٔ فعلی آزمون در تاریخچه ذخیره شد')
    } catch (error) {
      // ذخیرهٔ تاریخچه اختیاری است و جریانِ کار را قطع نمی‌کند، اما علت باید مشخص شود
      console.error('[exam-history] ذخیره در تاریخچه ناموفق بود:', error)
      setNotice(`⚠️ ذخیره در تاریخچه انجام نشد: ${friendlyError(error)}`)
    } finally {
      setSavingArchive(false)
    }
  }

  // بازخوانیِ یک آزمون از تاریخچه: سؤال‌ها مستقیماً در پیش‌نمایشِ فعال لود می‌شوند
  // تا دبیر بتواند جابه‌جا/کم‌وزیاد کند و دوباره چاپ کند (KaTeX هم دوباره رندر می‌شود).
  const loadArchiveExam = async (id) => {
    try {
      const { data } = await client.get(`/api/teacher/offline-exams/${id}`)
      const list = Array.isArray(data?.questions) ? data.questions : []
      if (list.length === 0) {
        setNotice('⚠️ این آزمونِ ذخیره‌شده سؤالِ قابل نمایشی ندارد.')
        return
      }
      currentArchiveIdRef.current = id
      setQuestions(list)
      setStep('preview')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setNotice(`⚠️ ${friendlyError(error)}`)
    }
  }

  const removeArchiveExam = async (id) => {
    if (!window.confirm('این آزمون از تاریخچه حذف شود؟')) return
    try {
      await client.delete(`/api/teacher/offline-exams/${id}`)
      if (currentArchiveIdRef.current === id) currentArchiveIdRef.current = ''
      fetchOfflineHistory()
    } catch (error) {
      setNotice(`⚠️ ${friendlyError(error)}`)
    }
  }

  const validate = () => {
    if (selectedSubjects.length === 0) return 'حداقل یک درس را انتخاب کنید.'
    if (totalCount > 60) return 'مجموع سؤالات نباید بیشتر از ۶۰ سؤال باشد.'
    if (totalCount < 1) return 'تعداد سؤالات هر درس حداقل ۱ سؤال است.'
    if (!duration || duration < 10) return 'زمان آزمون باید حداقل ۱۰ دقیقه باشد.'
    return ''
  }

  // ── مرحلهٔ ۱ → تولید پیش‌نمایش (JSON فقط؛ بدون PDF) ──
  const generatePreview = async () => {
    // اعتبارسنجی پیش از باز کردن مودال تا پیام خطا فوراً دیده شود
    if (selectedSubjects.length === 0 || allSelectedSubTopics.length === 0) {
      setNotice('⚠️ لطفاً حداقل یک درس و یک مبحث را انتخاب کنید.')
      return
    }
    const err = validate()
    if (err) {
      setNotice(`⚠️ ${err}`)
      return
    }

    const payload = {
      field,
      grade,
      subjects: selectedSubjects,
      subject_configs: subjectConfigsPayload,
      subTopics: allSelectedSubTopics,
      ai_ratio: aiPercentage,
      ai_percentage: aiPercentage,
      topic: null,
      question_type: questionType,
      difficulty: 'medium',
      count: totalCount,
      custom_prompt: customPrompt.trim(),
    }

    // مودال باید بدون تأخیر باز شود
    setNotice('')
    setProgressPercent(5)
    setGenerating(true)
    setGeneratingMessage('در حال اتصال به موتور هوش مصنوعی...')

    // پیام‌های پویا در طول تولید
    const messages = [
      'در حال نگارش سوالات، گزینه‌ها و تحلیل دام‌های آموزشی...',
      'بررسی کیفیت سوالات و اصلاح فرمول‌های ریاضی...',
      'تقریباً تمام شد، لحظه‌ای دیگر شکیبا باشید...',
    ]
    let msgIndex = 0
    const msgTimer = setInterval(() => {
      setGeneratingMessage(messages[msgIndex % messages.length])
      msgIndex++
    }, 8000) // هر ۸ ثانیه پیام عوض شود

    try {
      const { data } = await client.post(
        '/api/teacher/generate-exam-preview',
        payload,
        { timeout: 240000 }, // افزایش به ۴ دقیقه برای حاشیه‌ی ایمنی
      )
      clearInterval(msgTimer)
      const list = Array.isArray(data?.questions) ? data.questions : []
      if (list.length === 0) {
        setNotice('⚠️ هوش مصنوعی سؤالِ معتبری برنگرداند؛ دوباره تلاش کنید.')
        setProgressPercent(0)
        setGeneratingMessage('')
        return
      }
      setProgressPercent(100)
      setGeneratingMessage(`✅ ${list.length} سؤال با موفقیت تولید شد`)
      setQuestions(list)
      setStep('preview')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      // آزمون تازه است → رکوردِ جدید در تاریخچه؛ ذخیرهٔ خودکار در پس‌زمینه
      currentArchiveIdRef.current = ''
      saveToOfflineHistory(list)
    } catch (error) {
      clearInterval(msgTimer)
      let message = friendlyError(error)
      try {
        if (typeof error?.response?.data?.detail === 'string') message = error.response.data.detail
      } catch {
        /* همان پیام عمومی نمایش داده می‌شود */
      }
      setNotice(`⚠️ ${message}`)
      setProgressPercent(0)
      setGeneratingMessage('')
    } finally {
      setGenerating(false)
    }
  }

  // ── ویرایش لیست سؤال‌ها ──
  const removeQuestion = (id) => setQuestions((prev) => prev.filter((q) => q.id !== id))
  const updateQuestionDifficulty = (index, newDifficulty) =>
    setQuestions((prev) =>
      prev.map((item, i) => (i === index ? { ...item, difficulty: newDifficulty } : item)),
    )
  const moveQuestion = (index, delta) =>
    setQuestions((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })

  // ── افزودن سؤال جدید به آزمونِ در حال پیش‌نمایش (بدون تولید مجدد کل آزمون) ──
  const openAddQuestionModal = () => {
    const firstSubject = selectedOptions[0]?.id ?? availableSubjects[0]?.id ?? ''
    setAddForm((prev) => ({
      ...prev,
      subject: prev.subject || firstSubject,
      topic: '',
      count: 1,
      aiCount: 1,
    }))
    setAddModalOpen(true)
  }

  const addQuestionsToExam = async () => {
    const subject = addForm.subject
    if (!subject) {
      setNotice('⚠️ لطفاً درس سؤال جدید را انتخاب کنید.')
      return
    }
    const count = Math.max(1, Math.min(20, Number(addForm.count) || 1))
    // منبع سؤال جدید از اسلایدرِ گسستهٔ مودال — درصد معادل گردشده برای سرور
    const addAiCount = Math.max(0, Math.min(addForm.aiCount, count))
    const addAiPercentage = Math.round((addAiCount / count) * 100)
    const topic = addForm.topic
    const payload = {
      field,
      grade,
      subjects: [subject],
      subject_configs: [
        {
          subject,
          count,
          difficulty: addForm.difficulty || 'متوسط',
          subTopics: topic ? [topic] : [],
          topics: topic ? [topic] : [],
        },
      ],
      subTopics: topic ? [topic] : [],
      ai_ratio: addAiPercentage,
      ai_percentage: addAiPercentage,
      topic: null,
      question_type: questionType,
      difficulty: 'medium',
      count,
      custom_prompt: customPrompt.trim(),
    }
    setAddLoading(true)
    setNotice('')
    try {
      const { data } = await client.post(
        '/api/teacher/generate-exam-preview',
        payload,
        { timeout: 240000 },
      )
      const list = Array.isArray(data?.questions) ? data.questions : []
      if (list.length === 0) {
        setNotice('⚠️ هوش مصنوعی سؤالِ معتبری برنگرداند؛ دوباره تلاش کنید.')
        return
      }
      // id سؤال‌های تازه را بازتخصیص می‌کنیم تا با idهای ترتیبیِ سؤال‌های موجود تداخل نکنند
      // (بک‌اند id هر پاسخ را از ۱ می‌سازد)؛ حذف/جابه‌جایی سؤال‌های جدید و قدیمی سالم می‌ماند
      const stamp = Date.now()
      const fresh = list.map((q, i) => ({ ...q, id: `added-${stamp}-${i}` }))
      const merged = [...questions, ...fresh]
      setQuestions(merged)
      setAddModalOpen(false)
      setNotice(`✓ ${toFarsiNumber(fresh.length)} سؤال جدید با موفقیت به آزمون اضافه شد`)
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
      // همگام‌سازیِ تاریخچه با نسخهٔ ویرایش‌شده (آپدیتِ همان رکوردِ فعال)
      saveToOfflineHistory(merged)
    } catch (error) {
      let message = friendlyError(error)
      try {
        if (typeof error?.response?.data?.detail === 'string') message = error.response.data.detail
      } catch {
        /* همان پیام عمومی نمایش داده می‌شود */
      }
      setNotice(`⚠️ ${message}`)
    } finally {
      setAddLoading(false)
    }
  }

  // ── مرحلهٔ ۲ → ثبتِ سؤال‌ها در بانک و چاپِ برگه با سازوکارِ استانداردِ مرورگر ──
  // هیچ موتور PDF سمتِ سرور در کار نیست: سؤال‌ها در بانک ثبت می‌شوند، سپس
  // PrintExam در portal مانت شده و window.print() دیالوگِ چاپِ مرورگر (با
  // گزینهٔ «Save as PDF») را باز می‌کند. خروجی‌ها دو مقصدِ جداگانه‌اند:
  // mode='questions' فقط برگهٔ سؤالات، mode='answers' فقط پاسخ‌نامهٔ تشریحی.
  const savedSignatureRef = useRef('')

  const confirmAndPrint = async (mode = 'questions') => {
    if (questions.length === 0) return setNotice('⚠️ حداقل یک سؤال باید باقی بماند.')
    setNotice('')
    setPrinting(true)
    try {
      // ثبت در بانک فقط وقتی محتوای سؤال‌ها از آخرین ثبت تغییر کرده باشد —
      // کلیک‌های مکرر روی هر دو دکمهٔ چاپ، رکورد تکراری در بانک نمی‌سازد.
      const signature = JSON.stringify(
        questions.map((q) => [q.text, q.options, q.correct_answer, q.explanation]),
      )
      let justSaved = false
      if (savedSignatureRef.current !== signature) {
        await client.post('/api/teacher/save-exam-questions', {
          grade,
          major: FIELD_PRINT_LABELS[field],
          questions: questions.map((q) => ({
            text: q.text,
            options: q.options,
            correct_answer: q.correct_answer,
            source_tag: q.source_tag || '',
            explanation: q.explanation || '',
            difficulty: q.difficulty || 'متوسط',
            subject: q.subject || '',
            diagram_svg: q.diagram_svg || null,
          })),
        })
        savedSignatureRef.current = signature
        justSaved = true
      }
      setPrintDoc({
        mode,
        meta: {
          school_name: schoolName.trim() || 'مدرسهٔ نمونه',
          title: title.trim(),
          grade_label: grade === 'comprehensive' ? 'جامع' : `پایهٔ ${GRADE_LABELS[grade]}`,
          major: FIELD_PRINT_LABELS[field],
          subject_label: subjectsLabel,
          duration_minutes: duration,
          designer: 'دبیر درس',
          question_count: questions.length,
        },
        questions: questions.map((q, i) => ({ ...q, order: i + 1 })),
      })
      // نسخهٔ نهاییِ چاپ‌شده هم در تاریخچه به‌روز می‌شود
      saveToOfflineHistory(questions)
      setNotice(
        mode === 'answers'
          ? '✓ پاسخ‌نامهٔ تشریحی در دیالوگِ چاپِ مرورگر باز شد؛ «Save as PDF» را انتخاب کنید تا فایل جداگانه ذخیره شود.'
          : justSaved
            ? '✓ سؤال‌ها در بانک ثبت شد؛ دیالوگِ چاپِ مرورگر باز شد — «Save as PDF» را انتخاب کنید تا فایل PDF برگه ذخیره شود.'
            : '✓ برگهٔ سؤالات در دیالوگِ چاپِ مرورگر باز شد؛ «Save as PDF» را انتخاب کنید تا فایل PDF ذخیره شود.',
      )
    } catch (error) {
      let message = friendlyError(error)
      try {
        const detail = error?.response?.data?.detail
        if (typeof detail === 'string') message = detail
        else if (typeof detail?.message === 'string') message = detail.message
      } catch {
        /* پیام عمومی نمایش داده می‌شود */
      }
      setNotice(`⚠️ ${message}`)
    } finally {
      setPrinting(false)
    }
  }

  const questionTypeLabel = QUESTION_TYPE_LABELS[questionType] ?? 'نامشخص / ترکیبی'

  return (
    <div className="animate-fade-up space-y-6">
      {/* ── سربرگ صفحه ── */}
      {!embedded && (
        <section className="relative overflow-hidden rounded-2xl border border-brand-800/50 bg-gradient-to-bl from-brand-800 via-brand-900 to-brand-950 p-6 text-brand-50 shadow-lift sm:p-7">
          <div aria-hidden className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-14 left-1/3 h-48 w-48 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="rounded-2xl bg-white/10 p-3 ring-1 ring-white/15 backdrop-blur">
                <ClipboardEdit className="h-7 w-7 text-amber-200" />
              </span>
              <div>
                <h1 className="text-xl font-black text-white sm:text-2xl">آزمون‌ساز کنکوری</h1>
                <p className="mt-1 text-[12px] font-medium text-brand-100/85">
                  سؤال‌های چهارگزینه‌ایِ سطح کنکور بساز، پیش‌نمایش بگیر، ویرایش کن و برگهٔ امتحانی را با چاپِ استانداردِ مرورگر دریافت کن.
                </p>
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-center ring-1 ring-white/15 backdrop-blur">
              <p className="text-2xl font-black leading-none text-amber-200">{fmtFa(step === 'preview' ? questions.length : totalCount)}</p>
              <p className="mt-1 text-[10px] font-bold text-brand-100/80">سؤال چهارگزینه‌ای</p>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* ════════════════════════ گام ۱ — فرم ════════════════════════ */}
        {step === 'form' && (
          <>
            <div className="space-y-6 lg:col-span-8">
              {/* ── اطلاعات آزمون ── */}
              <section className="card p-5 sm:p-6">
                <label htmlFor="exam-title" className="label">نام آزمون (اختیاری)</label>
                <input
                  id="exam-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً: آزمون کنکوری مشتق — دوازدهم ریاضی"
                  className="input"
                />
                <label htmlFor="school-name" className="label mt-4">نام مدرسه/مؤسسه (روی سربرگ برگهٔ امتحانی)</label>
                <input
                  id="school-name"
                  value={schoolName}
                  onChange={(e) => {
                    setSchoolName(e.target.value)
                    try {
                      localStorage.setItem('fahmyar_school_name', e.target.value)
                    } catch {
                      /* فضای ذخیره در دسترس نیست */
                    }
                  }}
                  placeholder="مثلاً: دبیرستان نمونهٔ اندیشه"
                  className="input"
                />

                {/* رشته — فقط ریاضی و تجربی */}
                <span className="label mt-4 block">رشته</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2.5" role="group" aria-label="رشته">
                  {FIELDS.map(({ id, label, Icon, grad }) => {
                    const active = field === id
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFieldPersist(id)}
                        className={`flex items-center gap-3 rounded-2xl border p-3.5 transition-all duration-200 ${
                          active
                            ? 'border-transparent bg-gradient-to-br text-white shadow-lift ring-2 ring-brand-300/60 ' + grad
                            : 'border-slate-200/80 bg-slate-50/50 text-slate-600 hover:border-brand-200 hover:bg-white'
                        }`}
                      >
                        <Icon className={`h-7 w-7 ${active ? 'text-white' : 'text-brand-700'}`} strokeWidth={1.8} />
                        <span className="text-[14px] font-black">{label}</span>
                        {active && <Check className="mr-auto h-5 w-5" />}
                      </button>
                    )
                  })}
                </div>

                {/* پایه — دهم تا دوازدهم و جامع */}
                <span className="label mt-4 block">پایه</span>
                <div className="mt-1.5 grid grid-cols-4 gap-2" role="group" aria-label="پایه">
                  {GRADES.map((g) => {
                    const active = grade === g.id
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setGrade(g.id)}
                        className={`rounded-2xl border py-2.5 text-[12px] font-black transition-all duration-200 ${
                          active
                            ? 'border-transparent bg-emerald-600 text-white shadow-soft'
                            : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-emerald-200 hover:text-emerald-700'
                        }`}
                      >
                        {g.label}
                      </button>
                    )
                  })}
                </div>
              </section>

              {/* ── انتخاب درس (دینامیک بر اساس رشته) ── */}
              <section className="card p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-brand-700 text-[12px] font-black text-white">۱</span>
                    انتخاب درس (چندگانه)
                  </h2>
                  <div className="flex items-center gap-2">
                    <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">{toFarsiNumber(selectedSubjects.length)} درس انتخاب شد</span>
                    <span className="chip bg-brand-50 text-brand-800 ring-1 ring-brand-200">رشتهٔ {FIELD_LABELS[field]}</span>
                  </div>
                </div>
                <p className="mt-2 text-[11px] font-medium leading-5 text-slate-500">
                  امکان انتخاب/لغو چند درس با کلیک وجود دارد؛ سؤالات به‌طور متوازن بین درس‌های انتخابی تقسیم می‌شوند.
                </p>
                <div className={`mt-4 grid gap-2.5 ${subjectOptions.length > 4 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'}`}>
                  {subjectOptions.map(({ id, label, Icon }) => {
                    const on = selectedSubjects.includes(id)
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleSubject(id)}
                        className={`relative flex flex-col items-center gap-2 rounded-2xl border p-3.5 transition-all duration-200 ${
                          on
                            ? 'border-transparent bg-gradient-to-br from-brand-600 to-emerald-700 text-white shadow-lift ring-2 ring-brand-300/60'
                            : 'border-slate-200/80 bg-slate-50/50 text-slate-600 hover:border-brand-200 hover:bg-white'
                        }`}
                      >
                        {on && (
                          <span className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-white text-emerald-700 shadow-sm">
                            <Check className="h-3.5 w-3.5" strokeWidth={3} />
                          </span>
                        )}
                        <Icon className={`h-6 w-6 ${on ? 'text-white' : 'text-brand-700'}`} strokeWidth={1.8} />
                        <span className="text-[12px] font-black leading-5">{label}</span>
                      </button>
                    )
                  })}
                </div>
              </section>

              {/* ── تنظیماتِ هر درس: تعداد سؤال + فصل‌های هدف ── */}
              <section className="card p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-brand-700 text-[12px] font-black text-white">۲</span>
                  تنظیمات سؤالات هر درس
                </h2>
                <p className="mt-1.5 text-[11px] font-medium leading-6 text-slate-500">
                  برای هر درسی که انتخاب کرده‌اید، تعداد سؤال و فصل‌های هدف را مشخص کنید؛ فصل انتخاب‌نشده یعنی پوششِ همهٔ فصول.
                </p>

                <div className="mt-4 space-y-3">
                  {selectedOptions.length === 0 && (
                    <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center text-[12px] font-bold text-slate-400">
                      ابتدا حداقل یک درس را در بخش ۱ انتخاب کنید.
                    </p>
                  )}
                  {selectedOptions.map(({ id, label, Icon }) => {
                    const cfg = subjectConfigs[id] ?? { count: 2, difficulty: 'متوسط', subTopics: [], topics: [] }
                    const selectedSubs = cfg.subTopics ?? cfg.topics ?? []
                    const chaptersMap = getSubjectChaptersMap(grade, field, id)
                    const chapterEntries = Object.entries(chaptersMap)
                    const isOpen = expandedSubjects[id] ?? false
                    return (
                      <fieldset key={id} className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3">
                        <legend className="sr-only">{label}</legend>
                        {/* هدر فشردهٔ درس — کلیک روی کارت، آکاردئون درس را باز/بسته می‌کند */}
                        <button
                          type="button"
                          onClick={() => toggleSubjectExpanded(id)}
                          aria-expanded={isOpen}
                          aria-controls={`subject-body-${id}`}
                          className="flex w-full items-center gap-2.5 rounded-xl px-1 py-1 text-right transition hover:bg-slate-100/70"
                        >
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-brand-700 transition-transform ${isOpen ? 'rotate-0' : 'rotate-90'}`}
                          />
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-slate-200">
                            <Icon className="h-[18px] w-[18px] text-brand-700" strokeWidth={1.8} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[14px] font-black text-brand-950">{label}</span>
                          <span className="shrink-0 rounded-full bg-brand-100/70 px-2.5 py-1 text-[10px] font-black tabular-nums text-brand-900">
                            {toFarsiNumber(cfg.count)} سؤال
                          </span>
                          <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-black text-amber-800 ring-1 ring-amber-200/70">
                            {cfg.difficulty || 'متوسط'}
                          </span>
                          {selectedSubs.length > 0 && (
                            <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-black tabular-nums text-emerald-800 ring-1 ring-emerald-200/70">
                              {toFarsiNumber(selectedSubs.length)} مبحث
                            </span>
                          )}
                        </button>

                        {isOpen && (
                          <div id={`subject-body-${id}`} className="mt-3 border-t border-slate-200/70 pt-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <label htmlFor={`diff-${id}`} className="text-[11px] font-bold text-slate-600">سطح سوالات</label>
                                <CustomDropdown
                                  id={`diff-${id}`}
                                  value={cfg.difficulty || 'متوسط'}
                                  onChange={(v) => updateSubjectDifficulty(id, v)}
                                  options={SUBJECT_DIFFICULTY_OPTIONS.map((dOpt) => ({ value: dOpt, label: dOpt }))}
                                  className="w-28"
                                  compact
                                  ariaLabel="سطح سوالات"
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <label htmlFor={`count-${id}`} className="text-[11px] font-bold text-slate-600">تعداد سوال این درس</label>
                                <input
                                  id={`count-${id}`}
                                  type="text"
                                  inputMode="numeric"
                                  dir="ltr"
                                  value={toFarsiNumber(cfg.count)}
                                  onChange={(e) => updateSubjectCount(id, e.target.value)}
                                  className="input w-20 px-3 py-1.5 font-vazirmatn text-right text-[13px] font-black tabular-nums"
                                />
                              </div>
                            </div>

                        {chapterEntries.length > 0 && (
                          <div className="mt-3">
                            <div className="flex items-center justify-between">
                              <p className="text-[11px] font-bold text-slate-600">فصل‌ها و ریز‌مباحث هدف (با باز کردن هر فصل، مباحث را انتخاب کنید)</p>
                              {selectedSubs.length > 0 && (
                                <span className="text-[10px] font-black text-emerald-700">{toFarsiNumber(selectedSubs.length)} مبحث انتخاب شد</span>
                              )}
                            </div>
                            <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-white p-2.5">
                              {chapterEntries.map(([chapterTitle, subtopics]) => {
                                const expKey = `${id}::${chapterTitle}`
                                const isExpanded = expandedChapters[expKey] ?? false
                                const chapterKeys = subtopics.map((st) => `${chapterTitle} — ${st}`)
                                const selectedInChapter = chapterKeys.filter((k) => selectedSubs.includes(k)).length
                                const allInChapter = subtopics.length > 0 && selectedInChapter === subtopics.length
                                return (
                                  <div key={chapterTitle} className="rounded-xl border border-slate-100 bg-slate-50/60">
                                    <div className="flex items-center justify-between gap-2 px-3 py-2">
                                      <button
                                        type="button"
                                        onClick={() => toggleChapterExpanded(id, chapterTitle)}
                                        className="flex flex-1 items-center gap-2 text-right text-[12px] font-black text-brand-950"
                                      >
                                        <ChevronDown className={`h-4 w-4 shrink-0 text-brand-700 transition-transform ${isExpanded ? 'rotate-0' : 'rotate-90'}`} />
                                        <span>{toFarsiNumber(chapterTitle)}</span>
                                        {selectedInChapter > 0 && (
                                          <span className="mr-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                                            {toFarsiNumber(selectedInChapter)} از {toFarsiNumber(subtopics.length)}
                                          </span>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => toggleWholeChapter(id, chapterTitle, subtopics)}
                                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 transition hover:border-emerald-300 hover:text-emerald-700"
                                      >
                                        {allInChapter ? 'لغو فصل' : 'انتخاب کل فصل'}
                                      </button>
                                    </div>
                                    {isExpanded && (
                                      <div className="grid gap-1.5 border-t border-slate-100 bg-white px-3 py-2 sm:grid-cols-2">
                                        {subtopics.map((sub) => {
                                          const fullKey = `${chapterTitle} — ${sub}`
                                          const on = selectedSubs.includes(fullKey)
                                          return (
                                            <label
                                              key={fullKey}
                                              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] leading-6 transition ${
                                                on ? 'bg-emerald-50 font-bold text-emerald-900 ring-1 ring-emerald-200' : 'text-slate-600 hover:bg-slate-50'
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={on}
                                                onChange={() => toggleSubTopic(id, fullKey)}
                                                className="h-4 w-4 shrink-0 accent-emerald-600"
                                              />
                                              <span>{toFarsiNumber(sub)}</span>
                                            </label>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                              </div>
                            </div>
                            )}
                          </div>
                        )}
                      </fieldset>
                    )
                  })}
                </div>

                {/* مجموع سؤالات */}
                <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 px-4 py-2.5">
                  <span className="text-[12px] font-black text-brand-900">مجموع سؤالات آزمون</span>
                  <span className={`text-[13px] font-black tabular-nums ${totalCount > 60 ? 'text-rose-600' : 'text-brand-950'}`}>
                    {toFarsiNumber(totalCount)} سؤال
                  </span>
                </div>
              </section>

              {/* ── توزیع منبع سؤالات: هوش مصنوعی در برابر بانک آزمون ── */}
              <section className="card p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-brand-700 text-[12px] font-black text-white">۳</span>
                  منبع سؤالات
                </h2>
                <p className="mt-1.5 text-[11px] font-medium leading-6 text-slate-500">
                  نسبت سؤال‌های تألیفیِ هوش مصنوعی به سؤال‌های بانک آزمون (کنکور / قلم‌چی / گاج) را مشخص کنید. گامِ اسلایدر دقیقاً تابعِ تعداد کل سؤال‌هاست؛ هیچ درصدِ اعشاریِ ناممکنی تولید نمی‌شود.
                </p>
                <div className="mt-4 flex items-center gap-3 text-[10px] font-black text-slate-400">
                  <span className="shrink-0 tabular-nums text-emerald-700" aria-live="polite">
                    {toFarsiNumber(safeAiCount)} سؤال هوش مصنوعی
                  </span>
                  <input
                    id="ai-percentage"
                    type="range"
                    min={0}
                    max={totalCount}
                    step={1}
                    value={safeAiCount}
                    onChange={(e) => setAiCount(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                    aria-label="تعداد سؤال تألیفی هوش مصنوعی"
                  />
                  <span className="shrink-0 tabular-nums text-slate-500" aria-live="polite">
                    {toFarsiNumber(totalCount - safeAiCount)} سؤال بانک آزمون
                  </span>
                </div>
                <div className="mt-3 rounded-2xl bg-slate-50 px-4 py-3 text-center">
                  <p className="text-[13px] font-black leading-6 text-brand-950" aria-live="polite">
                    {toFarsiNumber(safeAiCount)} سؤال تألیفی هوش مصنوعی + {toFarsiNumber(totalCount - safeAiCount)} سؤال بانک مؤسسات معتبر
                  </p>
                  <p className="mt-1 text-[10px] font-bold tabular-nums text-slate-500">
                    ({toFarsiNumber(aiPercentage)}٪ هوش مصنوعی · {toFarsiNumber(100 - aiPercentage)}٪ بانک آزمون)
                  </p>
                </div>
              </section>

              {/* ── سبک سؤال ── */}
              <section className="card p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-brand-700 text-[12px] font-black text-white">۴</span>
                  سبک سؤال
                </h2>

                <div className="mt-4">
                  <label htmlFor="question-type" className="label">نوع سؤالات</label>
                  <CustomDropdown
                    id="question-type"
                    value={questionType}
                    onChange={(v) => setQuestionType(v)}
                    options={QUESTION_TYPES.map((t) => ({ value: t.id, label: t.label }))}
                    className="mt-1.5"
                    ariaLabel="نوع سؤالات"
                  />
                </div>

                <label htmlFor="custom-prompt" className="label mt-4">دستورالعمل سفارشی (اختیاری)</label>
                <textarea
                  id="custom-prompt"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  rows={3}
                  maxLength={600}
                  placeholder="مثلاً: از مبحث فلان سخت‌تر باشد و دام‌های تستی آن مبحث را هدف بگیرد…"
                  className="input mt-1.5"
                />
                <p className="mt-1 text-left text-[10px] font-bold tabular-nums text-slate-400">{fmtFa(customPrompt.length)} / ۶۰۰</p>
              </section>

              {/* ── زمان آزمون ── */}
              <section className="card p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                  <Timer className="h-5 w-5 text-brand-700" /> زمان آزمون
                </h2>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {TIME_PRESETS.map((t) => {
                    const on = duration === t
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setDuration(t)
                          setCustomDuration('')
                        }}
                        aria-pressed={on}
                        className={`rounded-2xl border px-4 py-2.5 text-[13px] font-black tabular-nums transition-all ${
                          on
                            ? 'border-transparent bg-brand-700 text-white shadow-lift'
                            : 'border-slate-200 bg-white text-brand-900 shadow-sm hover:border-brand-300 hover:bg-brand-50'
                        }`}
                      >
                        {fmtFa(t)} دقیقه
                      </button>
                    )
                  })}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/50 px-4 py-3">
                  <label htmlFor="custom-duration" className="text-[12px] font-black text-brand-950">زمان دلخواه (دقیقه)</label>
                  <input
                    id="custom-duration"
                    type="text"
                    inputMode="numeric"
                    value={customDuration}
                    onChange={(e) => {
                      const raw = e.target.value
                      setCustomDuration(raw)
                      const minutes = parseNumericInput(raw, 0, 1, 600)
                      if (minutes > 0) setDuration(minutes)
                    }}
                    placeholder="مثلاً ۸۰"
                    className="input w-28 text-center tabular-nums"
                  />
                  <span className="text-[11px] font-medium leading-5 text-slate-500">همین عدد به‌عنوان مدت پاسخ‌گویی روی سربرگ برگهٔ A4 درج می‌شود.</span>
                </div>
              </section>
            </div>

            {/* ── ستون کنار: کادر واحد چسبان با تب‌های «مشخصات و تولید» و «تاریخچه آزمون‌ها» ── */}
            <div className="sticky top-20 self-start space-y-6 lg:col-span-4">
              <section className="card overflow-hidden p-0">
                <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex items-center gap-1.5 rounded-2xl bg-slate-200/70 p-1">
                    <button
                      onClick={() => setSidebarTab('build')}
                      aria-pressed={sidebarTab === 'build'}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-black transition ${
                        sidebarTab === 'build' ? 'bg-white text-brand-950 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-brand-800'
                      }`}
                    >
                      ⚙️ مشخصات و تولید
                    </button>
                    <button
                      onClick={() => setSidebarTab('history')}
                      aria-pressed={sidebarTab === 'history'}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-black transition ${
                        sidebarTab === 'history' ? 'bg-white text-brand-950 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-brand-800'
                      }`}
                    >
                      🗂️ تاریخچه آزمون‌ها
                      {archive.length > 0 && (
                        <span className="rounded-full bg-brand-700 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-white">
                          {fmtFa(archive.length)}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
                {sidebarTab === 'build' && (
                  <>
                <dl className="space-y-2.5 px-5 py-4 text-[12px] leading-7">
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">رشته</dt>
                    <dd className="font-bold text-brand-950">{FIELD_LABELS[field]}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">پایه</dt>
                    <dd className="font-bold text-brand-950">{grade === 'comprehensive' ? 'جامع (همهٔ پایه‌ها)' : `پایهٔ ${GRADE_LABELS[grade]}`}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">درس‌ها</dt>
                    <dd className="max-w-[62%] truncate text-left font-bold text-brand-950" title={subjectsLabel}>{subjectsLabel || '—'}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">تعداد کل سؤالات</dt>
                    <dd className="font-black tabular-nums text-brand-950">{fmtFa(totalCount)} سؤال</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">منبع سؤالات</dt>
                    <dd className="font-bold text-brand-950">{toFarsiNumber(safeAiCount)} سؤال هوش مصنوعی · {toFarsiNumber(totalCount - safeAiCount)} سؤال بانک آزمون</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">نوع سؤالات</dt>
                    <dd className="font-bold text-brand-950">{questionTypeLabel}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">زمان</dt>
                    <dd className="font-black tabular-nums text-brand-950">{fmtFa(duration)} دقیقه</dd>
                  </div>
                </dl>
                <div className="border-t border-slate-100 bg-white px-5 py-4">
                  <button
                    onClick={generatePreview}
                    disabled={generating}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 text-[14px] font-black text-white shadow-lift transition hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-80"
                  >
                    {generating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}
                    {generating ? 'در حال پردازش...' : 'تولید پیش‌نمایش آزمون'}
                  </button>
                  {notice && (
                    <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-2.5 text-[11px] font-bold leading-6 text-amber-900" role="status">
                      {notice}
                    </p>
                  )}
                </div>
                  </>
                )}
                {sidebarTab === 'history' && (
                <div className="px-5 py-4">

                  {savingArchive && (
                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold text-brand-700">
                      <Loader2 className="h-3 w-3 animate-spin" /> در حال ذخیرهٔ نسخهٔ فعلی آزمون...
                    </p>
                  )}
                  {archiveLoading ? (
                  <p className="mt-3 flex items-center gap-2 text-[11px] font-bold text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> در حال بارگذاری تاریخچه...
                  </p>
                ) : archive.length === 0 ? (
                  <p className="mt-3 rounded-2xl bg-slate-50 px-4 py-3 text-[11px] font-bold leading-5 text-slate-500">
                    هنوز آزمونی ثبت نشده است
                  </p>
                ) : (
                  <ul className="max-h-[500px] space-y-2 overflow-y-auto pr-1">
                    {archive.map((a) => (
                      <li key={a.id} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-black text-brand-950" title={a.title}>{a.title}</p>
                            <p className="mt-0.5 truncate text-[10px] leading-5 text-slate-500">
                              {a.subject || '—'} · {a.grade === 'comprehensive' ? 'جامع' : GRADE_LABELS[a.grade] || a.grade || '—'} · {a.created_at ? new Date(a.created_at).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : ''}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-black text-brand-800 ring-1 ring-brand-200">
                            {fmtFa(a.total_questions ?? 0)} سؤال
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <button
                            onClick={() => loadArchiveExam(a.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3 py-1.5 text-[11px] font-black text-white transition hover:bg-brand-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> بارگذاری و ویرایش
                          </button>
                          <button
                            onClick={() => removeArchiveExam(a.id)}
                            aria-label="حذف از تاریخچه"
                            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                </div>
                )}
              </section>

              {/* ── پیش‌نویس‌های قدیمی (فقط مشاهده و حذف) ── */}
              {drafts.length > 0 && (
                <section className="card p-5">
                  <h2 className="flex items-center gap-2 text-[13px] font-black text-brand-950">
                    <ChevronDown className="h-4 w-4 rotate-[-90deg] text-brand-700" /> پیش‌نویس‌های قدیمی ({fmtFa(drafts.length)})
                  </h2>
                  <p className="mt-1.5 text-[10px] leading-5 text-slate-500">قالب آزمون‌ساز به کنکوری تغییر کرده است؛ پیش‌نویس‌های قبلی فقط برای مشاهده و حذف نگه داشته شده‌اند.</p>
                  <ul className="mt-3 max-h-72 space-y-2 overflow-auto">
                    {drafts.map((d) => (
                      <li key={d.id} className="flex items-start justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/60 p-3">
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-black text-brand-950">{d.title}</p>
                          <p className="mt-0.5 text-[10px] leading-5 text-slate-500">
                            {fmtFa(d.totalQuestions ?? 0)} سؤال · {fmtFa(d.duration ?? 0)} دقیقه
                          </p>
                        </div>
                        <button onClick={() => removeDraft(d.id)} aria-label="حذف پیش‌نویس" className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </>
        )}

        {/* ════════════════════════ گام ۲ — پیش‌نمایش و ویرایش ════════════════════════ */}
        {step === 'preview' && (
          <>
            <div className="space-y-4 lg:col-span-8">
              <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <h2 className="flex items-center gap-2 text-[16px] font-black text-brand-950">
                    <Wand2 className="h-5 w-5 text-brand-700" /> پیش‌نمایش سؤالات
                  </h2>
                  <p className="mt-1 text-[11px] font-medium text-slate-500">قبل از چاپ، سؤال‌ها را ویرایش کن: حذف، بالا/پایین بردن.</p>
                </div>
                <span className="chip bg-brand-50 text-brand-800 ring-1 ring-brand-200">{fmtFa(questions.length)} سؤال</span>
              </section>

              {questions.length === 0 ? (
                <section className="card p-8 text-center">
                  <Info className="mx-auto h-8 w-8 text-amber-500" />
                  <p className="mt-3 text-[13px] font-bold text-slate-600">همهٔ سؤال‌ها حذف شدند.</p>
                  <button onClick={() => setStep('form')} className="mt-4 inline-flex items-center gap-2 rounded-2xl border border-brand-200 bg-white px-5 py-2.5 text-[12px] font-bold text-brand-800 transition hover:bg-brand-50">
                    <RotateCcw className="h-4 w-4" /> بازگشت به فرم
                  </button>
                </section>
              ) : (
                <ol className="space-y-4">
                  {questions.map((q, idx) => (
                    <li key={q.id ?? idx} className="card p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-brand-700 text-[12px] font-black text-white">{fmtFa(idx + 1)}</span>
                          {q.subject && (
                            <span className="chip bg-sky-50 text-sky-800 ring-1 ring-sky-200">{subjectFa(q.subject)}</span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-black text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100">
                            <span>سطح:</span>
                            <CustomDropdown
                              ariaLabel={`تغییر سطح سختی سؤال ${fmtFa(idx + 1)}`}
                              value={['آسان', 'متوسط', 'سخت', 'کنکوری'].includes(q.difficulty) ? q.difficulty : 'متوسط'}
                              onChange={(v) => updateQuestionDifficulty(idx, v)}
                              options={
                                q.difficulty === 'کنکوری'
                                  ? [{ value: 'آسان', label: 'آسان' }, { value: 'متوسط', label: 'متوسط' }, { value: 'سخت', label: 'سخت' }, { value: 'کنکوری', label: 'کنکوری' }]
                                  : [{ value: 'آسان', label: 'آسان' }, { value: 'متوسط', label: 'متوسط' }, { value: 'سخت', label: 'سخت' }]
                              }
                              className="w-20"
                              menuClassName="w-28"
                              bare
                            />
                          </span>
                          {q.source_tag && (
                            <span className="chip bg-amber-50 text-amber-800 ring-1 ring-amber-200" title="این تگ فقط در پیش‌نمایش دیده می‌شود و در برگهٔ چاپی نمی‌آید">
                              {q.source_tag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, -1)}
                            disabled={idx === 0}
                            aria-label="بالا بردن سؤال"
                            title="بالا بردن"
                            className="rounded-xl border border-slate-200 bg-white p-2 text-brand-800 transition hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveQuestion(idx, +1)}
                            disabled={idx === questions.length - 1}
                            aria-label="پایین آوردن سؤال"
                            title="پایین آوردن"
                            className="rounded-xl border border-slate-200 bg-white p-2 text-brand-800 transition hover:border-brand-300 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeQuestion(q.id ?? idx)}
                            aria-label="حذف سؤال"
                            title="حذف"
                            className="rounded-xl border border-red-100 bg-red-50/60 p-2 text-red-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <div className="math-content mt-3 text-[13px] font-bold leading-7 text-brand-950">
                        <MathText content={q.text || q.question_text || q.title || ''} className="text-slate-800 text-base" />
                      </div>
                      {(q.figure_svg || q.diagram_svg) && (
                        <figure className="figure-svg-box mt-3 overflow-hidden rounded-2xl border border-teal-200/70 bg-white p-3 shadow-inner">
                          <div
                            className="mx-auto max-w-sm [&>svg]:max-h-56 [&>svg]:w-full"
                            dangerouslySetInnerHTML={{
                              __html: sanitizeSvg(q.figure_svg || q.diagram_svg),
                            }}
                          />
                        </figure>
                      )}
                      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
                        {(q.options || []).map((opt, oi) => {
                          const correct = oi === Number(q.correct_answer) - 1
                          return (
                            <li
                              key={oi}
                              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] leading-6 ${
                                correct
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'
                                  : 'border-slate-200 bg-slate-50/60 text-slate-600'
                              }`}
                            >
                              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${correct ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                                {fmtFa(oi + 1)}
                              </span>
                              <div className="math-inline min-w-0 flex-1">
                                <MathText content={opt || ''} className="text-slate-700 text-sm" />
                              </div>
                              {correct && <Check className="mr-auto h-4 w-4 shrink-0 self-center text-emerald-600" />}
                            </li>
                          )
                        })}
                      </ol>
                      {(q.explanation || '').trim() && (
                        <div className="math-content mt-3 rounded-2xl border border-violet-100 bg-violet-50/60 px-3 py-2.5">
                          <p className="text-[10px] font-black text-violet-800">🔑 پاسخ تشریحی کلید (فقط در پاسخ‌نامهٔ چاپی می‌آید)</p>
                          <MathText content={q.explanation} className="mt-1 text-[11.5px] leading-6 text-slate-700" />
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {/* ── افزودن سؤال جدید بدون تولید مجدد کل آزمون ── */}
              <button
                type="button"
                onClick={openAddQuestionModal}
                disabled={addLoading}
                className="group mt-4 flex w-full items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/40 px-6 py-5 text-[13px] font-black text-brand-700 transition hover:border-brand-500 hover:bg-brand-50 hover:text-brand-900 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm transition group-hover:scale-110 group-hover:bg-brand-800">
                  <Plus className="h-5 w-5" />
                </span>
                افزودن سؤال جدید به این آزمون
              </button>

              <p className="rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-2.5 text-[10px] font-bold leading-6 text-amber-800">
                «تگ منبع» (مثلاً کنکور ۱۴۰۱، قلم‌چی یا تألیفی AI) فقط در این پیش‌نمایش نمایش داده می‌شود و در برگهٔ چاپی نهایی هرگز نمی‌آید.
              </p>
            </div>

            {/* ── ستون کنار: خلاصهٔ نهایی + چاپ برگه ── */}
            <div className="space-y-6 lg:col-span-4">
              <section className="card overflow-hidden p-0 lg:sticky lg:top-20">
                <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
                  <h2 className="flex items-center gap-2 text-[14px] font-black text-brand-950"><FileText className="h-4 w-4 text-brand-700" /> خلاصهٔ برگهٔ امتحانی</h2>
                </div>
                <dl className="space-y-2.5 px-5 py-4 text-[12px] leading-7">
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">مدرسه</dt>
                    <dd className="max-w-[60%] truncate text-left font-bold text-brand-950" title={schoolName}>{schoolName.trim() || 'مدرسهٔ نمونه'}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">رشته / پایه</dt>
                    <dd className="font-bold text-brand-950">{FIELD_PRINT_LABELS[field]} · {grade === 'comprehensive' ? 'جامع' : `پایهٔ ${GRADE_LABELS[grade]}`}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">درس‌ها / تعداد</dt>
                    <dd className="max-w-[62%] truncate text-left font-bold text-brand-950" title={subjectsLabel}>{subjectsLabel || '—'} · {fmtFa(totalCount)} سؤال</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">نوع سؤالات</dt>
                    <dd className="font-bold text-brand-950">{questionTypeLabel}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-dashed border-slate-100 pb-2">
                    <dt className="text-slate-500">تعداد سؤال نهایی</dt>
                    <dd className="font-black tabular-nums text-brand-950">{fmtFa(questions.length)} سؤال</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">زمان آزمون</dt>
                    <dd className="font-black tabular-nums text-brand-950">{fmtFa(duration)} دقیقه</dd>
                  </div>
                </dl>
                <div className="border-t border-slate-100 bg-white px-5 py-4">
                  <button
                    onClick={() => confirmAndPrint('questions')}
                    disabled={printing || questions.length === 0}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500/15 py-4 text-[14px] font-black text-emerald-800 ring-1 ring-emerald-400/70 shadow-[0_0_26px_rgba(16,185,129,0.45)] backdrop-blur transition hover:bg-emerald-500/25 hover:text-emerald-900 hover:shadow-[0_0_38px_rgba(16,185,129,0.65)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {printing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Printer className="h-5 w-5" />}
                    {printing ? 'در حال آماده‌سازی برگه…' : '🖨️ چاپ برگه امتحانی و دریافت فایل PDF'}
                  </button>
                  <button
                    onClick={() => confirmAndPrint('answers')}
                    disabled={printing || questions.length === 0}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-500/10 py-3.5 text-[13px] font-black text-violet-800 ring-1 ring-violet-400/60 backdrop-blur transition hover:bg-violet-500/20 hover:text-violet-900 hover:shadow-[0_0_26px_rgba(139,92,246,0.35)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {printing ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <FileText className="h-4.5 w-4.5" />}
                    🔑 چاپ پاسخ‌نامهٔ تشریحی (فایل PDF جداگانه)
                  </button>
                  {/* ذخیرهٔ دستی: هر وقت دبیر سؤال‌ها را کم‌وزیاد کرد، نسخهٔ ویرایش‌شده در تاریخچه ثبت می‌شود */}
                  <button
                    onClick={() => saveToOfflineHistory(questions, { showSuccess: true })}
                    disabled={savingArchive || questions.length === 0}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/70 bg-transparent py-3 text-[12px] font-black text-emerald-800 transition hover:bg-emerald-500/10 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingArchive ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {savingArchive ? 'در حال ذخیره در تاریخچه…' : 'ذخیره در تاریخچه آزمون‌ها'}
                  </button>
                  <button
                    onClick={() => setStep('form')}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-brand-200 bg-white py-3 text-[12px] font-bold text-brand-800 transition hover:bg-brand-50"
                  >
                    <RotateCcw className="h-4 w-4" /> بازگشت و تغییر تنظیمات
                  </button>
                  {notice && (
                    <p className={`mt-3 rounded-2xl px-4 py-2.5 text-[11px] font-bold leading-6 ${notice.startsWith('⚠️') ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`} role="status">
                      {notice}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>

      {/* ── برگهٔ چاپی: در portal به body مانت می‌شود؛ window.print() آن را چاپ می‌کند ── */}
      {printDoc && createPortal(<PrintExam doc={printDoc} mode={printDoc.mode} />, document.body)}

      {/* ── پوشش تمام‌صفحهٔ «در حال تولید»: با پرتال مستقیماً روی body مانت می‌شود تا کل صفحه (هدر/فوتر) یکدست و کامل تار شود ── */}
      {generating &&
        createPortal(
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 backdrop-blur-md w-screen h-screen" role="alertdialog" aria-modal="true" aria-label="در حال تولید پیش‌نمایش">
          <div className="w-full max-w-md rounded-3xl border border-emerald-100 bg-white p-8 text-center shadow-lift">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 ring-1 ring-emerald-100">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
            </span>
            <h3 className="mt-5 text-base font-black leading-7 text-slate-800">
              در حال تولید، اعتبارسنجی و رسم اشکال هندسی... (این فرآیند ممکن است ۱ تا ۲ دقیقه زمان ببرد)
            </h3>
            <div
              className="mb-2 text-lg font-bold text-slate-700 tabular-nums font-vazirmatn"
              aria-live="polite"
            >
              {toFarsiNumber(Math.round(progressPercent))}٪
            </div>
            <div
              className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-emerald-100"
              role="progressbar"
              aria-valuenow={Math.round(progressPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="درصد پیشرفت تولید آزمون"
            >
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-500 transition-[width] duration-200 ease-out"
                style={{ width: `${Math.round(progressPercent)}%` }}
              />
            </div>
            {/* پیام پویای مرحلهٔ جاری تولید — مستقیماً داخل پنجرهٔ لودینگ */}
            <p className="mt-3 text-[12px] font-bold text-slate-600" aria-live="polite">
              {generatingMessage || 'در حال اتصال به موتور هوش مصنوعی...'}
            </p>
            <p className="mt-1.5 text-[11px] font-medium text-slate-500">لطفاً صفحه را نبندید؛ سامانه در حال طراحی دقیق سؤالات و اشکال است.</p>
          </div>
        </div>,
        document.body,
      )}

      {/* ── مودال «افزودن سؤال جدید»: با پرتال روی body تا بالای همهٔ لایه‌ها باز شود ── */}
      {addModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-md w-screen h-screen"
            role="dialog"
            aria-modal="true"
            aria-label="افزودن سؤال جدید به آزمون"
          >
            <div className="w-full max-w-md rounded-3xl border border-brand-100 bg-white p-6 shadow-lift">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
                  <Plus className="h-5 w-5 text-brand-700" /> افزودن سؤال جدید
                </h3>
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  disabled={addLoading}
                  aria-label="بستن مودال"
                  className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label htmlFor="addq-subject" className="text-[11px] font-bold text-slate-600">درس</label>
                  <CustomDropdown
                    id="addq-subject"
                    value={addForm.subject}
                    onChange={(v) => setAddForm((prev) => ({ ...prev, subject: v, topic: '' }))}
                    options={availableSubjects.map((s) => ({ value: s.id, label: s.label }))}
                    className="mt-1.5 w-full"
                    ariaLabel="انتخاب درس سؤال جدید"
                  />
                </div>

                {addTopicOptions.length > 0 && (
                  <div>
                    <label htmlFor="addq-topic" className="text-[11px] font-bold text-slate-600">مبحث (اختیاری — خالی یعنی از کل درس)</label>
                    <CustomDropdown
                      id="addq-topic"
                      value={addForm.topic}
                      onChange={(v) => setAddForm((prev) => ({ ...prev, topic: v }))}
                      options={[{ value: '', label: 'همهٔ مباحث این درس' }, ...addTopicOptions.map((t) => ({ value: t, label: t }))]}
                      className="mt-1.5 w-full"
                      ariaLabel="انتخاب مبحث سؤال جدید"
                    />
                  </div>
                )}

                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="addq-diff" className="text-[11px] font-bold text-slate-600">سطح دشواری</label>
                    <CustomDropdown
                      id="addq-diff"
                      value={addForm.difficulty}
                      onChange={(v) => setAddForm((prev) => ({ ...prev, difficulty: v }))}
                      options={SUBJECT_DIFFICULTY_OPTIONS.map((dOpt) => ({ value: dOpt, label: dOpt }))}
                      className="mt-1.5 w-full"
                      ariaLabel="سطح دشواری سؤال جدید"
                    />
                  </div>
                  <div>
                    <label htmlFor="addq-count" className="text-[11px] font-bold text-slate-600">تعداد سؤال</label>
                    <input
                      id="addq-count"
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      value={toFarsiNumber(addForm.count)}
                      onChange={(e) => setAddForm((prev) => {
                        const c = parseNumericInput(e.target.value, 1, 1, 20)
                        // تعداد سؤال AI هرگز از تعداد کل بیشتر نمی‌شود (اسلایدر گسسته)
                        return { ...prev, count: c, aiCount: Math.min(prev.aiCount, c) }
                      })}
                      className="input mt-1.5 w-20 px-3 py-2 font-vazirmatn text-right text-[13px] font-black tabular-nums"
                    />
                  </div>
                </div>

                {/* اسلایدر گسستهٔ منبع سؤال — گام ۱ از ۰ تا تعداد انتخابی؛
                    با ۱ سؤال فقط ۰ یا ۱۰۰٪ ممکن است (هیچ درصد اعشاریِ ناممکنی) */}
                <div>
                  <span className="text-[11px] font-bold text-slate-600">منبع سؤال</span>
                  <div className="mt-1.5 flex items-center gap-3 text-[10px] font-black text-slate-400">
                    <span className="shrink-0">بانک مؤسسات</span>
                    <input
                      id="addq-source"
                      type="range"
                      min={0}
                      max={addForm.count}
                      step={1}
                      value={Math.min(addForm.aiCount, addForm.count)}
                      onChange={(e) => setAddForm((prev) => ({ ...prev, aiCount: Number(e.target.value) }))}
                      className="w-full accent-emerald-600"
                      aria-label="تعداد سؤال تألیفی هوش مصنوعی"
                    />
                    <span className="shrink-0">هوش مصنوعی</span>
                  </div>
                  <p className="mt-1.5 rounded-xl bg-slate-50 px-3 py-2 text-center text-[11px] font-black leading-5 text-brand-950" aria-live="polite">
                    {toFarsiNumber(Math.min(addForm.aiCount, addForm.count))} سؤال تألیفی هوش مصنوعی + {toFarsiNumber(addForm.count - Math.min(addForm.aiCount, addForm.count))} سؤال بانک مؤسسات معتبر
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={addQuestionsToExam}
                disabled={addLoading}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-brand-600 to-emerald-700 px-6 py-3.5 text-[13px] font-black text-white shadow-md transition hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-60"
              >
                {addLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}
                {addLoading ? 'در حال تولید سؤال جدید...' : 'تولید و افزودن به آزمون'}
              </button>
              <p className="mt-2.5 text-center text-[10px] font-medium text-slate-500">سؤال‌های تازه بدون تغییر بقیهٔ آزمون به انتهای لیست اضافه می‌شوند.</p>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

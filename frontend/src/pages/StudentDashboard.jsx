import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Sparkles,
  BookOpen,
  Microscope,
  Sigma,
  Atom,
  FlaskConical,
  Route,
  GitBranch,
  ArrowLeft,
  Loader2,
  Waypoints,
  HeartHandshake,
  SearchCheck,
  Map,
  GraduationCap,
  ShieldCheck,
  Compass,
  BookOpenCheck,
  ScrollText,
  CalendarDays,
  History,
  Fingerprint,
  ClipboardList,
  BadgeCheck,
  Send,
  AlertTriangle,
  School,
  KeyRound,
  CheckCircle2,
  Clock3,
  X,
} from 'lucide-react'
import client, { friendlyError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import CustomDropdown from '../components/CustomDropdown'
import CurriculumCascader from '../components/CurriculumCascader'
import { TOTAL_CONCEPTS } from '../lib/curriculum/iranHighSchoolCurriculum'
import { toFarsiNumber, subjectFa, subjectLabel } from '../utils/faNumbers'

const SUBJECTS = [
  { value: 'math', label: 'ریاضی', Icon: Sigma },
  { value: 'physics', label: 'فیزیک', Icon: Atom },
  { value: 'chemistry', label: 'شیمی', Icon: FlaskConical },
]
const GRADES = [10, 11, 12]
const MAJOR_FA = { math: 'ریاضی', empirical: 'تجربی' }

// برچسب‌های فارسی برای تگ‌های رفتاری/شناختیِ مفاهیم (هیچ انگلیسی‌ای در UI دیده نمی‌شود)
const tagMap = {
  identify_error: 'شناسایی خطا',
  predict: 'پیش‌بینی',
  explain: 'توضیح مفهومی',
  calculate: 'محاسبه',
  compare: 'مقایسه',
  formulate: 'فرمول‌بندی',
  evaluate: 'ارزیابی',
  recall: 'یادآوری',
  solve: 'حل مسئله',
  convert_representation: 'تبدیل بازنمایی',
}

const HISTORY_CHIP = {
  stable: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  growing: 'bg-amber-50 text-amber-800 ring-amber-200',
  remedial: 'bg-rose-50 text-rose-800 ring-rose-200',
  insufficient: 'bg-slate-100 text-slate-600 ring-slate-200',
}

const TIER_FA = {
  stable: 'تسلط کامل',
  growing: 'شهود پیشرو',
  isolated: 'تفکر جزیره‌ای',
  island: 'تفکر جزیره‌ای',
  remedial: 'نیاز به بازسازی',
  insufficient: 'شواهد ناکافی',
  MASTERED: 'تسلط کامل',
  ILLUSION_OF_COMPETENCE: 'تست موفق، استدلال در حال رشد',
  JARGON_DEPENDENT: 'وابسته به اصطلاح',
  PARTIAL_FRAGMENTED: 'تکه‌تکه اما امیدبخش',
  UNSTRUCTURED: 'بی‌ساختار',
}

const TIER_CHIP = {
  stable: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  growing: 'bg-amber-50 text-amber-800 ring-amber-200',
  isolated: 'bg-orange-50 text-orange-800 ring-orange-200',
  island: 'bg-orange-50 text-orange-800 ring-orange-200',
  remedial: 'bg-rose-50 text-rose-800 ring-rose-200',
}

const faDateShort = (iso) =>
  iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'medium' }) : '—'

const HOW_STEPS = [
  { Icon: SearchCheck, title: '۱. زنجیرهٔ ۵ مرحله‌ای', text: 'از مفهوم تا کاربرد: پرسشِ مفهومی، محاسبه، پیش‌بینی، نقدِ استدلال و توضیحِ ساده.' },
  { Icon: Waypoints, title: '۲. بدون بازخورد لحظه‌ای', text: 'حین آزمون چیزی فاش نمی‌شود؛ پاسخ‌ها جمع می‌شوند تا تحلیل یکپارچه انجام شود.' },
  { Icon: Map, title: '۳. کارنامهٔ اشعهٔ ایکس', text: 'شکارِ تناقض میان پاسخ‌ها، گره‌های کلیدیِ یادگیری و راهکارِ کیفی.' },
]

// تمِ رنگی و آیکونیِ هر درس — کارت‌های آزمون را زنده و متمایز می‌کند
const SUBJECT_THEME = {
  math: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  mathematics: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  calculus: { Icon: Sigma, grad: 'from-indigo-500 to-blue-600', chip: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  geometry: { Icon: Compass, grad: 'from-blue-500 to-indigo-600', chip: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200' },
  discrete: { Icon: Sigma, grad: 'from-violet-500 to-indigo-600', chip: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200' },
  statistics: { Icon: Sigma, grad: 'from-sky-500 to-indigo-500', chip: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200' },
  physics: { Icon: Atom, grad: 'from-sky-500 to-cyan-600', chip: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200' },
  chemistry: { Icon: FlaskConical, grad: 'from-amber-500 to-orange-600', chip: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
  biology: { Icon: Microscope, grad: 'from-emerald-500 to-teal-600', chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  experimental: { Icon: Microscope, grad: 'from-emerald-500 to-teal-600', chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  literature: { Icon: BookOpen, grad: 'from-rose-500 to-pink-600', chip: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
  english: { Icon: BookOpen, grad: 'from-fuchsia-500 to-pink-600', chip: 'bg-fuchsia-50 text-fuchsia-700 ring-1 ring-fuchsia-200' },
  arabic: { Icon: BookOpen, grad: 'from-violet-500 to-purple-600', chip: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200' },
}
const DEFAULT_SUBJECT_THEME = { Icon: ClipboardList, grad: 'from-emerald-500 to-teal-600', chip: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' }
const examTheme = (subject) => {
  const key = String(subject ?? '').toLowerCase().replace(/_/g, '-').split('-')[0]
  return SUBJECT_THEME[key] ?? DEFAULT_SUBJECT_THEME
}

/** حلقهٔ امتیاز — امتیازِ آزمونِ داده‌شده را به‌صورت بصری و زنده نشان می‌دهد. */
function ScoreRing({ value = 0, size = 46 }) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
  const r = (size - 7) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (pct / 100) * circ
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth="5" className="stroke-emerald-100" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className="stroke-emerald-500 transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute text-[11px] font-black text-emerald-800">{toFarsiNumber(pct)}</span>
    </span>
  )
}

export default function StudentDashboard() {
  const { user, token, persist } = useAuth()
  const navigate = useNavigate()

  const [tab, setTab] = useState('topic') // topic | wrong_answer

  // مسیر A
  const [subject, setSubject] = useState('physics')
  const [grade, setGrade] = useState(user?.grade ?? 11)
  const [concepts, setConcepts] = useState([])
  const [conceptId, setConceptId] = useState('')
  const [loadingConcepts, setLoadingConcepts] = useState(false)

  // مسیر B
  const [problemText, setProblemText] = useState('')
  const [wrongAnswer, setWrongAnswer] = useState('')
  const [wrongConceptId, setWrongConceptId] = useState('')
  const [allConcepts, setAllConcepts] = useState([])

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState(null) // null = در حال بارگذاری | [] = خالی
  const [assigned, setAssigned] = useState({ pending: [], completed: [] })
  const [assignedError, setAssignedError] = useState('')
  const [startingAssignment, setStartingAssignment] = useState('')
  const [onlineExams, setOnlineExams] = useState([])
  const [examsLoading, setExamsLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [started, setStarted] = useState(false) // false = صفحهٔ خوش‌آمد، true = جریان فهم‌سنجی
  // نشانگرِ بخشِ «مفهوم را انتخاب کن» برای اسکرولِ نرم پس از شروع
  const conceptSelectorRef = useRef(null)

  // ── عضویت در کلاس درس (چندمستأجری) ──
  const [enrollment, setEnrollment] = useState(null)
  const [enrollmentLoading, setEnrollmentLoading] = useState(true)
  const [joinCode, setJoinCode] = useState('')
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [joinCelebration, setJoinCelebration] = useState('')
  const [changingClass, setChangingClass] = useState(false)

  // پس از شروعِ فهم‌سنجی، صفحه به‌آرامی به انتخاب‌گرِ مفهوم می‌رود تا
  // کاربر مستقیم روی گامِ ۱ (رشته و پایه) قرار بگیرد و دستی اسکرول نکند.
  useEffect(() => {
    if (!started || tab !== 'topic') return undefined
    const timer = setTimeout(() => {
      conceptSelectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 120)
    return () => clearTimeout(timer)
  }, [started, tab])

  // وضعیتِ عضویت در کلاس (از سمتِ سرور؛ منبعِ اصلیِ حقیقت)
  useEffect(() => {
    let alive = true
    client
      .get('/api/student/classroom')
      .then(({ data }) => alive && setEnrollment(data?.enrolled ? data : false))
      .catch(() => alive && setEnrollment(false))
      .finally(() => alive && setEnrollmentLoading(false))
    return () => {
      alive = false
    }
  }, [])

  // پاک‌شدنِ خودکارِ توستِ موفقیت
  useEffect(() => {
    if (!joinCelebration) return undefined
    const timer = setTimeout(() => setJoinCelebration(''), 7000)
    return () => clearTimeout(timer)
  }, [joinCelebration])

  const submitJoinCode = async (event) => {
    event?.preventDefault?.()
    const code = joinCode.trim().toUpperCase()
    setJoinError('')
    if (code.length !== 6) {
      setJoinError('کد عضویت باید دقیقاً ۶ کاراکتر باشد.')
      return
    }
    setJoining(true)
    try {
      const { data } = await client.post('/api/student/join-classroom', { join_code: code })
      if (token) {
        persist(token, {
          ...user,
          school_id: data?.school_id ?? user?.school_id,
          classroom_id: data?.classroom_id ?? user?.classroom_id,
          grade: data?.grade ?? user?.grade,
        })
      }
      setEnrollment({
        enrolled: true,
        school_id: data?.school_id,
        classroom_id: data?.classroom_id,
        school_name: data?.school_name || '',
        classroom_name: data?.classroom_name || '',
        grade: data?.grade,
        major: data?.major,
      })
      setJoinCode('')
      setChangingClass(false)
      setJoinCelebration(
        `به کلاس «${data?.classroom_name || ''}» پیوستی! 🎉 فهم‌سنجی‌ها و آزمون‌های کلاس به‌روز شد.`,
      )
      loadOnlineExams()
      loadAssigned()
    } catch (err) {
      setJoinError(friendlyError(err))
    } finally {
      setJoining(false)
    }
  }

  // بارگذاری مفاهیم مسیر A
  useEffect(() => {
    let alive = true
    setLoadingConcepts(true)
    setError('')
    client
      .get(`/api/concepts/${subject}/${grade}`)
      .then(({ data }) => {
        if (!alive) return
        setConcepts(data.concepts ?? [])
        setConceptId((prev) => (data.concepts?.some((c) => String(c.id) === String(prev)) ? prev : ''))
      })
      .catch((err) => alive && setError(friendlyError(err)))
      .finally(() => alive && setLoadingConcepts(false))
    return () => {
      alive = false
    }
  }, [subject, grade])

  // بارگذاری همهٔ مفاهیم برای مسیر B (یک بار)
  useEffect(() => {
    client
      .get('/api/concepts')
      .then(({ data }) => setAllConcepts(data.concepts ?? []))
      .catch(() => setAllConcepts([]))
  }, [])

  // بارگذاری تاریخچهٔ آزمون‌های خود دانش‌آموز — دادهٔ واقعی دیتابیس
  useEffect(() => {
    let alive = true
    client
      .get('/api/student/history')
      .then(({ data }) => alive && setHistory(Array.isArray(data?.history) ? data.history : []))
      .catch((err) => alive && setHistoryError(friendlyError(err)))
    return () => {
      alive = false
    }
  }, [])

  // ── فهم‌سنجی‌های ارجاع‌شده توسط دبیر ──
  const loadAssigned = useCallback(async () => {
    setAssignedError('')
    try {
      const { data } = await client.get('/api/student/assigned-diagnostics')
      setAssigned({
        pending: Array.isArray(data?.pending) ? data.pending : [],
        completed: Array.isArray(data?.completed) ? data.completed : [],
      })
    } catch (err) {
      setAssignedError(friendlyError(err))
    }
  }, [])

  useEffect(() => {
    loadAssigned()
  }, [loadAssigned])

  const loadOnlineExams = useCallback(async () => {
    try {
      const { data } = await client.get('/api/exams')
      setOnlineExams(Array.isArray(data?.exams) ? data.exams : [])
    } catch {
      setOnlineExams([])
    } finally {
      setExamsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadOnlineExams()
    // آزمونی که معلم همین حالا ساخته باید بدونِ رفرش دیده شود.
    const onFocus = () => loadOnlineExams()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadOnlineExams])

  const assignedBySession = useMemo(() => {
    const map = {}
    for (const a of assigned.completed ?? []) {
      if (a.session_id) map[String(a.session_id)] = a
    }
    return map
  }, [assigned.completed])

  const startAssigned = async (assignment) => {
    setAssignedError('')
    setStartingAssignment(assignment.id)
    try {
      const { data } = await client.post(
        `/api/student/assigned-diagnostics/${assignment.id}/start`,
        {},
        { timeout: 60000 },
      )
      navigate(`/exam/${data.session_id}`, {
        state: { assignmentId: assignment.id, fromAssignment: true },
      })
    } catch (err) {
      setAssignedError(friendlyError(err))
    } finally {
      setStartingAssignment('')
    }
  }

  const selectedConcept = useMemo(
    () => concepts.find((c) => String(c.id) === String(conceptId)) ?? null,
    [concepts, conceptId],
  )

  // ── آزمونِ فهم‌سنجی شناختی (X-Ray) ──────────────────────────────────────
  // ── انتخابِ سلسله‌مراتبی (فاز ۲۹) ──
  // آبجکتِ کاملِ {major, grade, subjectId, subjectTitle, chapterTitle,
  //   conceptId, conceptTitle} که هم برای UI لازم است هم برای payloadِ API.
  const [curriculumSelection, setCurriculumSelection] = useState(null)
  const [xrayTopic, setXrayTopic] = useState('')
  const [xrayStarting, setXrayStarting] = useState(false)
  const [xrayError, setXrayError] = useState('')

  const startCognitiveAssessment = async () => {
    // مفهومِ انتخاب‌شده اولویت دارد؛ متنِ آزاد فقط وقتی معنا دارد که مفهوم نباشد.
    const typed = xrayTopic.trim()
    const conceptIdToUse = selectedConcept?.id ?? null
    const topic = (selectedConcept?.name || typed).trim()
    if (typed && conceptIdToUse && typed !== selectedConcept?.name) {
      setXrayError(
        `«${typed}» با مفهومِ انتخاب‌شده («${selectedConcept?.name}») یکی نیست. ` +
          'یا کادر را خالی کن یا همان مفهومِ فهرست را نگه دار.',
      )
      return
    }
    if (!conceptIdToUse) {
      setXrayError('این مبحث در بانک مفاهیم نیست؛ از فهرستِ پایین یکی را انتخاب کن یا مبحث را با معلمت اضافه کن.')
      return
    }
    if (topic.length < 2) {
      setXrayError('از فهرستِ پایین یک مفهوم انتخاب کن.')
      return
    }
    setXrayStarting(true)
    setXrayError('')
    try {
      // یک موتور، یک مسیر: زنجیرهٔ ۵ مرحله‌ای از /api/assess/start ساخته می‌شود.
      // مبحث باید یکی از مفاهیمِ بانک باشد تا سؤال‌ها به گزاره‌های اصلی لنگر بگیرند.

      const { data } = await client.post(
        '/api/assess/start',
        { trigger_type: 'topic_selection', concept_id: Number(conceptIdToUse), wrong_answer: null },
        { timeout: 240000 },
      )
      const sessionId = data?.session_id ?? data?.session?.id
      if (!sessionId) throw new Error('شناسهٔ جلسه از سرور دریافت نشد.')
      navigate('/exam/' + sessionId, {
        state: { startData: data, conceptName: data?.concept_name ?? topic },
      })
    } catch (err) {
      setXrayError(friendlyError(err))
    } finally {
      setXrayStarting(false)
    }
  }

  const startTopicSession = async () => {
    if (!curriculumSelection) {
      return setError('اول رشته، پایه، درس، فصل و مفهوم را انتخاب کن.')
    }
    setSubmitting(true)
    setError('')
    try {
      // ── فاز ۲۹: payloadِ کاملِ انتخابِ سلسله‌مراتبی ──
      //
      // ``concept_id`` دیگر اجباری نیست: اگر مفهوم در بانکِ ۱۶تایی باشد،
      // بک‌اند خودش با (subject, grade, name) منطبقش می‌کند؛ اگر نباشد،
      // از عنوان‌های رسمیِ همین درخت می‌سازدش. نتیجه: هر ۴۳۲ ریزمفهومِ درخت
      // قابلِ انتخاب‌اند، نه فقط آن ۱۶ تا.
      const { data } = await client.post(
        '/api/assess/start',
        {
          trigger_type: 'topic_selection',
          concept_id: null,
          wrong_answer: null,
          curriculum: {
            major: curriculumSelection.major,
            grade: String(curriculumSelection.grade),
            subjectId: curriculumSelection.subjectId,
            subjectTitle: curriculumSelection.subjectTitle,
            chapterNumber: curriculumSelection.chapterNumber,
            chapterTitle: curriculumSelection.chapterTitle,
            conceptId: curriculumSelection.conceptId,
            conceptTitle: curriculumSelection.conceptTitle,
            focusPoints: curriculumSelection.focusPoints || [],
            guardrails: curriculumSelection.guardrails || [],
          },
        },
        { timeout: 240000 },
      )
      const sessionId = data?.session_id ?? data?.session?.id
      if (!sessionId) throw new Error('شناسهٔ جلسه از سرور دریافت نشد.')
      navigate('/exam/' + sessionId, {
        state: { startData: data, conceptName: data?.concept_name ?? curriculumSelection.conceptTitle },
      })
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const startWrongAnswerSession = async () => {
    if (!wrongConceptId) {
      return setError('برای شروع آزمون جامع، مفهوم مرتبط را انتخاب کن (دفترچهٔ سؤال‌ها از همین مفهوم ساخته می‌شود).')
    }
    if (problemText.trim().length < 10 && wrongAnswer.trim().length < 5) {
      return setError('حداقل متن صورت مسئله یا پاسخ خودت را بنویس.')
    }
    setSubmitting(true)
    setError('')
    try {
      const { data } = await client.post(
        '/api/assess/start',
        {
          trigger_type: 'wrong_answer',
          concept_id: Number.parseInt(wrongConceptId, 10),
          wrong_answer: {
            problem_text: problemText.trim(),
            student_answer: wrongAnswer.trim(),
            concept_id: Number.parseInt(wrongConceptId, 10),
          },
        },
        { timeout: 180000 },
      )
      const sessionId = data?.session_id ?? data?.session?.id
      if (!sessionId) throw new Error('شناسهٔ جلسه از سرور دریافت نشد.')
      navigate('/exam/' + sessionId, {
        state: {
          startData: data,
          conceptName: allConcepts.find((c) => String(c.id) === String(wrongConceptId))?.name,
        },
      })
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const today = new Date().toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="animate-fade-up space-y-6">
      {/* ── هدر داشبورد دانش‌آموز ── */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-3xl border border-white/70 bg-white/70 px-4 py-3 shadow-panel backdrop-blur">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-24 w-24 rounded-full bg-emerald-200/40 blur-2xl" />
        <div className="relative flex items-center gap-3">
          <span className="relative grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-glow">
            <GraduationCap className="h-5 w-5" />
            <Sparkles className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-amber-300 p-0.5 text-amber-900 ring-2 ring-white" />
          </span>
          <div>
            <p className="text-[14px] font-black text-slate-800">
              سلام {user?.full_name || user?.username} 👋
            </p>
            <p className="text-[10.5px] font-medium text-slate-400">پنل دانش‌آموز · {today}</p>
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          {enrollment?.enrolled && !changingClass && (
            <button
              type="button"
              onClick={() => {
                setChangingClass(true)
                setJoinError('')
              }}
              title="تغییر کلاس درس"
              className="group inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-gradient-to-l from-emerald-50 to-white px-2.5 py-1 text-[10.5px] font-black text-emerald-900 shadow-soft transition hover:border-emerald-300 hover:shadow-panel"
            >
              <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-white">
                <School className="h-3 w-3" strokeWidth={2.2} />
              </span>
              <span className="max-w-[240px] truncate">
                {enrollment.school_name} | {enrollment.classroom_name}
                {enrollment.grade
                  ? ` (${toFarsiNumber(enrollment.grade)} ${MAJOR_FA[enrollment.major] || ''})`
                  : ''}
              </span>
              <KeyRound className="h-3.5 w-3.5 text-emerald-600 transition-transform group-hover:-rotate-12" />
            </button>
          )}
          <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
            <ClipboardList className="h-3.5 w-3.5" /> {toFarsiNumber(onlineExams.length)} آزمون
          </span>
          {assigned.pending.length > 0 && (
            <span className="chip bg-amber-50 text-amber-800 ring-1 ring-amber-200">
              <Sparkles className="h-3.5 w-3.5" /> {toFarsiNumber(assigned.pending.length)} در انتظار
            </span>
          )}
        </div>
      </header>

      {/* ── توستِ موفقیتِ عضویت در کلاس ── */}
      {joinCelebration && (
        <div
          role="status"
          className="relative z-20 flex items-start gap-3 overflow-hidden rounded-3xl border border-emerald-300 bg-gradient-to-l from-emerald-100 via-emerald-50 to-white px-4 py-3 shadow-panel animate-fade-up"
        >
          <span aria-hidden className="absolute inset-y-0 right-0 w-1.5 bg-gradient-to-b from-emerald-500 to-teal-600" />
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white shadow-card">
            <CheckCircle2 className="h-[18px] w-[18px]" />
          </span>
          <p className="min-w-0 flex-1 self-center pr-1 text-[12.5px] font-black leading-6 text-emerald-900">
            {joinCelebration}
          </p>
          <button
            type="button"
            onClick={() => setJoinCelebration('')}
            aria-label="بستن"
            className="self-center rounded-xl p-1.5 text-emerald-700 transition hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ── کارتِ عضویت در کلاس درس ── */}
      {!enrollmentLoading && (!enrollment || changingClass) && (
        <section className="group relative overflow-hidden rounded-4xl border border-emerald-300/40 bg-gradient-to-bl from-emerald-600 via-emerald-700 to-teal-800 px-5 py-6 text-white shadow-lift sm:px-7">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 animate-breathe rounded-full bg-emerald-300/30 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -left-16 bottom-0 h-44 w-44 animate-breathe rounded-full bg-teal-200/20 blur-3xl" style={{ animationDelay: '1.1s' }} />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur transition-transform duration-300 group-hover:scale-105">
                <KeyRound className="h-6 w-6 text-emerald-50" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[17px] font-black leading-7">عضویت در کلاس درس</h2>
                <p className="mt-1 max-w-md text-[12px] font-medium leading-6 text-emerald-50/95">
                  کد عضویت ۶ رقمی ارائه‌شده توسط دبیر یا مدرسه را وارد کنید
                </p>
              </div>
            </div>

            <form onSubmit={submitJoinCode} className="flex w-full flex-col gap-2 lg:w-auto lg:min-w-[340px]">
              <div className="flex items-stretch gap-2">
                <input
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                    setJoinError('')
                  }}
                  maxLength={6}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="کد عضویت"
                  placeholder="ABC123"
                  className="min-w-0 flex-1 rounded-2xl border border-white/40 bg-white/95 px-4 py-3 text-center font-mono text-[22px] font-black tracking-[0.45em] text-emerald-900 placeholder:tracking-[0.35em] placeholder:text-slate-300 focus:border-white focus:outline-none focus:ring-4 focus:ring-white/25"
                />
                <button
                  type="submit"
                  disabled={joining || joinCode.trim().length !== 6}
                  className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-white px-5 py-3 text-[12.5px] font-black text-emerald-800 shadow-card transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {joining ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  پیوستن به کلاس
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {joinError ? (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-[11px] font-bold text-rose-700 ring-1 ring-white">
                    <AlertTriangle className="h-3.5 w-3.5" /> {joinError}
                  </span>
                ) : (
                  <span className="text-[10.5px] font-medium text-emerald-100/85">
                    کد را از دبیر یا مدیر مدرسه‌تان بگیرید؛ حروف کوچک خودکار به بزرگ تبدیل می‌شوند.
                  </span>
                )}
                {changingClass && (
                  <button
                    type="button"
                    onClick={() => {
                      setChangingClass(false)
                      setJoinError('')
                      setJoinCode('')
                    }}
                    className="rounded-xl bg-white/15 px-3 py-1.5 text-[10.5px] font-black text-white ring-1 ring-white/25 transition hover:bg-white/25"
                  >
                    انصراف
                  </button>
                )}
              </div>
            </form>
          </div>
        </section>
      )}

      {!started ? (
        <section className="group relative overflow-hidden rounded-4xl border border-emerald-300/30 bg-gradient-to-bl from-emerald-500 via-emerald-700 to-teal-900 px-6 py-12 text-center text-white shadow-lift sm:px-12 sm:py-16">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 animate-breathe rounded-full bg-emerald-300/30 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -left-24 bottom-0 h-72 w-72 animate-breathe rounded-full bg-teal-200/20 blur-3xl" style={{ animationDelay: '1.2s' }} />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '22px 22px' }}
          />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-[11px] font-black text-emerald-50 ring-1 ring-white/25 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" /> بدون نمره · بدون استرس · فقط برای تو
            </span>
            <div className="mx-auto mt-6 grid h-20 w-20 place-items-center rounded-[1.75rem] bg-white/10 ring-1 ring-white/25 backdrop-blur transition-transform duration-300 group-hover:scale-105">
              <BookOpenCheck className="h-11 w-11 text-emerald-50" strokeWidth={1.6} />
            </div>
            <h1 className="mt-5 text-3xl font-black leading-snug sm:text-[40px]">
              به{' '}
              <span className="bg-gradient-to-l from-amber-200 via-white to-emerald-100 bg-clip-text text-transparent">
                فهم‌یار
              </span>{' '}
              خوش آمدی
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-[15px] leading-8 text-emerald-50/95">
              اینجا هدف، کشف نقاط قوت و ضعف مفهومی توست؛ نه مقایسه با کسی، نه استرس. بیا ذهنت را به تصویر بکشیم.
            </p>
            <div className="mx-auto mt-8 grid max-w-3xl gap-3 text-right sm:grid-cols-3">
              {[
                { Icon: ShieldCheck, title: 'بدون نمره، بدون رتبه', text: 'فقط شواهد کیفی از فهمیدنت ثبت می‌شود.' },
                { Icon: Compass, title: 'دقیقاً می‌دانی کجایی', text: 'گزارش نشان می‌دهد کدام پیش‌نیاز را مرور کنی.' },
                { Icon: HeartHandshake, title: 'فقط برای تو و معلمت', text: 'گزارش‌ها خصوصی‌اند و مقایسه‌ای در کار نیست.' },
              ].map(({ Icon, title, text }) => (
                <div
                  key={title}
                  className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur transition duration-300 hover:-translate-y-1 hover:bg-white/15"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/15 text-emerald-50">
                    <Icon className="h-5 w-5" strokeWidth={1.8} />
                  </span>
                  <p className="mt-2.5 text-[12px] font-black text-white">{title}</p>
                  <p className="mt-1 text-[10px] leading-5 text-emerald-100/90">{text}</p>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setStarted(true)}
              className="group/cta relative mt-9 inline-flex items-center gap-3 overflow-hidden rounded-2xl bg-white px-8 py-4 text-[16px] font-black text-emerald-800 shadow-lift transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-50 sm:px-10"
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -translate-x-full rotate-12 bg-gradient-to-r from-transparent via-emerald-200/70 to-transparent transition-transform duration-700 group-hover/cta:translate-x-[420%]"
              />
              <span className="relative">شروع ارزیابی / فهم‌سنجی</span>
              <ArrowLeft className="relative h-6 w-6 transition-transform duration-200 group-hover/cta:-translate-x-1" strokeWidth={2.2} />
            </button>
            <p className="mt-4 text-[11px] font-medium text-emerald-100/80">
              حدود ۹ سؤال تشریحی · حداکثر ۳۰ دقیقه · هر وقت خواستی می‌توانی مکث کنی
            </p>
          </div>
        </section>
      ) : (
        <>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setStarted(false)}
          className="text-[11px] font-bold text-slate-400 transition hover:text-slate-600"
        >
          ← بازگشت به خوش‌آمد
        </button>
      </div>
      {/* ── سربرگ خوش‌آمد ── */}
      <section className="relative overflow-hidden rounded-4xl border border-brand-300/30 bg-gradient-to-l from-brand-800 via-brand-700 to-emerald-800 px-6 py-7 text-brand-50 shadow-lift sm:px-9">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(700px 260px at 88% -20%, rgba(253,233,200,0.35), transparent 60%)' }}
        />
        <div aria-hidden className="pointer-events-none absolute -left-16 bottom-0 h-52 w-52 animate-breathe rounded-full bg-emerald-400/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[12px] font-bold text-brand-200">
              <Sparkles className="h-4 w-4 text-amber-200" /> {today}
            </p>
            <h1 className="mt-2 text-2xl font-black leading-snug sm:text-[28px]">
              سلام {user?.full_name || user?.username} 👋<br className="hidden sm:block" />
              آماده‌ای برای آزمون جامع تشخیصی؟
            </h1>
            <p className="mt-2 max-w-lg text-[13px] leading-7 text-brand-100/90">
              یک زنجیرهٔ فهم‌سنجی ۵ مرحله‌ای از همین مفهوم آماده است.
              در پایان، کارنامهٔ اشعهٔ ایکس با شکارِ تناقض‌های ذهنت می‌سازیم.
            </p>
          </div>
          <div className="hidden shrink-0 flex-col items-center gap-2 rounded-3xl bg-white/10 px-6 py-5 text-center ring-1 ring-white/15 backdrop-blur md:flex">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-lg">
              <HeartHandshake className="h-6 w-6" />
            </span>
            <p className="text-[11px] font-bold leading-5 text-brand-100">
              زنجیرهٔ ۵ مرحله‌ای
              <br /> تحلیلِ مقایسه‌ای
            </p>
          </div>
        </div>
      </section>

      {/* ── کارتِ آبیِ بالا حذف شد (فاز ۲۹) ──
          اسپک صریحاً خواست: «کارتِ آبیِ جست‌وجو/ورودیِ متن کاملاً برداشته شود؛
          مسیر الف نقطهٔ ورودِ اصلی است».

          قابلیتِ «نوشتنِ مبحثِ دلخواه» از دست نرفت: همان ورودی به **داخلِ
          مسیر الف** منتقل شد، پایین‌تر، زیرِ انتخاب‌گرِ سلسله‌مراتبی — به‌عنوان
          گزینهٔ دوم برای وقتی که مفهوم در درخت پیدا نمی‌شود. */}

      {/* ── تب‌های مسیر شروع ── */}
      <div className="grid gap-3 sm:grid-cols-2" role="tablist" aria-label="دو مسیر شروع آزمون جامع">
        {[
          { key: 'topic', Icon: Route, title: 'مسیر الف — آزمون جامع یک موضوع', sub: 'یک مفهوم درسی را انتخاب کن؛ زنجیرهٔ ۵ مرحله‌ای از همان مفهوم ساخته می‌شود' },
          { key: 'wrong_answer', Icon: GitBranch, title: 'مسیر ب — شروع از پاسخ اشتباه', sub: 'جواب اشتباهت را بفرست؛ زنجیره طوری ساخته می‌شود که ریشهٔ خطا را ردیابی کند' },
        ].map(({ key, Icon, title, sub }) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key)
              setError('')
            }}
            className={`group flex items-start gap-4 rounded-3xl border p-5 text-right transition duration-300 ${
              tab === key
                ? 'border-transparent bg-gradient-to-l from-brand-700 to-emerald-700 text-white shadow-lift ring-2 ring-brand-200'
                : 'border-brand-100 bg-white/70 hover:-translate-y-0.5 hover:border-brand-300 hover:bg-white hover:shadow-soft'
            }`}
          >
            <span className={`rounded-2xl p-3 transition ${tab === key ? 'bg-white/15 text-amber-200' : 'bg-brand-50 text-brand-700 group-hover:bg-brand-100'}`}>
              <Icon className="h-6 w-6" />
            </span>
            <span>
              <span className={`block text-[15px] font-black ${tab === key ? 'text-white' : 'text-brand-900'}`}>{title}</span>
              <span className={`mt-1 block text-[12px] leading-6 ${tab === key ? 'text-emerald-50/90' : 'text-slate-500'}`}>{sub}</span>
            </span>
          </button>
        ))}
      </div>

      {/* ── پنل هر مسیر ── */}
      <section className="card p-6 sm:p-7">
        {tab === 'topic' ? (
          <div className="space-y-5">
            {/* ══════════ انتخابِ سلسله‌مراتبی (فاز ۲۹) ══════════
                جای سه دراپ‌داونِ مستقلِ «درس/پایه/مفهوم» که هم‌زمان نمایش داده
                می‌شدند و تا انتخابِ قبلی خالی بودند. حالا پله‌به‌پله:
                رشته → پایه → درس → فصل → مفهوم. */}
            <div ref={conceptSelectorRef} className="scroll-mt-24">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
                <h3 className="flex items-center gap-1.5 text-[13px] font-black text-brand-950">
                  <GraduationCap className="h-4 w-4 text-brand-600" />
                  مفهوم را انتخاب کن
                </h3>
                <span className="text-[10.5px] font-medium text-slate-400">
                  {toFarsiNumber(TOTAL_CONCEPTS)} مفهوم از کتاب‌های رسمی
                </span>
              </div>
              <CurriculumCascader value={curriculumSelection} onChange={setCurriculumSelection} disabled={submitting} />
            </div>

            {/* ── شروع با مفهومِ انتخابی از درخت ── */}
            <button
              onClick={startTopicSession}
              disabled={submitting || !curriculumSelection}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-700 py-4 text-[15px] font-black text-white shadow-lift transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Microscope className="h-5 w-5" />}
              {curriculumSelection
                ? `شروع آزمون جامع تشخیصی (۱۰ سؤال) — ${curriculumSelection.conceptTitle}`
                : 'شروع آزمون جامع تشخیصی (۱۰ سؤال)'}
              <ArrowLeft className="h-5 w-5" />
            </button>
            {error && (
              <p className="rounded-xl bg-rose-50 p-3 text-[11px] font-bold text-rose-800 ring-1 ring-rose-200" role="alert">
                {error}
              </p>
            )}

            {/* ── مسیرِ جایگزین: نوشتنِ مبحثِ دلخواه ──
                این همان قابلیتی است که در کارتِ آبیِ حذف‌شده بود. حالا
                اختیاری و کم‌حجم، زیرِ مسیرِ اصلی — نه بالای صفحه. */}
            <details className="rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <summary className="cursor-pointer text-[12px] font-black text-slate-700">
                مبحثم در فهرست نیست — با نوشتن شروع کنم
              </summary>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  value={xrayTopic}
                  onChange={(event) => setXrayTopic(event.target.value)}
                  onKeyDown={(event) => event.key === 'Enter' && startCognitiveAssessment()}
                  placeholder="مبحث را بنویس، مثلاً «فشار در مایعات»"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[12.5px] font-bold text-slate-800 outline-none transition placeholder:font-medium placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                />
                <button
                  type="button"
                  onClick={startCognitiveAssessment}
                  disabled={xrayStarting}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-white px-4 py-2.5 text-[12px] font-black text-brand-800 transition hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {xrayStarting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
                  {xrayStarting ? 'در حال ساخت…' : 'شروعِ تحلیل'}
                </button>
              </div>
              {xrayError && (
                <p className="mt-2 rounded-lg bg-amber-50 p-2.5 text-[10.5px] font-bold text-amber-900 ring-1 ring-amber-200">
                  {xrayError}
                </p>
              )}
            </details>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <label className="label" htmlFor="problem">صورت مسئله / سؤال</label>
              <textarea id="problem" rows={3} className="input resize-y" value={problemText} onChange={(e) => setProblemText(e.target.value)} placeholder="مثلاً: دو بار الکتریکیِ مشابه در فاصلهٔ ۲ سانتی‌متری…" />
            </div>
            <div>
              <label className="label" htmlFor="wrong">پاسخِ اشتباهِ خودت (همان‌طور که نوشته‌ای)</label>
              <textarea id="wrong" rows={4} className="input resize-y" value={wrongAnswer} onChange={(e) => setWrongAnswer(e.target.value)} placeholder="مثلاً: چون فاصله نصف شد، نیرو هم نصف می‌شود…" />
              <p className="mt-1.5 text-[11px] text-slate-500">نگران نباش — هدف از دیدن این پاسخ، پیدا کردن ریشهٔ خطاست، نه نمره‌دادن.</p>
            </div>
            <div>
              <label className="label" htmlFor="wconcept">مفهوم مرتبط (الزامی — دفترچهٔ سؤالات از این مفهوم ساخته می‌شود)</label>
              <CustomDropdown
                id="wconcept"
                value={wrongConceptId}
                onChange={(v) => setWrongConceptId(v)}
                ariaLabel="مفهوم مرتبط"
                placeholder="— یک مفهوم انتخاب کن —"
                options={[
                  { value: '', label: '— یک مفهوم انتخاب کن —' },
                  ...allConcepts.map((c) => ({ value: c.id, label: `${c.name} · ${subjectLabel(c)}` })),
                ]}
              />
            </div>
            <button onClick={startWrongAnswerSession} disabled={submitting} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-700 py-4 text-[15px] font-black text-white shadow-lift transition hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60">
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <GitBranch className="h-5 w-5" />}
              شروع آزمون جامع تشخیصی
              <ArrowLeft className="h-5 w-5" />
            </button>
          </div>
        )}

        {submitting && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-[13px] font-bold leading-7 text-emerald-900" role="status">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-emerald-700" />
            <span>در حال تولید، اعتبارسنجی و رسم اشکال هندسی... (این فرآیند ممکن است ۱ تا ۲ دقیقه زمان ببرد)</span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-medium leading-7 text-amber-900" role="alert">
            {error}
          </div>
        )}
      </section>

      {/* ── چطور کار می‌کند ── */}
      <section className="grid gap-3 sm:grid-cols-3">
        {HOW_STEPS.map(({ Icon, title, text }) => (
          <div
            key={title}
            className="group rounded-3xl border border-brand-100/70 bg-white/70 p-5 text-center transition duration-300 hover:-translate-y-1 hover:border-brand-200 hover:shadow-soft"
          >
            <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-brand-100 to-emerald-100 text-brand-700 transition-transform duration-300 group-hover:scale-110">
              <Icon className="h-6 w-6" strokeWidth={1.8} />
            </span>
            <p className="mt-3 text-[13px] font-black text-brand-900">{title}</p>
            <p className="mt-1 text-[11px] leading-6 text-slate-500">{text}</p>
          </div>
        ))}
      </section>

      <p className="flex items-center justify-center gap-2 text-center text-[11px] text-slate-400">
        <BookOpen className="h-4 w-4" /> هر جلسه حداکثر ۳۰ دقیقه طول می‌کشد و می‌توانی هر وقت خواستی مکث کنی.
      </p>
        </>
      )}

      {/* ── آزمون‌های تستی آنلاین ── */}
      <section
        className="relative overflow-hidden rounded-4xl border border-slate-200/70 bg-white/80 p-5 shadow-panel backdrop-blur sm:p-6"
        aria-label="آزمون‌های تستی آنلاین"
      >
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-emerald-200/30 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
            <span className="grid h-9 w-9 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-glow">
              <ClipboardList className="h-5 w-5" />
            </span>
            آزمون‌های تستی آنلاین
          </h2>
          <div className="flex items-center gap-2">
            <span className="chip bg-slate-100 text-slate-600 ring-1 ring-slate-200">
              {toFarsiNumber(onlineExams.length)} آزمون
            </span>
            <button
              type="button"
              onClick={loadOnlineExams}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-black text-slate-500 transition hover:border-emerald-200 hover:text-emerald-700"
            >
              <Loader2 className={`h-3 w-3 ${examsLoading ? 'animate-spin' : ''}`} /> به‌روزرسانی
            </button>
          </div>
        </div>

        {examsLoading ? (
          <p className="mt-3 flex items-center gap-2 py-4 text-[11px] font-bold text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-600" /> در حال دریافت آزمون‌ها…
          </p>
        ) : onlineExams.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-[11px] font-bold leading-6 text-slate-400">
            هنوز آزمون تستی‌ای منتشر نشده؛ وقتی دبیرت آزمونی بسازد همین‌جا ظاهر می‌شود.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {onlineExams.map((ex) => {
              const done = ex.status === 'submitted'
              const theme = examTheme(ex.subject)
              const SubjectIcon = theme.Icon
              return (
                <li
                  key={ex.id}
                  className="group relative overflow-hidden rounded-3xl border border-slate-200/70 bg-white p-4 shadow-panel transition duration-300 hover:-translate-y-1 hover:border-transparent hover:shadow-lift"
                >
                  <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-l ${theme.grad}`} />
                  <div
                    aria-hidden
                    className={`pointer-events-none absolute -left-10 -top-12 h-28 w-28 rounded-full bg-gradient-to-br ${theme.grad} opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-20`}
                  />
                  <div className="relative flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${theme.grad} text-white shadow-sm transition-transform duration-300 group-hover:scale-105`}>
                        <SubjectIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-black text-slate-800">{ex.title}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-slate-400">
                          <span className={`chip px-2 py-0.5 ${theme.chip}`}>{subjectFa(ex.subject)}</span>
                          <span>پایهٔ {toFarsiNumber(ex.grade ?? '—')}</span>
                          <span className="text-slate-300">·</span>
                          <span>{toFarsiNumber(ex.question_count)} سؤال</span>
                          <span className="text-slate-300">·</span>
                          <span>{toFarsiNumber(ex.duration_minutes)} دقیقه</span>
                        </div>
                      </div>
                    </div>
                    {done ? (
                      <span className="chip shrink-0 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
                        <BadgeCheck className="h-3 w-3" /> آزمون داده‌ای
                      </span>
                    ) : ex.window_state === 'upcoming' ? (
                      <span className="chip shrink-0 bg-sky-50 text-sky-800 ring-1 ring-sky-200">
                        <Clock3 className="h-3 w-3" /> به‌زودی فعال می‌شود
                      </span>
                    ) : ex.window_state === 'closed' ? (
                      <span className="chip shrink-0 bg-rose-50 text-rose-800 ring-1 ring-rose-200">مهلت تمام‌شده</span>
                    ) : (
                      <span className="chip shrink-0 bg-amber-50 text-amber-800 ring-1 ring-amber-200">شرکت‌نکرده</span>
                    )}
                  </div>

                  {done ? (
                    <div className="relative mt-3 flex items-center justify-between gap-3 rounded-2xl bg-emerald-50/60 px-3 py-2.5 ring-1 ring-emerald-100">
                      <div className="flex items-center gap-2.5">
                        <ScoreRing value={ex.my_submission?.score ?? 0} />
                        <div>
                          <p className="text-[10.5px] font-bold text-slate-500">نمرهٔ تو از ۱۰۰</p>
                          {ex.my_submission?.submitted_at && (
                            <p className="text-[10px] font-medium text-slate-400">{faDateShort(ex.my_submission.submitted_at)}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/quiz/${ex.id}`)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-[10.5px] font-black text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-50"
                      >
                        شرکت دوباره <ArrowLeft className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : ex.window_state && ex.window_state !== 'open' ? (
                    <div className="relative mt-3 rounded-2xl bg-slate-50 px-3 py-2.5 text-center text-[10.5px] font-bold leading-6 text-slate-500 ring-1 ring-slate-200">
                      {ex.window_state === 'upcoming'
                        ? ex.starts_at
                          ? `این آزمون در تاریخ ${faDateShort(ex.starts_at)} فعال خواهد شد.`
                          : 'این آزمون هنوز فعال نشده است.'
                        : 'مهلت شرکت در این آزمون به پایان رسیده است.'}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate(`/quiz/${ex.id}`)}
                      className={`group/btn relative mt-3 inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-l ${theme.grad} px-3 py-2.5 text-[12px] font-black text-white shadow-sm transition hover:shadow-lift`}
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -translate-x-full rotate-12 bg-white/25 transition-transform duration-500 group-hover/btn:translate-x-[420%]"
                      />
                      <span className="relative">ورود به آزمون</span>
                      <ArrowLeft className="relative h-4 w-4 transition-transform group-hover/btn:-translate-x-1" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* ── فهم‌سنجی‌های ارجاع‌شده توسط دبیر — بالاترین اولویت ── */}
      {(assigned.pending.length > 0 || assignedError) && (
        <section
          className="relative overflow-hidden rounded-3xl border border-emerald-200 bg-gradient-to-bl from-emerald-50 via-white to-teal-50 p-5 shadow-soft sm:p-6"
          aria-label="فهم‌سنجی‌های ارجاع‌شده توسط دبیر"
        >
          <div className="pointer-events-none absolute -left-10 -top-14 h-40 w-40 rounded-full bg-emerald-200/30 blur-2xl" aria-hidden />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="rounded-2xl bg-emerald-700 p-2.5 text-white shadow-card">
                <ClipboardList className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[14px] font-black text-emerald-950">فهم‌سنجی‌های ارجاع‌شده توسط دبیر</h2>
                <p className="mt-0.5 text-[11px] font-medium leading-6 text-slate-500">
                  این مبحث را دبیرت برای تو انتخاب کرده؛ سؤال‌ها از قبل آماده‌اند و آزمون بی‌درنگ شروع می‌شود.
                </p>
              </div>
            </div>
            <span className="chip bg-white text-emerald-800 ring-1 ring-emerald-200">
              {toFarsiNumber(assigned.pending.length)} فهم‌سنجی در انتظار
            </span>
          </div>

          {assignedError && (
            <p className="relative mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200" role="alert">
              {assignedError}
            </p>
          )}

          <ul className="relative mt-4 grid gap-3 md:grid-cols-2">
            {assigned.pending.map((a) => (
              <li
                key={a.id}
                className="flex flex-col rounded-3xl border border-emerald-100 bg-white p-4 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-lift"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-[12px] font-black leading-6 text-brand-950">
                    <span className="text-emerald-700">{subjectFa(a.subject)}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    {a.topic_title}
                  </span>
                  <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
                    {toFarsiNumber((a.stages_payload?.question_count ?? 10))} سؤال
                  </span>
                </div>
                <p className="mt-1.5 text-[10.5px] font-medium text-slate-500">
                  دبیر: {a.teacher_name || 'دبیر'} · تاریخ ارجاع: {faDateShort(a.created_at)}
                </p>
                {a.note && (
                  <p className="mt-1.5 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[10.5px] font-medium leading-5 text-slate-600">
                    یادداشت دبیر: {a.note}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => startAssigned(a)}
                  disabled={startingAssignment === a.id}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2.5 text-[11px] font-black text-white shadow-card transition hover:bg-emerald-800 disabled:opacity-60"
                >
                  {startingAssignment === a.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  شروع فوری فهم‌سنجی
                  <ArrowLeft className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── تاریخچهٔ آزمون‌های من — دادهٔ واقعی دیتابیس (GET /api/student/history) ── */}
      <section className="relative overflow-hidden rounded-4xl border border-slate-200/70 bg-white/80 p-6 shadow-panel backdrop-blur sm:p-7" aria-label="تاریخچهٔ آزمون‌های من">
        <div aria-hidden className="pointer-events-none absolute -left-16 -top-16 h-40 w-40 rounded-full bg-brand-200/30 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[15px] font-black text-brand-950">
            <span className="grid h-9 w-9 place-items-center rounded-2xl bg-gradient-to-br from-brand-600 to-emerald-700 text-white shadow-glow">
              <History className="h-5 w-5" />
            </span>
            تاریخچهٔ آزمون‌های من
          </h2>
          <span className="chip bg-brand-50 text-brand-800 ring-1 ring-brand-200">اتصال زنده به دیتابیس</span>
        </div>
        {historyError ? (
          <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] font-bold text-amber-900" role="alert">{historyError}</p>
        ) : history === null ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[12px] font-bold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-brand-600" /> در حال دریافت تاریخچه…
          </div>
        ) : history.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center text-[12px] font-bold leading-6 text-slate-400">
            هنوز آزمونی ثبت نکرده‌ای؛<br />اولین فهم‌سنجی را همین‌جا شروع کن.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {history.map((h) => (
              <li
                key={h.session_id}
                className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-lift"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-[12px] font-black leading-6 text-brand-950">
                    <span className="text-brand-600">{h.subject ? subjectLabel(h) : '—'}</span> · {h.concept_name}
                    {assignedBySession[String(h.session_id)] && (
                      <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[9px] font-black text-indigo-800 ring-1 ring-indigo-200">
                        <BadgeCheck className="h-3 w-3" /> ارجاع دبیر
                      </span>
                    )}
                  </span>
                  <span className={`chip ring-1 ${HISTORY_CHIP[h.comprehension] ?? HISTORY_CHIP.insufficient}`}>
                    {h.comprehension_label}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {h.exam_date
                      ? new Date(h.exam_date).toLocaleDateString('fa-IR', { dateStyle: 'long' })
                      : '—'}
                  </span>
                  <span>{toFarsiNumber(h.questions_answered)} پاسخ ثبت‌شده</span>
                  <span>{h.is_exam ? 'آزمون جامع' : h.trigger_type === 'wrong_answer' ? 'مسیر پاسخ غلط' : 'انتخاب موضوع'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/report/${h.session_id}`)}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[11px] font-black text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100"
                >
                  <ScrollText className="h-4 w-4" /> مشاهدهٔ کارنامه
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

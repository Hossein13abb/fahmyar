import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Building2,
  Check,
  ClipboardCheck,
  Copy,
  GraduationCap,
  KeyRound,
  MapPin,
  Plus,
  RefreshCw,
  School as SchoolIcon,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import client, { friendlyError } from '../api/client'
import CustomDropdown from '../components/CustomDropdown'
import { toFarsiNumber, SUBJECT_OPTIONS } from '../utils/faNumbers'
import { subjectOptionsFor } from '../lib/curriculum/examCurriculum'

const SCHOOL_TYPE_OPTIONS = [
  { value: 'public', label: 'دولتی' },
  { value: 'sampad', label: 'تیزهوشان' },
  { value: 'private', label: 'غیردولتی' },
  { value: 'nemooneh', label: 'نمونه دولتی' },
]

const GENDER_OPTIONS = [
  { value: 'boys', label: 'پسرانه' },
  { value: 'girls', label: 'دخترانه' },
]

const GRADE_OPTIONS = [
  { value: '10', label: 'پایهٔ دهم (۱۰)' },
  { value: '11', label: 'پایهٔ یازدهم (۱۱)' },
  { value: '12', label: 'پایهٔ دوازدهم (۱۲)' },
]

const MAJOR_OPTIONS = [
  { value: 'math', label: 'ریاضی' },
  { value: 'empirical', label: 'تجربی' },
]

const TYPE_LABEL = Object.fromEntries(SCHOOL_TYPE_OPTIONS.map((o) => [o.value, o.label]))
const GENDER_LABEL = Object.fromEntries(GENDER_OPTIONS.map((o) => [o.value, o.label]))
const MAJOR_LABEL = Object.fromEntries(MAJOR_OPTIONS.map((o) => [o.value, o.label]))
// برچسبِ درس از فهرستِ رسمیِ فهم‌سنج (utils/faNumbers → SUBJECT_OPTIONS) می‌آید
// تا با پنلِ دبیر و درختِ درسی هم‌گام بماند.
const SUBJECT_LABEL = Object.fromEntries(SUBJECT_OPTIONS.map((o) => [o.value, o.label]))
const GRADE_WORD = { 10: 'دهم', 11: 'یازدهم', 12: 'دوازدهم' }

const gradeFa = (g) => GRADE_WORD[Number(g)] ?? toFarsiNumber(g)

const faDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('fa-IR', { dateStyle: 'long' }) : '—'

const faScore = (v) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—'
  const n = Number(v)
  const text = Number.isInteger(n) ? String(n) : n.toFixed(1)
  return toFarsiNumber(text).replace('.', '٫')
}

function StatCard({ Icon, label, value, tone }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-white ring-1 ring-white/10 backdrop-blur">
      <span className={`grid h-9 w-9 place-items-center rounded-xl ${tone}`}>
        <Icon className="h-5 w-5" strokeWidth={1.9} />
      </span>
      <p className="mt-2 text-2xl font-black leading-none">{toFarsiNumber(value)}</p>
      <p className="mt-1 text-[10.5px] font-bold text-emerald-50/80">{label}</p>
    </div>
  )
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className={`my-6 w-full rounded-3xl bg-white p-6 shadow-lift ${wide ? 'max-w-4xl' : 'max-w-lg'}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-black text-brand-900">{title}</h3>
            {subtitle && <p className="mt-1 text-[11.5px] font-medium text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  )
}

export default function SchoolAdminDashboard() {
  const { user, token, persist } = useAuth()

  const [schools, setSchools] = useState([])
  const [activeSchoolId, setActiveSchoolId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const [classrooms, setClassrooms] = useState([])
  const [teachers, setTeachers] = useState([])
  const [dataLoading, setDataLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const [wizard, setWizard] = useState({
    name: '',
    province: '',
    city: '',
    school_type: 'public',
    gender: 'boys',
  })

  const [showClassroom, setShowClassroom] = useState(false)
  const [classroomForm, setClassroomForm] = useState({ name: '', grade: '10', major: 'math' })

  const [showAssign, setShowAssign] = useState(false)
  const [assignForm, setAssignForm] = useState({ teacher: '', classroom_id: '', subject: '' })

  const [activeTab, setActiveTab] = useState('classes')

  // فهرستِ دانش‌آموزانِ مدرسه
  const [schoolStudents, setSchoolStudents] = useState([])
  const [studentsLoading, setStudentsLoading] = useState(false)
  const [studentClassroomId, setStudentClassroomId] = useState('')
  const [studentQuery, setStudentQuery] = useState('')

  // مودالِ فهرستِ دانش‌آموزانِ یک کلاس
  const [rosterClassroom, setRosterClassroom] = useState(null)
  const [rosterStudents, setRosterStudents] = useState([])
  const [rosterLoading, setRosterLoading] = useState(false)
  const [removingId, setRemovingId] = useState(null)

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === activeSchoolId) ?? null,
    [schools, activeSchoolId],
  )

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(''), 3200)
    return () => clearTimeout(timer)
  }, [toast])

  const loadSchools = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data } = await client.get('/api/schools/my')
      const list = Array.isArray(data?.schools) ? data.schools : []
      setSchools(list)
      setActiveSchoolId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null))
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadSchoolData = useCallback(async (schoolId) => {
    if (!schoolId) {
      setClassrooms([])
      setTeachers([])
      return
    }
    setDataLoading(true)
    try {
      const [classroomRes, teacherRes] = await Promise.all([
        client.get(`/api/schools/${schoolId}/classrooms`),
        client.get(`/api/schools/${schoolId}/teachers`),
      ])
      setClassrooms(Array.isArray(classroomRes.data?.classrooms) ? classroomRes.data.classrooms : [])
      setTeachers(Array.isArray(teacherRes.data?.teachers) ? teacherRes.data.teachers : [])
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setDataLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSchools()
  }, [loadSchools])

  useEffect(() => {
    loadSchoolData(activeSchoolId)
  }, [activeSchoolId, loadSchoolData])

  const loadSchoolStudents = useCallback(async (schoolId, { classroomId = '', q = '' } = {}) => {
    if (!schoolId) {
      setSchoolStudents([])
      return
    }
    setStudentsLoading(true)
    try {
      const params = {}
      if (classroomId) params.classroom_id = classroomId
      if (q && q.trim()) params.q = q.trim()
      const { data } = await client.get(`/api/schools/${schoolId}/students`, { params })
      setSchoolStudents(Array.isArray(data?.students) ? data.students : [])
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setStudentsLoading(false)
    }
  }, [])

  // فهرستِ دانش‌آموزان با فیلترِ کلاس و جست‌وجو (با تأخیرِ کوتاه تا تایپ روان بماند)
  useEffect(() => {
    if (activeTab !== 'students' || !activeSchoolId) return undefined
    const timer = setTimeout(() => {
      loadSchoolStudents(activeSchoolId, { classroomId: studentClassroomId, q: studentQuery })
    }, 250)
    return () => clearTimeout(timer)
  }, [activeTab, activeSchoolId, studentClassroomId, studentQuery, loadSchoolStudents])

  // با تغییرِ مدرسه، فیلترها و فهرست بازنشانی می‌شوند
  useEffect(() => {
    setStudentClassroomId('')
    setStudentQuery('')
    setSchoolStudents([])
  }, [activeSchoolId])

  const totals = useMemo(() => {
    const students = classrooms.reduce((sum, c) => sum + Number(c.student_count || 0), 0)
    const uniqueTeachers = new Set(teachers.map((t) => t.teacher_id)).size
    return { students, teachers: uniqueTeachers, classrooms: classrooms.length }
  }, [classrooms, teachers])

  const submitSchool = async (event) => {
    event.preventDefault()
    if (!wizard.name.trim()) {
      setError('نام مدرسه را وارد کنید.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const { data } = await client.post('/api/schools', {
        name: wizard.name.trim(),
        province: wizard.province.trim(),
        city: wizard.city.trim(),
        school_type: wizard.school_type,
        gender: wizard.gender,
      })
      if (token && user && user.role !== 'school_admin' && user.role !== 'super_admin') {
        persist(token, { ...user, role: 'school_admin' })
      }
      setSchools((prev) => [...prev, data])
      setActiveSchoolId(data.id)
      setWizard({ name: '', province: '', city: '', school_type: 'public', gender: 'boys' })
      setToast('مدرسه با موفقیت ثبت شد. 🎉')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSaving(false)
    }
  }

  const copyJoinCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      const el = document.createElement('textarea')
      el.value = code
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      el.remove()
    }
    setToast(`کد عضویت ${code} کپی شد.`)
  }

  const submitClassroom = async (event) => {
    event.preventDefault()
    if (!activeSchool) return
    if (!classroomForm.name.trim()) {
      setError('نام کلاس را وارد کنید.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await client.post(`/api/schools/${activeSchool.id}/classrooms`, {
        name: classroomForm.name.trim(),
        grade: Number(classroomForm.grade),
        major: classroomForm.major,
      })
      setShowClassroom(false)
      setClassroomForm({ name: '', grade: '10', major: 'math' })
      await loadSchoolData(activeSchool.id)
      setToast('کلاس جدید با کد عضویت ساخته شد.')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSaving(false)
    }
  }

  // ── دروسِ فهم‌سنجِ قابلِ انتخاب برای مودالِ تخصیص ──
  // با انتخابِ کلاس، فقط درس‌هایی نمایش داده می‌شود که در درختِ رسمیِ فهم‌سنج
  // (iranHighSchoolCurriculum) برای همان پایه و رشته ثبت شده‌اند؛ پیش از
  // انتخابِ کلاس، همهٔ دروسِ رسمیِ فهم‌سنج قابلِ انتخاب‌اند. مقدارها همان
  // اسلاگ‌های رسمی (math/calculus/…) هستند تا با پنلِ دبیر سازگار بمانند.
  const assignSubjectOptions = useMemo(() => {
    const classroom = classrooms.find((c) => c.id === assignForm.classroom_id)
    if (!classroom) return SUBJECT_OPTIONS
    const field = String(classroom.major) === 'empirical' ? 'tajrobi' : 'math'
    const seen = new Set()
    const options = []
    for (const opt of subjectOptionsFor(field, Number(classroom.grade))) {
      if (seen.has(opt.value)) continue
      seen.add(opt.value)
      options.push({ value: opt.value, label: opt.label })
    }
    return options.length > 0 ? options : SUBJECT_OPTIONS
  }, [classrooms, assignForm.classroom_id])

  const submitAssign = async (event) => {
    event.preventDefault()
    if (!activeSchool) return
    if (!assignForm.teacher.trim()) {
      setError('نام کاربری دبیر را وارد کنید.')
      return
    }
    if (!assignForm.classroom_id) {
      setError('کلاس را انتخاب کنید.')
      return
    }
    if (!assignSubjectOptions.some((o) => o.value === assignForm.subject)) {
      setError('درس را انتخاب کنید.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await client.post(`/api/schools/${activeSchool.id}/assign-teacher`, {
        teacher_username_or_email: assignForm.teacher.trim(),
        classroom_id: assignForm.classroom_id,
        subject: assignForm.subject,
      })
      setShowAssign(false)
      setAssignForm({ teacher: '', classroom_id: '', subject: '' })
      await loadSchoolData(activeSchool.id)
      setToast('دبیر با موفقیت به کلاس تخصیص یافت.')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setSaving(false)
    }
  }

  const openRoster = async (classroom) => {
    if (!activeSchool) return
    setRosterClassroom(classroom)
    setRosterStudents([])
    setRosterLoading(true)
    try {
      const { data } = await client.get(
        `/api/schools/${activeSchool.id}/classrooms/${classroom.id}/students`,
      )
      if (data?.classroom) setRosterClassroom((prev) => ({ ...prev, ...data.classroom }))
      setRosterStudents(Array.isArray(data?.students) ? data.students : [])
    } catch (err) {
      setError(friendlyError(err))
      setRosterClassroom(null)
    } finally {
      setRosterLoading(false)
    }
  }

  const removeRosterStudent = async (student) => {
    if (!activeSchool || !rosterClassroom) return
    const confirmed = window.confirm(
      `عضویت «${student.name}» از کلاس «${rosterClassroom.name}» لغو شود؟`,
    )
    if (!confirmed) return
    setRemovingId(student.id)
    setError('')
    try {
      await client.delete(
        `/api/schools/${activeSchool.id}/classrooms/${rosterClassroom.id}/students/${student.id}`,
      )
      setRosterStudents((prev) => prev.filter((s) => s.id !== student.id))
      setToast('عضویتِ دانش‌آموز از کلاس لغو شد.')
      await loadSchoolData(activeSchool.id)
      if (activeTab === 'students') {
        await loadSchoolStudents(activeSchool.id, {
          classroomId: studentClassroomId,
          q: studentQuery,
        })
      }
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setRemovingId(null)
    }
  }

  const classroomOptions = classrooms.map((c) => ({
    value: c.id,
    label: `${c.name} (${gradeFa(c.grade)} · ${MAJOR_LABEL[c.major] ?? c.major})`,
  }))

  // ─────────────── حالتِ بارگذاری ───────────────
  if (loading) {
    return (
      <div className="animate-fade-up space-y-4">
        <div className="h-40 animate-pulse rounded-4xl bg-slate-100" />
        <div className="h-56 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    )
  }

  // ─────────────── ویزاردِ ثبتِ مدرسه ───────────────
  if (schools.length === 0) {
    return (
      <div className="animate-fade-up space-y-5">
        <section className="relative overflow-hidden rounded-4xl border border-emerald-300/30 bg-gradient-to-bl from-emerald-600 via-emerald-700 to-teal-900 px-6 py-10 text-white shadow-lift sm:px-10">
          <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 animate-breathe rounded-full bg-emerald-300/30 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -left-16 bottom-0 h-56 w-56 animate-breathe rounded-full bg-teal-200/20 blur-3xl" style={{ animationDelay: '1.1s' }} />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-[11px] font-black text-emerald-50 ring-1 ring-white/25 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" /> راه‌اندازی پنل مدیریت مدرسه
            </span>
            <h1 className="mt-4 text-2xl font-black leading-snug sm:text-[30px]">ثبت مشخصات مدرسه</h1>
            <p className="mt-2 max-w-xl text-[13px] leading-7 text-emerald-50/90">
              ابتدا مدرسه‌تان را ثبت کنید تا بتوانید کلاس بسازید، دبیران را تخصیص دهید و کد عضویت به دانش‌آموزان بدهید.
            </p>
          </div>
        </section>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] font-bold text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={submitSchool} className="card space-y-4 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="school-name">نام مدرسه</label>
              <input
                id="school-name"
                className="input"
                value={wizard.name}
                onChange={(e) => setWizard((p) => ({ ...p, name: e.target.value }))}
                placeholder="مثلاً دبیرستان فرزانگان ۲"
              />
            </div>
            <div>
              <label className="label" htmlFor="school-province">استان</label>
              <input
                id="school-province"
                className="input"
                value={wizard.province}
                onChange={(e) => setWizard((p) => ({ ...p, province: e.target.value }))}
                placeholder="تهران"
              />
            </div>
            <div>
              <label className="label" htmlFor="school-city">شهر</label>
              <input
                id="school-city"
                className="input"
                value={wizard.city}
                onChange={(e) => setWizard((p) => ({ ...p, city: e.target.value }))}
                placeholder="تهران"
              />
            </div>
            <div>
              <label className="label" htmlFor="school-type">نوع مدرسه</label>
              <CustomDropdown
                id="school-type"
                value={wizard.school_type}
                onChange={(v) => setWizard((p) => ({ ...p, school_type: v }))}
                options={SCHOOL_TYPE_OPTIONS}
                ariaLabel="نوع مدرسه"
              />
            </div>
            <div>
              <label className="label" htmlFor="school-gender">جنسیت</label>
              <CustomDropdown
                id="school-gender"
                value={wizard.gender}
                onChange={(v) => setWizard((p) => ({ ...p, gender: v }))}
                options={GENDER_OPTIONS}
                ariaLabel="جنسیت مدرسه"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-700 px-6 py-3.5 text-[15px] font-black text-white shadow-glow transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <Building2 className="h-5 w-5" /> {saving ? 'در حال ثبت…' : 'ثبت مدرسه'}
          </button>
        </form>

        {toast && (
          <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-2xl bg-emerald-700 px-5 py-3 text-[13px] font-bold text-white shadow-lift">
            {toast}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="animate-fade-up space-y-5">
      {/* ── هدرِ مدرسه ── */}
      <section className="relative overflow-hidden rounded-4xl border border-emerald-300/30 bg-gradient-to-bl from-emerald-600 via-emerald-700 to-teal-900 px-6 py-7 text-white shadow-lift sm:px-9">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 animate-breathe rounded-full bg-emerald-300/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -left-16 bottom-0 h-52 w-52 animate-breathe rounded-full bg-teal-200/20 blur-3xl" style={{ animationDelay: '1.2s' }} />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[10.5px] font-black text-emerald-50 ring-1 ring-white/25 backdrop-blur">
              <SchoolIcon className="h-3.5 w-3.5" /> پنل مدیریت مدرسه
            </span>
            <h1 className="mt-3 truncate text-2xl font-black leading-snug sm:text-[30px]">{activeSchool?.name}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-bold text-emerald-50/90">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" /> {activeSchool?.city || activeSchool?.province || 'بدون موقعیت'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" /> {TYPE_LABEL[activeSchool?.school_type] ?? 'دولتی'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" /> {GENDER_LABEL[activeSchool?.gender] ?? 'مختلط'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {schools.length > 1 && (
              <CustomDropdown
                value={activeSchoolId}
                onChange={setActiveSchoolId}
                options={schools.map((s) => ({ value: s.id, label: s.name }))}
                ariaLabel="انتخاب مدرسه"
                compact
                className="w-52"
              />
            )}
            <button
              type="button"
              onClick={() => {
                loadSchools()
                loadSchoolData(activeSchoolId)
              }}
              className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-3.5 py-2 text-[12px] font-black text-white ring-1 ring-white/25 transition hover:bg-white/25"
            >
              <RefreshCw className="h-4 w-4" /> به‌روزرسانی
            </button>
          </div>
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard Icon={GraduationCap} label="کلاس‌ها" value={totals.classrooms} tone="bg-emerald-400/25 text-emerald-50" />
          <StatCard Icon={Users} label="دانش‌آموزان" value={totals.students} tone="bg-teal-400/25 text-teal-50" />
          <StatCard Icon={UserPlus} label="دبیران" value={totals.teachers} tone="bg-indigo-400/25 text-indigo-50" />
          <StatCard Icon={ClipboardCheck} label="تخصیص‌ها" value={teachers.length} tone="bg-amber-400/25 text-amber-50" />
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] font-bold text-rose-700">
          {error}
        </div>
      )}

      {/* ── تب‌های داشبورد ── */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/70 bg-white p-1.5 shadow-soft">
        <button
          type="button"
          onClick={() => setActiveTab('classes')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[12.5px] font-black transition ${
            activeTab === 'classes'
              ? 'bg-gradient-to-l from-emerald-600 to-teal-700 text-white shadow-glow'
              : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          <GraduationCap className="h-4 w-4" /> کلاس‌ها و دبیران
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[12.5px] font-black transition ${
            activeTab === 'students'
              ? 'bg-gradient-to-l from-emerald-600 to-teal-700 text-white shadow-glow'
              : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          <Users className="h-4 w-4" /> دانش‌آموزان مدرسه
        </button>
      </div>

      {activeTab === 'classes' && (
        <>
      {/* ── مدیریتِ کلاس‌ها ── */}
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-black text-brand-900">کلاس‌های مدرسه</h2>
            <p className="mt-1 text-[11.5px] font-medium text-slate-500">
              کد عضویت هر کلاس را به دانش‌آموزان بدهید تا به کلاس بپیوندند.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowClassroom(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-700 px-4 py-2.5 text-[12.5px] font-black text-white shadow-glow transition hover:-translate-y-0.5"
          >
            <Plus className="h-4 w-4" /> افزودن کلاس جدید
          </button>
        </div>

        {dataLoading && classrooms.length === 0 ? (
          <div className="mt-4 h-28 animate-pulse rounded-2xl bg-slate-100" />
        ) : classrooms.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
            هنوز کلاسی ساخته نشده است؛ با دکمهٔ «افزودن کلاس جدید» شروع کنید.
          </div>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {classrooms.map((c) => (
              <div
                key={c.id}
                className="group relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-black text-brand-900">{c.name}</p>
                    <p className="mt-1 text-[11px] font-bold text-slate-500">
                      پایهٔ {gradeFa(c.grade)} · {MAJOR_LABEL[c.major] ?? c.major}
                    </p>
                  </div>
                  <span className="chip shrink-0 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
                    {toFarsiNumber(c.student_count)} دانش‌آموز
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <UserPlus className="h-3.5 w-3.5" /> {toFarsiNumber(c.teacher_count)} دبیر
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-gradient-to-l from-emerald-50 to-teal-50 px-3 py-2 ring-1 ring-emerald-100">
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-emerald-700">
                    <KeyRound className="h-3.5 w-3.5" /> کد عضویت
                  </span>
                  <span className="flex items-center gap-2">
                    <code className="rounded-lg bg-white px-2.5 py-1 text-[13px] font-black tracking-[0.18em] text-emerald-800 shadow-sm ring-1 ring-emerald-200">
                      {c.join_code}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyJoinCode(c.join_code)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10.5px] font-black text-white transition hover:bg-emerald-700"
                      title="کپی کد عضویت"
                    >
                      <Copy className="h-3.5 w-3.5" /> کپی کد عضویت
                    </button>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => openRoster(c)}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-700 px-3 py-2.5 text-[12px] font-black text-white shadow-glow transition hover:-translate-y-0.5"
                >
                  <Users className="h-4 w-4" /> مشاهده دانش‌آموزان ({toFarsiNumber(c.student_count ?? 0)} نفر)
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── تخصیصِ دبیران ── */}
      <section className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-black text-brand-900">دبیرانِ تخصیص‌یافته</h2>
            <p className="mt-1 text-[11.5px] font-medium text-slate-500">
              هر دبیر را برای یک درس به کلاس مشخص متصل کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAssignForm((p) => ({
                ...p,
                classroom_id: p.classroom_id || classrooms[0]?.id || '',
              }))
              setShowAssign(true)
            }}
            disabled={classrooms.length === 0}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-indigo-600 to-indigo-700 px-4 py-2.5 text-[12.5px] font-black text-white shadow-glow transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" /> تخصیص دبیر به کلاس
          </button>
        </div>

        {teachers.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
            هنوز دبیری به کلاس‌ها تخصیص نیافته است.
          </div>
        ) : (
          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/70">
            <table className="w-full text-right">
              <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">دبیر</th>
                  <th className="px-4 py-2.5">کلاس</th>
                  <th className="px-4 py-2.5">درس</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                {teachers.map((t) => (
                  <tr key={t.id} className="transition hover:bg-emerald-50/40">
                    <td className="px-4 py-3">
                      <p className="font-black text-brand-900">{t.teacher_name}</p>
                      <p className="mt-0.5 text-[10.5px] font-medium text-slate-400">@{t.username}</p>
                    </td>
                    <td className="px-4 py-3">{t.classroom_name}</td>
                    <td className="px-4 py-3">
                      <span className="chip bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200">
                        {SUBJECT_LABEL[t.subject] ?? t.subject}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}

      {/* ── دانش‌آموزانِ مدرسه ── */}
      {activeTab === 'students' && (
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-black text-brand-900">دانش‌آموزان مدرسه</h2>
              <p className="mt-1 text-[11.5px] font-medium text-slate-500">
                فهرستِ کاملِ دانش‌آموزانی که در کلاس‌های این مدرسه ثبت‌نام کرده‌اند.
              </p>
            </div>
            <span className="chip bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200">
              {toFarsiNumber(schoolStudents.length)} دانش‌آموز
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="student-classroom-filter">فیلتر کلاس</label>
              <CustomDropdown
                id="student-classroom-filter"
                value={studentClassroomId}
                onChange={setStudentClassroomId}
                options={[{ value: '', label: 'همه کلاس‌ها' }, ...classroomOptions]}
                ariaLabel="فیلتر کلاس"
              />
            </div>
            <div>
              <label className="label" htmlFor="student-search">جست‌وجوی دانش‌آموز</label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="student-search"
                  className="input"
                  style={{ paddingRight: '2.4rem' }}
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="نام یا نام کاربری…"
                />
              </div>
            </div>
          </div>

          {studentsLoading ? (
            <div className="mt-4 h-28 animate-pulse rounded-2xl bg-slate-100" />
          ) : schoolStudents.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-[12.5px] font-bold text-slate-500">
              {studentQuery.trim() || studentClassroomId
                ? 'دانش‌آموزی با این فیلترها یافت نشد.'
                : 'هنوز دانش‌آموزی در کلاس‌های این مدرسه ثبت‌نام نکرده است.'}
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/70">
              <table className="w-full text-right">
                <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">نام و نام خانوادگی</th>
                    <th className="px-4 py-2.5">نام کاربری</th>
                    <th className="px-4 py-2.5">کلاس</th>
                    <th className="px-4 py-2.5">پایه و رشته</th>
                    <th className="px-4 py-2.5">تعداد فهم‌سنجی‌ها</th>
                    <th className="px-4 py-2.5">میانگین نمره</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                  {schoolStudents.map((s) => (
                    <tr key={s.id} className="transition hover:bg-emerald-50/40">
                      <td className="px-4 py-3 font-black text-brand-900">{s.name}</td>
                      <td className="px-4 py-3 text-[11.5px] font-medium text-slate-500" dir="ltr">
                        @{s.username}
                      </td>
                      <td className="px-4 py-3">{s.classroom_name || '—'}</td>
                      <td className="px-4 py-3 text-[11.5px] text-slate-500">
                        {s.classroom_grade
                          ? `پایهٔ ${gradeFa(s.classroom_grade)} · ${MAJOR_LABEL[s.classroom_major] ?? s.classroom_major ?? '—'}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3">{toFarsiNumber(s.completed_diagnostics_count ?? 0)}</td>
                      <td className="px-4 py-3">{faScore(s.average_score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ── مودالِ افزودنِ کلاس ── */}
      {showClassroom && (
        <Modal
          title="افزودن کلاس جدید"
          subtitle="پس از ساخت، یک کد عضویت ۶ کاراکتری به‌صورت خودکار تولید می‌شود."
          onClose={() => setShowClassroom(false)}
        >
          <form onSubmit={submitClassroom} className="space-y-4">
            <div>
              <label className="label" htmlFor="class-name">نام کلاس</label>
              <input
                id="class-name"
                className="input"
                value={classroomForm.name}
                onChange={(e) => setClassroomForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="مثلاً ۱۰۱ ریاضی"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="class-grade">پایه</label>
                <CustomDropdown
                  id="class-grade"
                  value={classroomForm.grade}
                  onChange={(v) => setClassroomForm((p) => ({ ...p, grade: v }))}
                  options={GRADE_OPTIONS}
                  ariaLabel="پایهٔ کلاس"
                />
              </div>
              <div>
                <label className="label" htmlFor="class-major">رشته</label>
                <CustomDropdown
                  id="class-major"
                  value={classroomForm.major}
                  onChange={(v) => setClassroomForm((p) => ({ ...p, major: v }))}
                  options={MAJOR_OPTIONS}
                  ariaLabel="رشتهٔ کلاس"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowClassroom(false)}
                className="rounded-2xl border border-slate-200 px-4 py-2.5 text-[12.5px] font-black text-slate-600 transition hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-700 px-5 py-2.5 text-[12.5px] font-black text-white shadow-glow transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Check className="h-4 w-4" /> {saving ? 'در حال ساخت…' : 'ساخت کلاس'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── مودالِ تخصیصِ دبیر ── */}
      {showAssign && (
        <Modal
          title="تخصیص دبیر به کلاس"
          subtitle="نام کاربری دبیر، کلاس و درس را مشخص کنید."
          onClose={() => setShowAssign(false)}
        >
          <form onSubmit={submitAssign} className="space-y-4">
            <div>
              <label className="label" htmlFor="assign-teacher">نام کاربری دبیر</label>
              <input
                id="assign-teacher"
                className="input"
                value={assignForm.teacher}
                onChange={(e) => setAssignForm((p) => ({ ...p, teacher: e.target.value }))}
                placeholder="مثلاً teacher_ali"
                dir="ltr"
              />
            </div>
            <div>
              <label className="label" htmlFor="assign-classroom">کلاس</label>
              <CustomDropdown
                id="assign-classroom"
                value={assignForm.classroom_id}
                onChange={(v) => setAssignForm((p) => ({ ...p, classroom_id: v }))}
                options={classroomOptions}
                placeholder="انتخاب کلاس…"
                ariaLabel="انتخاب کلاس"
              />
            </div>
            <div>
              <label className="label" htmlFor="assign-subject">درس</label>
              <CustomDropdown
                id="assign-subject"
                value={
                  assignSubjectOptions.some((o) => o.value === assignForm.subject)
                    ? assignForm.subject
                    : ''
                }
                onChange={(v) => setAssignForm((p) => ({ ...p, subject: v }))}
                options={assignSubjectOptions}
                placeholder="انتخاب درس…"
                ariaLabel="انتخاب درس"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAssign(false)}
                className="rounded-2xl border border-slate-200 px-4 py-2.5 text-[12.5px] font-black text-slate-600 transition hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-indigo-600 to-indigo-700 px-5 py-2.5 text-[12.5px] font-black text-white shadow-glow transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Check className="h-4 w-4" /> {saving ? 'در حال تخصیص…' : 'تخصیص دبیر'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── مودالِ دانش‌آموزانِ کلاس ── */}
      {rosterClassroom && (
        <Modal
          wide
          title={`دانش‌آموزان ${rosterClassroom.name}`}
          subtitle={`پایهٔ ${gradeFa(rosterClassroom.grade)} · ${MAJOR_LABEL[rosterClassroom.major] ?? rosterClassroom.major ?? '—'}`}
          onClose={() => {
            setRosterClassroom(null)
            setRosterStudents([])
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gradient-to-l from-emerald-50 to-teal-50 px-3 py-2 ring-1 ring-emerald-100">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-emerald-700">
              <KeyRound className="h-3.5 w-3.5" /> کد عضویت کلاس
            </span>
            <span className="flex items-center gap-2">
              <code className="rounded-lg bg-white px-2.5 py-1 text-[13px] font-black tracking-[0.18em] text-emerald-800 shadow-sm ring-1 ring-emerald-200">
                {rosterClassroom.join_code}
              </code>
              <button
                type="button"
                onClick={() => copyJoinCode(rosterClassroom.join_code)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10.5px] font-black text-white transition hover:bg-emerald-700"
                title="کپی کد عضویت"
              >
                <Copy className="h-3.5 w-3.5" /> کپی
              </button>
            </span>
          </div>

          {rosterLoading ? (
            <div className="mt-4 h-28 animate-pulse rounded-2xl bg-slate-100" />
          ) : rosterStudents.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/50 px-5 py-8 text-center">
              <p className="text-[12.5px] font-bold leading-7 text-slate-600">
                هنوز دانش‌آموزی به این کلاس نپیوسته است. کد عضویت{' '}
                <code className="rounded-lg bg-white px-2 py-0.5 text-[13px] font-black tracking-[0.15em] text-emerald-800 ring-1 ring-emerald-200">
                  {rosterClassroom.join_code}
                </code>{' '}
                را در اختیار دانش‌آموزان قرار دهید.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/70">
                <table className="w-full text-right">
                  <thead className="bg-slate-50 text-[10.5px] font-black text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">نام و نام خانوادگی</th>
                      <th className="px-4 py-2.5">نام کاربری</th>
                      <th className="px-4 py-2.5">تاریخ پیوستن</th>
                      <th className="px-4 py-2.5">تعداد فهم‌سنجی‌ها</th>
                      <th className="px-4 py-2.5">میانگین نمره</th>
                      <th className="px-4 py-2.5">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[12.5px] font-bold text-slate-700">
                    {rosterStudents.map((s) => (
                      <tr key={s.id} className="transition hover:bg-emerald-50/40">
                        <td className="px-4 py-3 font-black text-brand-900">{s.name}</td>
                        <td className="px-4 py-3 text-[11.5px] font-medium text-slate-500" dir="ltr">
                          @{s.username}
                        </td>
                        <td className="px-4 py-3 text-[11.5px] text-slate-500">{faDate(s.created_at)}</td>
                        <td className="px-4 py-3">{toFarsiNumber(s.completed_diagnostics_count ?? 0)}</td>
                        <td className="px-4 py-3">{faScore(s.average_score)}</td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => removeRosterStudent(s)}
                            disabled={removingId === s.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] font-black text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {removingId === s.id ? 'در حال حذف…' : 'لغو عضویت از کلاس'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] font-bold text-slate-400">
                {toFarsiNumber(rosterStudents.length)} دانش‌آموز در این کلاس
              </p>
            </>
          )}
        </Modal>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-2xl bg-emerald-700 px-5 py-3 text-[13px] font-bold text-white shadow-lift">
          {toast}
        </div>
      )}
    </div>
  )
}

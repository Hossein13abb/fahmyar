import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toFarsiNumber } from '../utils/faNumbers'
import {
  GraduationCap,
  User,
  Lock,
  BookOpenCheck,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  X,
  Zap,
  Building2,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import CustomDropdown from './CustomDropdown'
import { friendlyError } from '../api/client'

const GRADES = [10, 11, 12]

/** درس‌های تخصصیِ دبیر در ثبت‌نام. */
const TEACHER_SUBJECTS = ['هندسه', 'حسابان', 'فیزیک', 'شیمی', 'زیست‌شناسی', 'گسسته', 'ریاضی']

/** نقش‌هایی که از درگاهِ کادر مدرسه پذیرفته می‌شوند. */
const STAFF_ROLES = ['teacher', 'admin', 'school_staff', 'school_admin', 'super_admin']

/** مشخصاتِ ظاهریِ هر درگاه — درگاه با کلیک روی کارتِ صفحهٔ اصلی قفل می‌شود. */
const PORTALS = {
  student: {
    title: 'ورود و ثبت‌نام دانش‌آموز',
    subtitle: 'با حساب خودت وارد شو و مسیر فهمیدنت را بدون نمره و استرس ادامه بده.',
    Icon: GraduationCap,
    header: 'from-emerald-600 via-emerald-700 to-emerald-900',
    iconTint: 'text-emerald-100',
    submit: 'bg-emerald-700 hover:bg-emerald-800',
    toggleActive: 'bg-white text-emerald-800 shadow-card',
    roles: ['student'],
    wrongPortal: 'این حساب دانش‌آموز نیست؛ برای ورودِ کادر مدرسه از کارتِ «ورود کادر مدرسه» استفاده کنید.',
    demo: { username: 'student', password: 'student123' },
  },
  staff: {
    title: 'ورود و ثبت‌نام کادر آموزشی و دبیران',
    subtitle: 'آزمون بساز، فهم‌سنجی تجویز کن و وضعیت کل مدرسه را در یک نگاه ببین.',
    Icon: BookOpenCheck,
    header: 'from-slate-700 via-slate-800 to-slate-900',
    iconTint: 'text-amber-200',
    submit: 'bg-amber-500 text-slate-950 hover:bg-amber-400',
    toggleActive: 'bg-white text-amber-900 shadow-card',
    toggleIdle: 'text-amber-800 hover:text-amber-950',
    roles: STAFF_ROLES,
    wrongPortal: 'این حساب دانش‌آموز است؛ دانش‌آموزان از کارتِ «ورود دانش‌آموز» وارد شوند.',
    demo: { username: 'teacher', password: 'teacher123' },
  },
}

/** مسیرِ مقصد بر اساسِ نقشِ واقعیِ کاربر — منبعِ حقیقت. */
export function homeForRole(role) {
  if (role === 'student') return '/dashboard'
  if (role === 'super_admin') return '/super-admin'
  if (role === 'school_admin') return '/school-admin'
  return '/staff'
}

/**
 * مدالِ ورود/ثبت‌نامِ صفحهٔ اصلی.
 * portal: 'student' | 'staff' — درگاه داخلِ مدال قفل است؛ تعویضِ درگاه فقط از صفحهٔ اصلی.
 */
export default function LoginModal({ portal, onClose }) {
  const { login, register, logout } = useAuth()
  const navigate = useNavigate()

  const [mode, setMode] = useState('login') // login | register
  const [staffRole, setStaffRole] = useState('teacher') // teacher | school_admin
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({
    username: '',
    password: '',
    full_name: '',
    grade: 11,
    subject: TEACHER_SUBJECTS[0],
    school_name: '',
    province: '',
    city: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  // بستن با Escape + قفل اسکرول بدنه
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose])

  if (!portal || !PORTALS[portal]) return null
  const activePortal = PORTALS[portal]
  const isStudent = portal === 'student'

  const set = (key) => (e) => {
    const value = e?.target ? e.target.value : e
    setForm((f) => ({ ...f, [key]: value }))
    setError('')
  }

  /** ورود انجام‌شده را با نقش‌های مجازِ این درگاه می‌سنجد و هدایت می‌کند. */
  const finishLogin = (loggedUser) => {
    if (!activePortal.roles.includes(loggedUser.role)) {
      logout()
      setError(activePortal.wrongPortal)
      return false
    }
    onClose?.()
    navigate(homeForRole(loggedUser.role), { replace: true })
    return true
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (form.username.trim().length < 3) return setError('نام کاربری حداقل ۳ نویسه باشد.')
    if (form.password.length < 6) return setError('رمز عبور حداقل ۶ نویسه باشد.')
    if (mode === 'register') {
      if (form.full_name.trim().length < 3) return setError('نام و نام خانوادگی را کامل وارد کنید.')
      if (!isStudent && staffRole === 'school_admin' && form.school_name.trim().length < 2) {
        return setError('نام مدرسه را وارد کنید.')
      }
    }

    setLoading(true)
    try {
      let loggedUser
      if (mode === 'login') {
        loggedUser = await login(form.username.trim(), form.password)
      } else if (isStudent) {
        loggedUser = await register({
          username: form.username.trim(),
          password: form.password,
          role: 'student',
          full_name: form.full_name.trim(),
          grade: Number(form.grade),
        })
      } else if (staffRole === 'teacher') {
        loggedUser = await register({
          username: form.username.trim(),
          password: form.password,
          role: 'teacher',
          full_name: form.full_name.trim(),
          subject: form.subject,
        })
      } else {
        loggedUser = await register({
          username: form.username.trim(),
          password: form.password,
          role: 'school_admin',
          full_name: form.full_name.trim(),
          school_name: form.school_name.trim(),
          province: form.province.trim(),
          city: form.city.trim(),
        })
      }
      finishLogin(loggedUser)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
    }
  }

  /** ورودِ یک‌کلیکی با حسابِ نمایشیِ همین درگاه. */
  const quickLogin = async () => {
    setError('')
    setLoading(true)
    try {
      const loggedUser = await login(activePortal.demo.username, activePortal.demo.password)
      finishLogin(loggedUser)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={activePortal.title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-white shadow-lift"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── سربرگ ── */}
        <div className={`relative bg-gradient-to-bl ${activePortal.header} px-6 py-5`}>
          <button
            onClick={onClose}
            aria-label="بستن پنجرهٔ ورود"
            className="absolute left-4 top-4 rounded-xl bg-white/10 p-1.5 text-white/85 ring-1 ring-white/20 transition hover:bg-white/20 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <span className="inline-flex rounded-2xl bg-white/10 p-3 ring-1 ring-white/20">
            <activePortal.Icon className={`h-7 w-7 ${activePortal.iconTint}`} strokeWidth={1.7} />
          </span>
          <h2 className="mt-3 text-xl font-black leading-7 text-white">{activePortal.title}</h2>
          <p className="mt-1 text-[11px] font-bold leading-5 text-white/75">{activePortal.subtitle}</p>
        </div>

        {/* ── بدنهٔ فرم ── */}
        <div className="max-h-[72vh] overflow-y-auto px-6 py-5">
          {/* ورود / ثبت‌نام */}
          <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1.5" role="tablist" aria-label="ورود یا ثبت‌نام">
            {[
              { key: 'login', label: 'ورود' },
              { key: 'register', label: 'ثبت‌نام' },
            ].map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={mode === m.key}
                onClick={() => {
                  setMode(m.key)
                  setError('')
                }}
                className={`rounded-xl py-2 text-[13px] font-black transition ${
                  mode === m.key ? activePortal.toggleActive : 'text-slate-500 hover:bg-white/70'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <form onSubmit={onSubmit} className="space-y-3.5" noValidate>
            {/* نقشِ کادر در ثبت‌نام */}
            {!isStudent && mode === 'register' && (
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="نقش شما">
                {[
                  { key: 'teacher', label: 'من دبیر هستم', Icon: UserRound },
                  { key: 'school_admin', label: 'من مدیر / کادر مدرسه هستم', Icon: Building2 },
                ].map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    role="radio"
                    aria-checked={staffRole === r.key}
                    onClick={() => {
                      setStaffRole(r.key)
                      setError('')
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-2 py-2.5 text-[11px] font-black leading-4 transition ${
                      staffRole === r.key
                        ? 'border-amber-400 bg-amber-50 text-amber-950 ring-1 ring-amber-300'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    <r.Icon className="h-4 w-4 shrink-0" />
                    {r.label}
                  </button>
                ))}
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label className="label" htmlFor="modal-full_name">نام و نام خانوادگی</label>
                <input id="modal-full_name" className="input" value={form.full_name} onChange={set('full_name')} placeholder="مثلاً: رها محمدی" autoComplete="name" />
              </div>
            )}

            <div>
              <label className="label" htmlFor="modal-username">نام کاربری</label>
              <div className="relative w-full">
                <User className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  id="modal-username"
                  className="input text-left"
                  style={{ paddingLeft: '2.75rem', paddingRight: '1rem' }}
                  value={form.username}
                  onChange={set('username')}
                  placeholder="مثلاً: raha11"
                  autoComplete="username"
                  dir="ltr"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="modal-password">رمز عبور</label>
              <div className="relative w-full">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  id="modal-password"
                  className="input text-left"
                  style={{ paddingLeft: '2.75rem', paddingRight: '2.75rem' }}
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={set('password')}
                  placeholder="حداقل ۶ نویسه"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:text-slate-600"
                  aria-label={showPassword ? 'پنهان کردن رمز' : 'نمایش رمز'}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {/* دانش‌آموز: پایهٔ تحصیلی */}
            {isStudent && mode === 'register' && (
              <div>
                <label className="label" htmlFor="modal-grade">پایهٔ تحصیلی</label>
                <CustomDropdown
                  id="modal-grade"
                  value={form.grade}
                  onChange={set('grade')}
                  ariaLabel="پایهٔ تحصیلی"
                  options={GRADES.map((g) => ({ value: g, label: `پایهٔ ${toFarsiNumber(g)}` }))}
                />
              </div>
            )}

            {/* دبیر: درس تخصصی */}
            {!isStudent && mode === 'register' && staffRole === 'teacher' && (
              <div>
                <label className="label" htmlFor="modal-subject">درس تخصصی</label>
                <CustomDropdown
                  id="modal-subject"
                  value={form.subject}
                  onChange={set('subject')}
                  ariaLabel="درس تخصصی"
                  options={TEACHER_SUBJECTS.map((s) => ({ value: s, label: s }))}
                />
              </div>
            )}

            {/* مدیر مدرسه: مشخصات مدرسه */}
            {!isStudent && mode === 'register' && staffRole === 'school_admin' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-[11px] font-black text-slate-600">مشخصات مدرسه</p>
                <div>
                  <label className="label" htmlFor="modal-school_name">نام مدرسه</label>
                  <input id="modal-school_name" className="input" value={form.school_name} onChange={set('school_name')} placeholder="مثلاً: دبیرستان نمونه رشد" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="modal-province">استان</label>
                    <input id="modal-province" className="input" value={form.province} onChange={set('province')} placeholder="مثلاً: تهران" />
                  </div>
                  <div>
                    <label className="label" htmlFor="modal-city">شهر</label>
                    <input id="modal-city" className="input" value={form.city} onChange={set('city')} placeholder="مثلاً: تهران" />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] font-medium leading-6 text-amber-900" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[14px] font-black text-white shadow-lift transition disabled:cursor-not-allowed disabled:opacity-70 ${activePortal.submit}`}
            >
              {loading && <Loader2 className="h-5 w-5 animate-spin" />}
              {mode === 'login' ? 'ورود به فهم‌یار' : 'ساخت حساب و شروع'}
              {!loading && <ArrowLeft className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={quickLogin}
              disabled={loading}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 py-2.5 text-[12px] font-black text-slate-600 transition hover:border-slate-300 hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Zap className="h-4 w-4 text-amber-500" />
              ورود سریع آزمایشی
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

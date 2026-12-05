/**
 * گزینه‌های آبشاریِ رشته → پایه → درس → مبحث برای فرم‌های پنل معلم.
 *
 * منبعِ داده همان درختِ رسمیِ برنامهٔ درسی است؛ این‌جا فقط:
 *   ۱) شناسهٔ کتاب (مثل ``geometry-11``) به اسلاگِ بک‌اند (``geometry``) نگاشت می‌شود،
 *   ۲) گزینه‌های آمادهٔ CustomDropdown ساخته می‌شود،
 *   ۳) تابعِ هم‌گام‌سازیِ انتخاب‌ها (ریستِ مقادیرِ نامعتبر) قرار دارد.
 */
import { getSubjects } from './iranHighSchoolCurriculum'

/** رشته‌های قابلِ انتخاب — مقدارها همان اسلاگ‌های بک‌اند هستند. */
export const EXAM_FIELD_OPTIONS = [
  { value: 'math', label: 'ریاضی و فیزیک' },
  { value: 'tajrobi', label: 'علوم تجربی' },
]

export const EXAM_GRADE_OPTIONS = [
  { value: 10, label: 'پایهٔ دهم' },
  { value: 11, label: 'پایهٔ یازدهم' },
  { value: 12, label: 'پایهٔ دوازدهم' },
]

/** شناسهٔ کتاب در درخت → اسلاگِ درس در بک‌اند. */
const BOOK_TO_SLUG = {
  'math-10': 'math',
  'math-11-exp': 'math',
  'math-12-exp': 'math',
  'calculus-11': 'calculus',
  'calculus-12': 'calculus',
  'geometry-10': 'geometry',
  'geometry-11': 'geometry',
  'geometry-12': 'geometry',
  'discrete-12': 'discrete',
  'statistics-11': 'statistics',
  'physics-10': 'physics',
  'physics-10-exp': 'physics',
  'physics-11': 'physics',
  'physics-11-exp': 'physics',
  'physics-12': 'physics',
  'physics-12-exp': 'physics',
  'chemistry-10': 'chemistry',
  'chemistry-11': 'chemistry',
  'chemistry-12': 'chemistry',
  'biology-10': 'biology',
  'biology-11': 'biology',
  'biology-12': 'biology',
}

function majorForField(field) {
  return field === 'tajrobi' ? 'experimental' : 'mathematics'
}

/** درس‌های مجاز برای یک رشته و پایه — فقط کتاب‌های همان پایه. */
export function subjectOptionsFor(field, grade) {
  return getSubjects(majorForField(field), grade).map((subject) => ({
    value: BOOK_TO_SLUG[subject.id] ?? subject.id,
    label: subject.title,
    bookId: subject.id,
  }))
}

/** فصل‌های مجاز برای یک درسِ انتخاب‌شده. */
export function chapterOptionsFor(field, grade, subjectSlug) {
  const book = getSubjects(majorForField(field), grade).find(
    (subject) => (BOOK_TO_SLUG[subject.id] ?? subject.id) === subjectSlug,
  )
  if (!book) return []
  return book.chapters.map((chapter) => ({
    value: chapter.id,
    label: chapter.title,
  }))
}

/**
 * مبحث‌های (مفهوم‌های) مجاز برای یک درسِ انتخاب‌شده.
 * اگر ``chapterId`` داده شود، فقط مفاهیمِ همان فصل برمی‌گردد.
 */
export function topicOptionsFor(field, grade, subjectSlug, chapterId = '') {
  const book = getSubjects(majorForField(field), grade).find(
    (subject) => (BOOK_TO_SLUG[subject.id] ?? subject.id) === subjectSlug,
  )
  if (!book) return []
  const chapters = chapterId
    ? book.chapters.filter((chapter) => chapter.id === chapterId)
    : book.chapters
  return chapters.flatMap((chapter) =>
    chapter.concepts.map((concept) => ({
      value: concept.id,
      label: concept.title,
      chapter: chapter.title,
      chapter_id: chapter.id,
    })),
  )
}

/**
 * پس از تغییرِ رشته/پایه/درس/فصل، انتخاب‌های نامعتبر را ریست می‌کند.
 * خروجی فیلدهای آبشاری است تا با state هر فرم ادغام شود.
 */
export function cascadeSelection(prev, patch = {}) {
  const field = patch.field ?? prev.field
  const grade = patch.grade ?? prev.grade

  const subjects = subjectOptionsFor(field, grade)
  let subject = patch.subject ?? prev.subject
  if (!subjects.some((option) => option.value === subject)) {
    subject = subjects[0]?.value ?? ''
  }

  const contextChanged =
    field !== prev.field || grade !== prev.grade || subject !== prev.subject

  const chapters = subject ? chapterOptionsFor(field, grade, subject) : []
  let chapterId = contextChanged ? '' : patch.chapter_id ?? prev.chapter_id ?? ''
  if (chapterId && !chapters.some((option) => option.value === chapterId)) {
    chapterId = ''
  }

  const chapterChanged = chapterId !== (prev.chapter_id ?? '')
  const topics = subject ? topicOptionsFor(field, grade, subject, chapterId) : []

  let topicId = contextChanged || chapterChanged ? '' : patch.topic_id ?? prev.topic_id ?? ''
  if (topicId && !topics.some((option) => option.value === topicId)) topicId = ''
  const topic = topics.find((option) => option.value === topicId)

  return {
    field,
    grade,
    subject,
    chapter_id: chapterId,
    topic_id: topicId,
    topic_title: topic?.label ?? '',
  }
}

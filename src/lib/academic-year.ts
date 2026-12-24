/** Academic years follow the tuition centre's Malaysian calendar. */
export function currentAcademicYear(date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }).format(date))
}
export function academicYears(existing: number[] = []): number[] {
  const current = currentAcademicYear()
  return Array.from(new Set([2026, current, current + 1, ...existing])).sort((a, b) => a - b)
}

/** Calendar date for the current Malaysian day, or January 1 in another year. */
export function academicYearDate(year: number, now = new Date()): string {
  const today = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Kuala_Lumpur' }).format(now)
  return today.startsWith(`${year}-`) ? today : `${year}-01-01`
}

export function localCalendarDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function nextCalendarMonth(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`
}

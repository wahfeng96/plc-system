/** Academic years follow the tuition centre's Malaysian calendar. */
export function currentAcademicYear(date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }).format(date))
}
export function academicYears(existing: number[] = []): number[] {
  const current = currentAcademicYear()
  return Array.from(new Set([2026, current, current + 1, ...existing])).sort((a, b) => a - b)
}

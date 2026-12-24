// Run with Node >= 22.18: node --test tests/academic-year.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { academicYears, academicYearDate, currentAcademicYear, localCalendarDate, nextCalendarMonth } from '../src/lib/academic-year.ts'

test('the academic year rolls over at midnight in Malaysia', () => {
  const before = new Date('2026-12-31T15:59:59Z')
  const after = new Date('2026-12-31T16:00:00Z')
  assert.equal(currentAcademicYear(before), 2026)
  assert.equal(currentAcademicYear(after), 2027)
  assert.equal(academicYearDate(2026, before), '2026-12-31')
  assert.equal(academicYearDate(2027, after), '2027-01-01')
})

test('switching years starts the selected year and never changes the calendar day in transit', () => {
  const now = new Date('2026-12-24T12:00:00Z')
  assert.equal(academicYearDate(2027, now), '2027-01-01')
  assert.equal(academicYearDate(2025, now), '2025-01-01')
  assert.equal(localCalendarDate('2027-01-01').getDay(), 5)
  assert.ok(academicYears([2027]).includes(2026))
})

test('month range bounds use the first of the following month', () => {
  assert.equal(nextCalendarMonth('2027-02'), '2027-03')
  assert.equal(nextCalendarMonth('2026-12'), '2027-01')
})

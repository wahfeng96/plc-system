import test from 'node:test'
import assert from 'node:assert/strict'
import { timetableDay } from '../src/lib/timetable-overview.ts'

const date = '2027-01-04'
const lesson = { id: 's1', subject: 'Mathematics', academic_year: 2027, status: 'active', day_of_week: 1,
  effective_from: '2027-01-04', effective_until: '2027-01-18', start_time: '15:30:00', end_time: '17:00:00', room_id: 'r1' }
const move = { id: 'e1', date, schedule_id: 's1', type: 'replacement', affects: 'specific',
  replacement_date: '2027-01-11', replacement_start_time: '10:00:00', replacement_end_time: '11:30:00', replacement_room_id: 'r2' }

test('a multi-slot lesson appears once, and classes are ordered by start time', () => {
  const entries = timetableDay(date, 1, [lesson, { ...lesson, id: 's2', start_time: '09:00:00' }], []).classes
  assert.deepEqual(entries.map(e => e.schedule.id), ['s2', 's1'])
  assert.equal(entries[1].end, '17:00:00')
})

test('inactive classes, dates outside the effective period, and other years are excluded', () => {
  assert.equal(timetableDay('2026-12-28', 1, [lesson], []).classes.length, 0)
  assert.equal(timetableDay('2027-01-25', 1, [lesson], []).classes.length, 0)
  assert.equal(timetableDay(date, 1, [{ ...lesson, effective_from: '2027-01-11' }, { ...lesson, status: 'paused' }], []).classes.length, 0)
  assert.equal(timetableDay('2027-01-18', 1, [lesson], []).classes.length, 1)
})

test('moved classes show a notice on the original date and the new time and room on the replacement date', () => {
  assert.equal(timetableDay(date, 1, [lesson], [move]).classes[0].status, 'moved')
  const entries = timetableDay('2027-01-11', 1, [lesson], [move]).classes
  assert.deepEqual(entries.map(e => [e.status, e.start, e.roomId]), [['replacement', '10:00:00', 'r2'], ['scheduled', '15:30:00', 'r1']])
})

test('explicit cancellations and centre-wide closures are distinguishable from an empty day', () => {
  const cancel = { ...move, type: 'cancelled', replacement_date: null }
  assert.equal(timetableDay(date, 1, [lesson], [cancel]).classes[0].status, 'cancelled')
  const closure = { ...cancel, type: 'holiday', affects: 'all', schedule_id: null, title: 'Centre holiday' }
  const day = timetableDay(date, 1, [lesson], [closure])
  assert.equal(day.closures[0].title, 'Centre holiday')
  assert.equal(day.classes[0].status, 'cancelled')
  assert.deepEqual(timetableDay('2027-01-05', 2, [lesson], [closure]), { classes: [], closures: [] })
})

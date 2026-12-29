import type { Schedule, ScheduleException } from './types'

export type TimetableOccurrence = {
  schedule: Schedule
  date: string
  start: string
  end: string
  roomId: string
  status: 'scheduled' | 'cancelled' | 'moved' | 'replacement'
  exception?: ScheduleException
}

export function scheduleRunsOn(schedule: Schedule, date: string, dayOfWeek: number) {
  return schedule.status === 'active' && schedule.academic_year === Number(date.slice(0, 4)) &&
    schedule.day_of_week === dayOfWeek && schedule.effective_from <= date &&
    (!schedule.effective_until || schedule.effective_until >= date)
}

export function timetableDay(date: string, dayOfWeek: number, schedules: Schedule[], exceptions: ScheduleException[]) {
  const classes: TimetableOccurrence[] = []
  const closures = exceptions.filter(e => e.date === date && e.affects === 'all' &&
    (e.type === 'holiday' || e.type === 'exam_break' || e.type === 'cancelled'))
  const relevant = exceptions.filter(e => e.date === date || e.replacement_date === date)

  for (const schedule of schedules) {
    if (schedule.status !== 'active' || schedule.academic_year !== Number(date.slice(0, 4))) continue
    if (scheduleRunsOn(schedule, date, dayOfWeek)) {
      const exception = relevant.find(e => e.date === date && e.schedule_id === schedule.id &&
        (e.type === 'cancelled' || e.type === 'replacement' || e.type === 'holiday' || e.type === 'exam_break'))
      classes.push({ schedule, date, start: schedule.start_time, end: schedule.end_time, roomId: schedule.room_id,
        status: exception?.type === 'replacement' ? 'moved' : exception || closures.length ? 'cancelled' : 'scheduled',
        exception: exception || closures[0] })
    }
    for (const exception of relevant) {
      if (exception.schedule_id !== schedule.id || exception.type !== 'replacement' || exception.replacement_date !== date) continue
      classes.push({ schedule, date, start: exception.replacement_start_time || schedule.start_time,
        end: exception.replacement_end_time || schedule.end_time, roomId: exception.replacement_room_id || schedule.room_id,
        status: closures.length ? 'cancelled' : 'replacement', exception })
    }
  }
  classes.sort((a, b) => a.start.localeCompare(b.start) || a.schedule.subject.localeCompare(b.schedule.subject))
  return { classes, closures }
}

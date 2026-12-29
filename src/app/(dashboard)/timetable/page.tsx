'use client'

import { academicYearDate, localCalendarDate } from '@/lib/academic-year'
import { useAcademicYear } from '@/lib/academic-year-context'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Schedule, Teacher, Room, ScheduleException, ClassType } from '@/lib/types'
import { DAYS, TIME_SLOTS } from '@/lib/types'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CLASS_TYPES } from '@/lib/types'
import { Plus, Ban, RefreshCw, ChevronLeft, ChevronRight, CalendarDays, Grid2X2 } from 'lucide-react'
import { scheduleRunsOn, timetableDay, type TimetableOccurrence } from '@/lib/timetable-overview'

const STATUS_LABELS = { scheduled: 'Scheduled', cancelled: 'Cancelled', moved: 'Moved', replacement: 'Replacement' }
const shortDate = new Intl.DateTimeFormat('en-MY', { day: 'numeric', month: 'short' })
const fullDate = new Intl.DateTimeFormat('en-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function timeLabel(time: string) {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

const TEACHER_COLORS = [
  'bg-blue-100 text-blue-800 border-blue-200',
  'bg-green-100 text-green-800 border-green-200',
  'bg-purple-100 text-purple-800 border-purple-200',
  'bg-orange-100 text-orange-800 border-orange-200',
  'bg-pink-100 text-pink-800 border-pink-200',
  'bg-teal-100 text-teal-800 border-teal-200',
  'bg-yellow-100 text-yellow-800 border-yellow-200',
  'bg-red-100 text-red-800 border-red-200',
  'bg-indigo-100 text-indigo-800 border-indigo-200',
  'bg-lime-100 text-lime-800 border-lime-200',
  'bg-cyan-100 text-cyan-800 border-cyan-200',
  'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-violet-100 text-violet-800 border-violet-200',
  'bg-rose-100 text-rose-800 border-rose-200',
]

const CLASS_TYPE_STYLES: Record<string, string> = {
  '1-to-1': 'bg-purple-100 text-purple-700',
  'small_group': 'bg-blue-100 text-blue-700',
  'large_group': 'bg-green-100 text-green-700',
}

const CLASS_TYPE_LABELS: Record<string, string> = {
  '1-to-1': '1:1',
  'small_group': 'Small',
  'large_group': 'Large',
}

function getWeekDates(baseDate: Date) {
  const day = baseDate.getDay()
  const sun = new Date(baseDate)
  sun.setDate(baseDate.getDate() - day)
  return DAYS.map((_, i) => {
    const d = new Date(sun)
    d.setDate(sun.getDate() + i)
    return d
  })
}

function fmtDate(d: Date) {
  return `${d.getDate()}/${d.getMonth() + 1}`
}

function toDateStr(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function TimetablePage() {
  const { year } = useAcademicYear()
  const [schedules, setSchedules] = useState<(Schedule & { teacher?: Teacher; room?: Room })[]>([])
  const [allRooms, setAllRooms] = useState<Room[]>([])
  const rooms = allRooms.filter(room => room.status === 'active')
  const [allTeachers, setAllTeachers] = useState<Teacher[]>([])
  const teachers = allTeachers.filter(t => t.status === 'active')
  const [exceptions, setExceptions] = useState<ScheduleException[]>([])
  const [classTypes, setClassTypes] = useState<ClassType[]>([])
  const [loadedWeek, setLoadedWeek] = useState('')
  const [loadError, setLoadError] = useState('')
  const requestId = useRef(0)
  const [view, setView] = useState<'overview' | 'grid'>('overview')
  const detailDialog = useRef<HTMLDialogElement>(null)
  const [detail, setDetail] = useState<TimetableOccurrence | null>(null)
  useEffect(() => {
    const dialog = detailDialog.current
    if (!dialog) return
    if (detail && !dialog.open) dialog.showModal()
    if (!detail && dialog.open) dialog.close()
  }, [detail])
  const anchor = academicYearDate(year)
  const [weekBase, setWeekBase] = useState(() => localCalendarDate(anchor))
  const [selectedDay, setSelectedDay] = useState(() => localCalendarDate(anchor).getDay())
  const weekDates = getWeekDates(weekBase)
  const selectedDateStr = toDateStr(weekDates[selectedDay])
  const weekStart = toDateStr(weekDates[0])
  const weekEnd = toDateStr(weekDates[6])
  const weekLabel = `${shortDate.format(weekStart.startsWith(`${year}-`) ? weekDates[0] : localCalendarDate(`${year}-01-01`))} – ${shortDate.format(weekEnd.startsWith(`${year}-`) ? weekDates[6] : localCalendarDate(`${year}-12-31`))}`

  // Dialogs
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editSchedule, setEditSchedule] = useState<Schedule | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Exception dialog
  const [exDialog, setExDialog] = useState(false)
  const [exSchedule, setExSchedule] = useState<(Schedule & { teacher?: Teacher; room?: Room }) | null>(null)
  const [exAction, setExAction] = useState<'cancel' | 'replace'>('cancel')
  const [exDate, setExDate] = useState('')
  const [replDate, setReplDate] = useState('')
  const [replStart, setReplStart] = useState('14:00')
  const [replEnd, setReplEnd] = useState('16:00')
  const [replRoom, setReplRoom] = useState('')
  const [exSaving, setExSaving] = useState(false)
  const [exExisting, setExExisting] = useState<ScheduleException | null>(null)

  const [form, setForm] = useState({
    teacher_id: '', room_id: '', subject: '', exam_system: 'SPM',
    day_of_week: 1, start_time: '14:00', end_time: '16:00', class_type: 'large_group',
    academic_year: Number(selectedDateStr.slice(0, 4)), effective_from: selectedDateStr,
  })
  const supabase = createClient()

  const teacherColorMap = new Map<string, string>()
  allTeachers.forEach((t, i) => teacherColorMap.set(t.id, TEACHER_COLORS[i % TEACHER_COLORS.length]))

  const load = useCallback(async () => {
    const id = ++requestId.current

    const [schedulesRes, roomsRes, teachersRes, exRes, ctRes] = await Promise.all([
      supabase.from('schedules').select('*, teacher:teachers(*), room:rooms(*)').eq('academic_year', year).eq('status', 'active'),
      supabase.from('rooms').select('*').order('name'),
      supabase.from('teachers').select('*').order('name').order('id'),
      supabase.from('schedule_exceptions').select('*')
        .or(`and(date.gte.${weekStart},date.lte.${weekEnd}),and(replacement_date.gte.${weekStart},replacement_date.lte.${weekEnd})`),
      supabase.from('class_types').select('*').eq('academic_year', year).eq('status', 'active').order('name'),
    ])
    if (id !== requestId.current) return
    setLoadError([schedulesRes, roomsRes, teachersRes, exRes, ctRes].some(r => r.error) ? 'Could not load the timetable.' : '')
    setSchedules(schedulesRes.data || [])
    setAllRooms(roomsRes.data || [])
    setAllTeachers(teachersRes.data || [])
    setExceptions(exRes.data || [])
    setClassTypes(ctRes.data || [])
    setLoadedWeek(weekStart)
  }, [supabase, weekStart, weekEnd, year])

  useEffect(() => { void load() }, [load])

  // Check if a schedule is cancelled on a specific date
  function isCancelled(scheduleId: string, dateStr: string): ScheduleException | undefined {
    return exceptions.find(e =>
      e.schedule_id === scheduleId &&
      e.date === dateStr &&
      (e.type === 'cancelled' || e.type === 'replacement')
    )
  }

  // Get replacement classes showing on a specific date
  function getReplacements(dateStr: string) {
    return exceptions.filter(e =>
      e.type === 'replacement' &&
      e.replacement_date === dateStr && schedules.some(s => s.id === e.schedule_id && s.academic_year === Number(dateStr.slice(0, 4)))
    )
  }

  function getSlotSchedules(roomId: string, time: string) {
    const regular = schedules.filter(s => {
      if (s.room_id !== roomId || !scheduleRunsOn(s, selectedDateStr, selectedDay)) return false
      if (s.start_time <= time && s.end_time > time) return true
      return false
    })

    return regular
  }

  // Get replacement classes for this room+time on selected date
  function getSlotReplacements(roomId: string, time: string) {
    return getReplacements(selectedDateStr).filter(e => {
      if (e.replacement_room_id !== roomId) return false
      const start = e.replacement_start_time || ''
      const end = e.replacement_end_time || ''
      return start <= time && end > time
    })
  }

  function openCreate(roomId?: string, time?: string) {
    setEditSchedule(null)
    setDeleteConfirm(false)
    setForm({
      teacher_id: teachers[0]?.id || '', room_id: roomId || rooms[0]?.id || '',
      subject: '', exam_system: 'SPM',
      day_of_week: selectedDay, start_time: time || '14:00', end_time: time ? `${parseInt(time) + 2}:00` : '16:00',
      class_type: 'large_group', academic_year: Number(selectedDateStr.slice(0, 4)), effective_from: selectedDateStr,
    })
    setDialogOpen(true)
  }

  function openEdit(s: Schedule) {
    setEditSchedule(s)
    setDeleteConfirm(false)
    setForm({
      teacher_id: s.teacher_id, room_id: s.room_id, subject: s.subject,
      exam_system: s.exam_system, day_of_week: s.day_of_week,
      start_time: s.start_time, end_time: s.end_time, class_type: s.class_type,
      academic_year: s.academic_year, effective_from: s.effective_from,
    })
    setDialogOpen(true)
  }

  // Open exception dialog for cancel/replace on specific date
  function openException(s: Schedule, date = selectedDateStr, existing = isCancelled(s.id, date)) {
    setExSchedule(s)
    setExDate(date)
    setExExisting(existing || null)
    if (existing?.type === 'replacement') {
      setExAction('replace')
      setReplDate(existing.replacement_date || '')
      setReplStart(existing.replacement_start_time || s.start_time)
      setReplEnd(existing.replacement_end_time || s.end_time)
      setReplRoom(existing.replacement_room_id || s.room_id)
    } else if (existing?.type === 'cancelled') {
      setExAction('cancel')
      setReplDate('')
      setReplStart(s.start_time)
      setReplEnd(s.end_time)
      setReplRoom(s.room_id)
    } else {
      setExAction('cancel')
      setReplDate('')
      setReplStart(s.start_time)
      setReplEnd(s.end_time)
      setReplRoom(s.room_id)
    }
    setExDialog(true)
  }

  async function handleSaveException() {
    if (!exSchedule) return
    if (exAction === 'replace' && Number(replDate.slice(0, 4)) !== exSchedule.academic_year) { alert('Replacement date must be in the same academic year.'); return }
    setExSaving(true)

    const record: Record<string, unknown> = {
      schedule_id: exSchedule.id,
      date: exDate,
      type: exAction === 'replace' ? 'replacement' : exAction === 'cancel' ? 'cancelled' : exAction,
      title: exAction === 'cancel'
        ? `${exSchedule.subject} cancelled`
        : `${exSchedule.subject} moved to ${replDate}`,
      affects: 'specific',
      notes: null,
      replacement_date: exAction === 'replace' ? replDate : null,
      replacement_start_time: exAction === 'replace' ? replStart : null,
      replacement_end_time: exAction === 'replace' ? replEnd : null,
      replacement_room_id: exAction === 'replace' ? replRoom : null,
    }

    if (exExisting) {
      const { error } = await supabase.from('schedule_exceptions').update(record).eq('id', exExisting.id)
      if (error) { alert(`Error: ${error.message}`); setExSaving(false); return }
    } else {
      const { error } = await supabase.from('schedule_exceptions').insert(record)
      if (error) { alert(`Error: ${error.message}`); setExSaving(false); return }
    }

    setExSaving(false)
    setExDialog(false)
    load()
  }

  async function handleRemoveException() {
    if (!exExisting) return
    setExSaving(true)
    await supabase.from('schedule_exceptions').delete().eq('id', exExisting.id)
    setExSaving(false)
    setExDialog(false)
    load()
  }

  async function handleSave() {
    if (!form.teacher_id) { alert('Please add a teacher first.'); return }
    if (!form.room_id) { alert('Please add a room first.'); return }
    if (!form.start_time || !form.end_time) { alert('Please set both start and end time.'); return }
    if (form.start_time >= form.end_time) { alert('End time must be after start time.'); return }

    if (!classTypes.some(c => c.academic_year === form.academic_year && c.name === form.subject && c.exam_system === form.exam_system) && !(editSchedule && editSchedule.subject === form.subject && editSchedule.exam_system === form.exam_system)) { alert('Select a class for this academic year.'); return }
    if (form.academic_year !== year || !form.effective_from.startsWith(`${year}-`)) { alert('Effective date must be within the class year.'); return }
    setSaving(true)
    const conflicts = schedules.filter(s =>
      s.academic_year === form.academic_year && s.room_id === form.room_id && s.day_of_week === form.day_of_week &&
      s.start_time < form.end_time && s.end_time > form.start_time &&
      s.id !== editSchedule?.id
    )
    if (conflicts.length > 0) {
      alert(`Room conflict! ${conflicts[0].teacher?.name || 'Another teacher'} already has this room.`)
      setSaving(false)
      return
    }

    if (editSchedule) {
      const { error } = await supabase.from('schedules').update(form).eq('id', editSchedule.id)
      if (error) { alert(`Error: ${error.message}`); setSaving(false); return }
    } else {
      const { error } = await supabase.from('schedules').insert(form)
      if (error) { alert(`Error: ${error.message}`); setSaving(false); return }
    }
    setSaving(false)
    setDialogOpen(false)
    load()
  }

  async function handleDelete() {
    if (!editSchedule) return
    setDeleting(true)
    await supabase.from('schedules').update({ status: 'cancelled' }).eq('id', editSchedule.id)
    setDeleting(false)
    setDeleteConfirm(false)
    setDialogOpen(false)
    load()
  }

  function goToDate(value: string) {
    if (!value.startsWith(`${year}-`)) return
    const date = localCalendarDate(value)
    setWeekBase(date)
    setSelectedDay(date.getDay())
  }

  function moveWeek(delta: number) {
    const date = new Date(weekDates[selectedDay])
    date.setDate(date.getDate() + delta * 7)
    const week = getWeekDates(date)
    const validDay = week[selectedDay].getFullYear() === year ? week[selectedDay] : week.find(d => d.getFullYear() === year)
    if (validDay) goToDate(toDateStr(validDay))
  }

  const displayTimes = TIME_SLOTS.filter(t => parseInt(t) >= 8 && parseInt(t) <= 20)

  const ready = loadedWeek === weekStart && !loadError
  const days = weekDates.map((date, index) => ({ date, dateStr: toDateStr(date), index }))
    .filter(day => day.date.getFullYear() === year)
    .map(day => ({ ...day, ...timetableDay(day.dateStr, day.index, schedules, exceptions) }))

  const roomsById = new Map(allRooms.map(room => [room.id, room]))
  const bookedRoomIds = new Set(days.flatMap(day => day.classes.map(item => item.roomId)))
  const calendarRooms = [
    ...allRooms.map(room => ({ id: room.id, name: room.name, inactive: room.status === 'inactive' })),
    ...Array.from(bookedRoomIds).filter(id => !roomsById.has(id)).map(id => ({ id, name: 'Room unavailable', inactive: false })),
  ]

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Timetable</h1>
          <p className="mt-1 text-sm text-gray-600">See who’s teaching in each room. Select a time slot for class details.</p>
        </div>
        <Button className="bg-blue-600 hover:bg-blue-700" disabled={!ready} onClick={() => openCreate()}>
          <Plus className="mr-1 h-4 w-4" /> Add Class
        </Button>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Timetable view" className="inline-flex gap-1 rounded-lg border bg-white p-1">
          <Button size="sm" variant={view === 'overview' ? 'secondary' : 'ghost'} aria-pressed={view === 'overview'} onClick={() => setView('overview')}><CalendarDays className="mr-1.5 h-4 w-4" />Weekly overview</Button>
          <Button size="sm" variant={view === 'grid' ? 'secondary' : 'ghost'} aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 className="mr-1.5 h-4 w-4" />Room grid</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button aria-label="Previous week" size="icon" variant="outline" disabled={weekStart <= `${year}-01-01`} onClick={() => moveWeek(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span aria-live="polite" className="whitespace-nowrap text-center text-sm font-semibold tabular-nums">{weekLabel}</span>
          <Button aria-label="Next week" size="icon" variant="outline" disabled={weekEnd >= `${year}-12-31`} onClick={() => moveWeek(1)}><ChevronRight className="h-4 w-4" /></Button>
          <Button size="sm" variant="outline" onClick={() => goToDate(anchor)}>{anchor.endsWith('-01-01') ? 'Start of year' : 'Today'}</Button>
          <Input aria-label="Jump to date" className="w-36" type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={selectedDateStr} onChange={e => goToDate(e.target.value)} />
        </div>
      </div>

      {!ready ? (
        <div className="rounded-lg border bg-white p-6 text-sm text-gray-600" role={loadedWeek === weekStart && loadError ? 'alert' : 'status'}>
          {loadedWeek === weekStart && loadError ? <>{loadError} <Button variant="outline" size="sm" onClick={load}>Retry</Button></> : 'Loading timetable…'}
        </div>
      ) : view === 'overview' ? (
        <div>
          <p className="mb-2 text-xs text-gray-600 xl:sr-only">Scroll across to see more dates. Room names stay on the left.</p>
          <div role="region" aria-label="Scrollable weekly room calendar" tabIndex={0} className="relative max-w-full overflow-x-auto rounded-lg border bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
            <table aria-label="Weekly class calendar by room" className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 min-w-[7rem] border-b border-r bg-slate-100 px-3 py-2 text-left sm:min-w-[9rem]">Room</th>
                  {days.map(({ date, dateStr, index, closures }) => (
                    <th key={dateStr} scope="col" aria-label={fullDate.format(date)} className={`min-w-[8.25rem] border-b border-r px-3 py-2 text-left align-top last:border-r-0 ${dateStr === anchor ? 'bg-blue-50 text-blue-800' : 'bg-slate-50 text-slate-800'}`}>
                      <span className="block font-semibold">{DAYS[index]}</span>
                      <time dateTime={dateStr} className="block whitespace-nowrap text-xs font-medium">{shortDate.format(date)}</time>
                      {closures.map(closure => <span key={closure.id} className="mt-1 block rounded bg-amber-50 px-1 py-0.5 text-xs font-medium text-amber-900">{closure.title}</span>)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!calendarRooms.length && <tr><td colSpan={days.length + 1} className="p-4 text-gray-600">No rooms have been added yet.</td></tr>}
                {calendarRooms.map(room => (
                  <tr key={room.id} className="[&:last-child>*]:border-b-0">
                    <th scope="row" className="sticky left-0 z-10 max-w-[9rem] break-words border-b border-r bg-slate-50 px-3 py-3 text-left align-top font-semibold">
                      {room.name}
                      {room.inactive && <span className="mt-1 block text-xs font-normal text-gray-500">Inactive</span>}
                    </th>
                    {days.map(({ dateStr, classes }) => {
                      const items = classes.filter(item => item.roomId === room.id)
                      return (
                        <td key={dateStr} className="border-b border-r p-2 align-top last:border-r-0">
                          {!items.length ? <span className="block p-1 text-gray-500"><span aria-hidden="true">—</span><span className="sr-only">No classes scheduled</span></span> : (
                            <div className="space-y-2">
                              {items.map(item => (
                                <button key={`${item.schedule.id}-${item.exception?.id || 'regular'}-${item.exception?.replacement_date === item.date && item.status !== 'moved' ? 'new' : 'original'}`} type="button" onClick={() => setDetail(item)}
                                  className={`block w-full rounded-md border px-2 py-2 text-left transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${
                                    teacherColorMap.get(item.schedule.teacher_id) || 'border-gray-200 bg-gray-50 text-gray-800'}${
                                    item.status === 'cancelled' || item.status === 'moved' ? ' border-dashed' : ''}`}>
                                  <span className="block text-xs font-semibold tabular-nums">{timeLabel(item.start)} <span aria-hidden="true">–</span> {timeLabel(item.end)}</span>
                                  <span className="mt-1 block break-words text-sm font-semibold">{item.schedule.teacher?.name || 'Teacher unavailable'}</span>
                                  {item.status !== 'scheduled' && <span className="mt-1 block text-xs font-medium">{STATUS_LABELS[item.status]}</span>}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : <>
      {/* Day selector */}
      <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-2">
        {DAYS.map((day, i) => {
          const isToday = weekDates[i].toDateString() === new Date().toDateString()
          return (
            <button key={day} disabled={weekDates[i].getFullYear() !== year} onClick={() => setSelectedDay(i)}
              className={`px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors flex flex-col items-center min-w-[70px] ${
                selectedDay === i ? 'bg-blue-600 text-white'
                  : isToday ? 'bg-blue-50 text-blue-600 border-2 border-blue-300'
                    : 'bg-white text-gray-600 border hover:bg-gray-50'
              }`}>
              <span className="text-xs">{day.slice(0, 3)}</span>
              <span className="text-base font-bold">{fmtDate(weekDates[i])}</span>
            </button>
          )
        })}
      </div>

      {/* Teacher legend */}
      <div className="flex flex-wrap gap-2 mb-4">
        {teachers.map(t => (
          <span key={t.id} className={`px-2 py-0.5 rounded text-xs font-medium border ${teacherColorMap.get(t.id)}`}>
            {t.name}
          </span>
        ))}
      </div>

      {/* Grid */}
      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-2 text-left font-medium sticky left-0 bg-white min-w-[100px]">Room</th>
                {displayTimes.map(time => (
                  <th key={time} className="p-2 text-center font-medium min-w-[100px]">{time}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rooms.map(room => (
                <tr key={room.id} className="border-b">
                  <td className="p-2 font-medium sticky left-0 bg-white">{room.name}</td>
                  {displayTimes.map(time => {
                    const slotSchedules = getSlotSchedules(room.id, time)
                    const slotReplacements = getSlotReplacements(room.id, time)

                    return (
                      <td key={time} className="p-1 min-w-[100px]">
                        {/* Regular classes */}
                        {slotSchedules.map(s => {
                          const ex = isCancelled(s.id, selectedDateStr)
                          const cancelled = !!ex
                          return (
                            <div key={s.id}
                              className={`px-1.5 py-1 rounded text-xs border cursor-pointer relative ${
                                cancelled
                                  ? 'bg-gray-100 text-gray-400 border-gray-200 line-through opacity-60'
                                  : teacherColorMap.get(s.teacher_id) || 'bg-gray-100'
                              }`}
                              onClick={() => openException(s)}
                            >
                              <div className="font-medium truncate">{s.teacher?.name}</div>
                              <div className="truncate">{s.subject}</div>
                              <span className={`inline-block mt-0.5 px-1 py-0 rounded text-[9px] font-medium ${cancelled ? 'bg-gray-200 text-gray-500' : CLASS_TYPE_STYLES[s.class_type] || 'bg-gray-100'}`}>
                                {cancelled ? (ex?.type === 'replacement' ? '🔄 Moved' : '❌ Off') : CLASS_TYPE_LABELS[s.class_type] || s.class_type}
                              </span>
                            </div>
                          )
                        })}

                        {/* Replacement classes showing on this date */}
                        {slotReplacements.map(ex => {
                          const origSchedule = schedules.find(s => s.id === ex.schedule_id)
                          if (!origSchedule) return null
                          return (
                            <div key={ex.id}
                              className={`px-1.5 py-1 rounded text-xs border-2 border-dashed cursor-pointer ${
                                teacherColorMap.get(origSchedule.teacher_id) || 'bg-gray-100'
                              } border-orange-400`}
                              onClick={() => {
                                // Navigate to original date to edit
                                setExSchedule(origSchedule)
                                setExDate(ex.date)
                                setExExisting(ex)
                                setExAction('replace')
                                setReplDate(ex.replacement_date || '')
                                setReplStart(ex.replacement_start_time || origSchedule.start_time)
                                setReplEnd(ex.replacement_end_time || origSchedule.end_time)
                                setReplRoom(ex.replacement_room_id || origSchedule.room_id)
                                setExDialog(true)
                              }}
                            >
                              <div className="font-medium truncate">{origSchedule.teacher?.name}</div>
                              <div className="truncate">{origSchedule.subject}</div>
                              <span className="inline-block mt-0.5 px-1 py-0 rounded text-[9px] font-medium bg-orange-100 text-orange-700">
                                🔄 Replacement
                              </span>
                            </div>
                          )
                        })}

                        {/* Empty slot click */}
                        {slotSchedules.length === 0 && slotReplacements.length === 0 && (
                          <div className="h-8 cursor-pointer hover:bg-gray-50 rounded"
                            onClick={() => openCreate(room.id, time)} />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      </>}

      <dialog ref={detailDialog} aria-labelledby="class-details-heading" aria-describedby="class-details-date"
        onCancel={event => { event.preventDefault(); setDetail(null) }}
        className="fixed m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md space-y-4 overflow-auto rounded-xl border bg-white p-5 shadow-xl backdrop:bg-black/50">
          {detail && <>
            <DialogHeader>
              <DialogTitle id="class-details-heading">{detail.schedule.subject}</DialogTitle>
              <DialogDescription id="class-details-date">{fullDate.format(localCalendarDate(detail.date))}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border bg-slate-50 p-4 text-sm [&_dt]:text-slate-600 [&_dd]:font-medium">
              <dt>Time</dt><dd>{timeLabel(detail.start)} – {timeLabel(detail.end)}</dd>
              <dt>Teacher</dt><dd>{detail.schedule.teacher?.name || 'Not available'}</dd>
              <dt>Room</dt><dd>{roomsById.get(detail.roomId)?.name || (detail.roomId === detail.schedule.room_id ? detail.schedule.room?.name : null) || 'Not available'}</dd>
              <dt>Class type</dt><dd>{CLASS_TYPES.find(type => type.value === detail.schedule.class_type)?.label || detail.schedule.class_type}</dd>
              <dt>Exam system</dt><dd>{detail.schedule.exam_system}</dd>
              <dt>Status</dt><dd>{STATUS_LABELS[detail.status]}</dd>
              {detail.exception?.type === 'replacement' && detail.exception.replacement_date && <>
                <dt>{detail.status === 'moved' ? 'Moved to' : 'Original date'}</dt>
                <dd>{fullDate.format(localCalendarDate(detail.status === 'moved' ? detail.exception.replacement_date : detail.exception.date))}{detail.status === 'moved' && ` · ${timeLabel(detail.exception.replacement_start_time || detail.start)}`}</dd>
              </>}
            </dl>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="ghost" onClick={() => setDetail(null)}>Close</Button>
              <Button variant="outline" onClick={() => { setDetail(null); openEdit(detail.schedule) }}>Edit recurring</Button>
              {(!detail.exception || (detail.exception.schedule_id && ['replacement', 'cancelled'].includes(detail.exception.type))) && <Button onClick={() => {
                setDetail(null)
                openException(detail.schedule, detail.exception?.date || detail.date, detail.exception)
              }}>Manage this class</Button>}
            </DialogFooter>
          </>}
      </dialog>

      {/* Cancel/Replace Dialog */}
      <Dialog open={exDialog} onOpenChange={setExDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {exSchedule?.subject} — {exDate}
            </DialogTitle>
          </DialogHeader>
          {exSchedule && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-sm text-gray-500">
                  {exSchedule.teacher?.name} · {exSchedule.start_time}–{exSchedule.end_time} · {exSchedule.room?.name}
                </div>
                <button
                  onClick={() => { setExDialog(false); openEdit(exSchedule) }}
                  className="text-[11px] text-blue-500 hover:underline"
                >Edit recurring</button>
              </div>

              {/* Action selector */}
              <div className="flex gap-2">
                <Button
                  variant={exAction === 'cancel' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setExAction('cancel')}
                  className={exAction === 'cancel' ? 'bg-red-600 hover:bg-red-700' : ''}
                >
                  <Ban className="h-3 w-3 mr-1" /> Cancel Class
                </Button>
                <Button
                  variant={exAction === 'replace' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setExAction('replace')}
                  className={exAction === 'replace' ? 'bg-orange-600 hover:bg-orange-700' : ''}
                >
                  <RefreshCw className="h-3 w-3 mr-1" /> Replace Class
                </Button>
              </div>

              {exAction === 'replace' && (
                <div className="space-y-3 p-3 bg-orange-50 rounded-lg border border-orange-200">
                  <p className="text-xs font-medium text-orange-700">Move this class to:</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">New Date</Label>
                      <Input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={replDate} onChange={e => setReplDate(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Room</Label>
                      <select value={replRoom} onChange={e => setReplRoom(e.target.value)}
                        className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-sm">
                        {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Start Time</Label>
                      <Input type="time" value={replStart} onChange={e => setReplStart(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">End Time</Label>
                      <Input type="time" value={replEnd} onChange={e => setReplEnd(e.target.value)} />
                    </div>
                  </div>
                </div>
              )}

              {exAction === 'cancel' && (
                <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                  <p className="text-sm text-red-700">This class on <strong>{exDate}</strong> will be marked as cancelled. It will appear greyed out on the timetable and removed from attendance.</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {exExisting && (
              <Button variant="outline" onClick={handleRemoveException} disabled={exSaving} className="mr-auto text-xs">
                Restore Original
              </Button>
            )}
            <Button variant="outline" onClick={() => setExDialog(false)}>Cancel</Button>
            <Button
              className={exAction === 'cancel' ? 'bg-red-600 hover:bg-red-700' : 'bg-orange-600 hover:bg-orange-700'}
              onClick={handleSaveException}
              disabled={exSaving || (exAction === 'replace' && !replDate)}
            >
              {exSaving ? 'Saving...' : exAction === 'cancel' ? 'Cancel Class' : 'Move Class'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Schedule Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editSchedule ? 'Edit Class Schedule' : 'Add Class Schedule'}</DialogTitle>
          </DialogHeader>

          {(teachers.length === 0 || rooms.length === 0) && !editSchedule && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm text-yellow-800">
              {teachers.length === 0 && <p>⚠️ No teachers yet. Please add teachers first.</p>}
              {rooms.length === 0 && <p>⚠️ No rooms yet. Please add rooms first.</p>}
            </div>
          )}

          {deleteConfirm ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">Are you sure you want to permanently cancel this recurring class?</p>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDeleteConfirm(false)}>Go Back</Button>
                <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
                  {deleting ? 'Cancelling...' : 'Yes, Cancel Forever'}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label>Teacher</Label>
                    <select value={form.teacher_id} onChange={e => setForm(f => ({ ...f, teacher_id: e.target.value }))} className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm">
                      {teachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Room</Label>
                    <select value={form.room_id} onChange={e => setForm(f => ({ ...f, room_id: e.target.value }))} className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm">
                      {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1 col-span-2">
                    <Label>Class</Label>
                    <select
                      value={classTypes.find(ct => ct.academic_year === form.academic_year && ct.name === form.subject && ct.exam_system === form.exam_system)?.id || ''}
                      onChange={e => {
                        const ct = classTypes.find(c => c.academic_year === form.academic_year && c.id === e.target.value)
                        if (ct) setForm(f => ({ ...f, subject: ct.name, exam_system: ct.exam_system }))
                      }}
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                    >
                      <option value="">Select class</option>
                      {classTypes.filter(c => c.academic_year === form.academic_year).map(ct => <option key={ct.id} value={ct.id}>{ct.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Day</Label>
                    <select value={form.day_of_week} onChange={e => setForm(f => ({ ...f, day_of_week: Number(e.target.value) }))} className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm">
                      {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Class Type</Label>
                    <select value={form.class_type} onChange={e => setForm(f => ({ ...f, class_type: e.target.value }))} className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm">
                      {CLASS_TYPES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Start Time</Label>
                    <Input type="time" value={form.start_time} onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label>End Time</Label>
                    <Input type="time" value={form.end_time} onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Effective From</Label>
                  <Input type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={form.effective_from} onChange={e => setForm(f => ({ ...f, effective_from: e.target.value }))} />
                </div>
              </div>
              <DialogFooter>
                {editSchedule && (
                  <Button variant="destructive" onClick={() => setDeleteConfirm(true)} className="mr-auto">
                    Cancel Forever
                  </Button>
                )}
                <Button variant="outline" onClick={() => setDialogOpen(false)}>Close</Button>
                <Button className="bg-blue-600 hover:bg-blue-700" onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving...' : 'Save'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

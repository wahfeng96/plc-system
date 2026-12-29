'use client'

import { useAcademicYear } from '@/lib/academic-year-context'

import { academicYears } from '@/lib/academic-year'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/lib/auth-context'
import { Button } from '@/components/ui/button'
import { LogOut } from 'lucide-react'

export function DashboardHeader() {
  const { year, setYear } = useAcademicYear()
  const { role } = useAuth()
  const router = useRouter()
  const supabase = createClient()

  async function handleLogout() {
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  return (
    <header className="min-h-16 border-b bg-white flex flex-wrap gap-x-3 items-center justify-between px-4 py-2 md:px-6">
      <div className="flex items-center gap-2 md:hidden">
        <Image src="/plc-logo.jpg" alt="PLC Logo" width={36} height={36} className="shrink-0 object-contain" />
        <h2 className="text-lg font-semibold text-blue-600">PLC System</h2>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        Academic Year
        <select value={year} onChange={e => setYear(Number(e.target.value))} className="h-9 rounded border bg-white px-2">
          {academicYears().map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <span className="text-sm text-gray-500 capitalize">{role}</span>
        <Button variant="ghost" size="sm" onClick={handleLogout}>
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    </header>
  )
}

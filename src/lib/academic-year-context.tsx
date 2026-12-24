'use client'

import { createContext, useContext, useState } from 'react'
import { currentAcademicYear } from './academic-year'

const YearContext = createContext<{ year: number; setYear: (year: number) => void } | null>(null)

export function AcademicYearProvider({ children }: { children: React.ReactNode }) {
  const [year, setYear] = useState(currentAcademicYear)
  return <YearContext.Provider value={{ year, setYear }}>{children}</YearContext.Provider>
}

export function useAcademicYear() {
  const value = useContext(YearContext)
  if (!value) throw new Error('AcademicYearProvider is required')
  return value
}

export function AcademicYearContent({ children }: { children: React.ReactNode }) {
  const { year } = useAcademicYear()
  return <main key={year} className="p-4 md:p-6 pb-20 md:pb-6">{children}</main>
}

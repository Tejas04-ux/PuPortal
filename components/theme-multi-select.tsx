'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

interface ThemeMultiSelectProps {
  options: readonly string[]
  selected: string[]
  onChange: (next: string[]) => void
  placeholder?: string
}

export function ThemeMultiSelect({
  options,
  selected,
  onChange,
  placeholder = 'Select themes...',
}: ThemeMultiSelectProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [open])

  const toggleOption = (theme: string) => {
    onChange(
      selected.includes(theme)
        ? selected.filter((t) => t !== theme)
        : [...selected, theme]
    )
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="module-form-select w-full flex items-center justify-between text-left"
      >
        <span className={selected.length ? 'text-gray-900 truncate' : 'text-gray-400 truncate'}>
          {selected.length ? selected.join(', ') : placeholder}
        </span>
        <ChevronDown size={15} className="text-gray-500 shrink-0 ml-2" />
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full rounded-md border border-gray-200 bg-white shadow-lg max-h-56 overflow-y-auto p-1">
          {options.map((theme) => {
            const checked = selected.includes(theme)
            return (
              <label
                key={theme}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium text-gray-800 hover:bg-gray-100 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleOption(theme)}
                />
                <span>{theme}</span>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}

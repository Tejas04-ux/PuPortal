import type { KeyboardEvent } from 'react'
import type { RecordDetail } from './accreditation-api'

export function blockNonDigitKeyDown(event: KeyboardEvent<HTMLInputElement>, allowDecimal = false) {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (['e', 'E', '+', '-'].includes(event.key) || (!allowDecimal && event.key === '.')) {
    event.preventDefault()
    return
  }
  if (event.key.length === 1 && !/^\d$/.test(event.key) && !(allowDecimal && event.key === '.')) {
    event.preventDefault()
  }
}

export function sanitizeDigitsOnly(value: string): string {
  return value.replace(/\D/g, '')
}

export const CLUB_THEMES = ['Technical', 'Cultural', 'Sports', 'Social'] as const
export const EVENT_THEMES = [
  'IPR',
  'Entrepreneurship',
  'Skill Development',
  'Cultural',
  'Sports',
  'Social',
  'Other',
] as const

export type SponsoredEventItem = {
  company_name: string
  amount: number | string
}

export type OutreachActivityItem = {
  title: string
  type: string
  date?: string
  participants?: number | string
  description?: string
}

export type SpeakerPerformerItem = {
  name: string
  designation?: string
  organisation?: string
}

export function splitNames(value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return []
  return value
    .replaceAll(';', ',')
    .replaceAll('\n', ',')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

export function parseJsonArray<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? (parsed as T[]) : []
    } catch {
      return []
    }
  }
  return []
}

export function extractSpeakerNames(speakersPerformers: unknown): string[] {
  const names: string[] = []
  const items = Array.isArray(speakersPerformers)
    ? speakersPerformers
    : typeof speakersPerformers === 'string' && speakersPerformers.trim().startsWith('[')
    ? parseJsonArray(speakersPerformers)
    : speakersPerformers

  if (Array.isArray(items)) {
    items.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>
        const raw = record.name ?? record.Name
        if (typeof raw === 'string' && raw.trim()) {
          names.push(raw.trim())
        } else if (Object.keys(record).length > 0) {
          names.push(`__speaker_${idx}`)
        }
      } else if (typeof item === 'string' && item.trim()) {
        names.push(item.trim())
      }
    })
  } else if (items && typeof items === 'object') {
    const record = items as Record<string, unknown>
    const raw = record.name ?? record.Name
    if (typeof raw === 'string' && raw.trim()) {
      names.push(raw.trim())
    } else if (Object.keys(record).length > 0) {
      names.push('__speaker_0')
    }
  } else if (typeof items === 'string') {
    names.push(...splitNames(items))
  }
  return names
}

/**
 * Auto-derive Number of Resource Persons (Speaker/Organiser) for a 17 Events record
 * using its Speakers / Performers, Coordinator / Convener, matching 07 Clubs organisers,
 * and matching 10 Faculty Interaction with Outside World (Resource Person) records.
 */
export function computeResourcePersonsCount(
  eventDetails: Record<string, unknown>,
  allRecords: RecordDetail[] = []
): number {
  const seen = new Set<string>()
  const addName = (name: string) => {
    const norm = name.trim().toLowerCase()
    if (norm) seen.add(norm)
  }

  for (const name of extractSpeakerNames(eventDetails.speakers_performers)) {
    addName(name)
  }
  for (const name of splitNames(eventDetails.coordinator_convener)) {
    addName(name)
  }

  const clubName =
    typeof eventDetails.organising_club_committee === 'string'
      ? eventDetails.organising_club_committee.trim().toLowerCase()
      : ''

  if (clubName) {
    for (const rec of allRecords) {
      if (rec.type_id !== 7) continue
      const recClubName =
        typeof rec.details?.club_name === 'string'
          ? rec.details.club_name.trim().toLowerCase()
          : ''
      if (recClubName && recClubName === clubName) {
        for (const name of splitNames(rec.details?.faculty_coordinator)) addName(name)
        for (const name of splitNames(rec.details?.student_leader ?? rec.details?.lead_student)) {
          addName(name)
        }
      }
    }
  }

  const eventTitle =
    typeof eventDetails.event_title === 'string'
      ? eventDetails.event_title.trim().toLowerCase()
      : ''

  for (const rec of allRecords) {
    if (rec.type_id !== 10) continue
    if (rec.details?.interaction_type !== 'Resource Person') continue
    const recTitle =
      typeof rec.details?.title === 'string' ? rec.details.title.trim().toLowerCase() : ''
    if (eventTitle && recTitle === eventTitle) {
      for (const name of splitNames(rec.details?.faculty_name)) addName(name)
    }
  }

  return seen.size
}

export function getClubActivitiesAndAnalysis(
  clubDetails: Record<string, unknown>,
  allRecords: RecordDetail[]
) {
  const clubName =
    typeof clubDetails.club_name === 'string' ? clubDetails.club_name.trim().toLowerCase() : ''

  const fetchedEvents = clubName
    ? allRecords.filter((rec) => {
        if (rec.type_id !== 17) return false
        const orgClub =
          typeof rec.details?.organising_club_committee === 'string'
            ? rec.details.organising_club_committee.trim().toLowerCase()
            : ''
        return orgClub === clubName
      })
    : []

  const outreachActivities = parseJsonArray<OutreachActivityItem>(
    clubDetails.outreach_extension_activities
  )

  const analysis: Record<string, number> = {}
  for (const ev of fetchedEvents) {
    const kind =
      typeof ev.details?.type === 'string' && ev.details.type.trim()
        ? ev.details.type.trim()
        : 'Other'
    analysis[kind] = (analysis[kind] || 0) + 1
  }
  for (const item of outreachActivities) {
    const kind =
      item && typeof item === 'object' && typeof item.type === 'string' && item.type.trim()
        ? item.type.trim()
        : 'Outreach'
    analysis[kind] = (analysis[kind] || 0) + 1
  }

  return {
    fetchedEvents,
    outreachActivities,
    analysis,
    totalActivities: fetchedEvents.length + outreachActivities.length,
  }
}

export function formatDetailValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  if (typeof val === 'boolean') return val ? 'Yes' : 'No'
  if (Array.isArray(val)) {
    if (val.length === 0) return '—'
    return val
      .map((item) => {
        if (item && typeof item === 'object') {
          const entries = Object.entries(item as Record<string, unknown>)
            .filter(([, v]) => v !== undefined && v !== null && v !== '')
            .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
          return entries.join(', ')
        }
        return String(item)
      })
      .join(' | ')
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
    return entries.length ? entries.join(', ') : '—'
  }
  return String(val)
}

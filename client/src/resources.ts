// Shared labels for the resource library (values match the database CHECK constraint and enums).
export const TIME_BANDS = [
  ['under_5', 'Under 5 min'],
  ['5_to_15', '5 to 15 min'],
  ['over_15', 'Over 15 min'],
] as const
export const LEVELS = [
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
] as const
export const CATEGORIES = [
  ['breathing', 'Breathing'],
  ['mindfulness', 'Mindfulness'],
  ['movement', 'Movement'],
  ['audio', 'Audio'],
  ['routine', 'Routine'],
  ['awareness', 'Awareness'],
] as const

export type Resource = {
  resource_id: number
  title: string
  body: string
  time_band: string
  energy_level: string
  sensory_intensity: string
  category: string
  status?: string
  published_at?: string | null
  author_name?: string
  reviewer_name?: string | null
  save_count?: number
  is_saved?: boolean
  saved_at?: string
}

const lookup = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1] ?? v
export const timeLabel = (v: string) => lookup(TIME_BANDS, v)
export const levelLabel = (v: string) => lookup(LEVELS, v)
export const categoryLabel = (v: string) => lookup(CATEGORIES, v)

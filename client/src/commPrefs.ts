// Communication preferences: the values the server stores and the wording shown on screen.
export const CONTACT_LABELS = {
  text_only: 'Text only',
  text_or_voice: 'Text or voice',
  any: 'Any way',
} as const

export const REPLY_LABELS = {
  same_day: 'Same day',
  one_to_two_days: '1 to 2 days',
  within_week: 'Within a week',
} as const

export type Contact = keyof typeof CONTACT_LABELS
export type ReplyTime = keyof typeof REPLY_LABELS

// As saved by PUT /me/communication (note is left out when empty).
export type CommPrefs = { contact: Contact; reply_time: ReplyTime; note?: string }

const has = (labels: object, key: unknown): key is string =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(labels, key)

// Search results carry the stored JSON. Read it defensively: anything missing or unknown is left out,
// so a mentor without preferences just shows no labels.
export function readPrefs(raw: unknown): { contact?: string; reply?: string; note?: string } {
  if (!raw || typeof raw !== 'object') return {}
  const p = raw as Record<string, unknown>
  return {
    contact: has(CONTACT_LABELS, p.contact) ? CONTACT_LABELS[p.contact as Contact] : undefined,
    reply: has(REPLY_LABELS, p.reply_time) ? REPLY_LABELS[p.reply_time as ReplyTime] : undefined,
    note: typeof p.note === 'string' && p.note.trim() ? p.note : undefined,
  }
}

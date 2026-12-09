import { useState } from 'react'
import { categoryLabel, levelLabel, timeLabel, type Resource } from '../resources'
import { Badge, Button } from './ui'

const CATEGORY_TINT: Record<string, string> = {
  breathing: 'from-[#2c6b6f]/15',
  mindfulness: 'from-[#6b7fb0]/15',
  movement: 'from-[#5f8f63]/15',
  audio: 'from-[#8a6fa8]/15',
  routine: 'from-[#b08a4a]/15',
  awareness: 'from-[#a3372f]/10',
}

// One resource in the library. The text is folded to three lines until opened.
export default function ResourceCard({ r, onToggleSave, busy, footer }: {
  r: Resource
  onToggleSave?: () => void
  busy?: boolean
  footer?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <article className={`glass flex flex-col rounded-2xl bg-gradient-to-br ${CATEGORY_TINT[r.category] ?? ''} to-transparent p-5`}>
      <p className="text-xs font-medium uppercase tracking-wide text-accent">{categoryLabel(r.category)}</p>
      <h3 className="mt-1 text-lg font-semibold leading-snug">{r.title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Badge>{timeLabel(r.time_band)}</Badge>
        <Badge>Energy: {levelLabel(r.energy_level)}</Badge>
        <Badge>Sensory: {levelLabel(r.sensory_intensity)}</Badge>
      </div>
      <p className={`mt-3 flex-1 text-sm text-ink/85 ${open ? '' : 'line-clamp-3'}`}>{r.body}</p>
      {r.body.length > 140 && (
        <button className="mt-1 self-start text-sm text-accent underline-offset-4 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
      {(onToggleSave || footer) && (
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/70 pt-3">
          <span className="text-xs text-muted">
            {r.author_name ? `By ${r.author_name}` : ''}
            {typeof r.save_count === 'number' ? ` · saved by ${r.save_count}` : ''}
          </span>
          {footer ?? (
            <Button variant={r.is_saved ? 'secondary' : 'primary'} className="px-3 py-1.5 text-sm" disabled={busy} onClick={onToggleSave} aria-pressed={!!r.is_saved}>
              {r.is_saved ? 'Saved ✓' : 'Save'}
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

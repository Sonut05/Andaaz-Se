import { Flame } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function BrandMark({ compact = false }) {
  return (
    <Link
      to="/"
      className="group inline-flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/60 rounded-lg"
      aria-label="Andaaz Se home"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-saffron text-parchment shadow-sm transition-transform duration-200 group-hover:scale-105">
        <Flame className="h-5 w-5" strokeWidth={2} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-serif text-xl font-bold tracking-tight text-ink">
          Andaaz Se
        </span>
        {!compact && (
          <span className="mt-0.5 hidden text-[10px] font-medium uppercase tracking-[0.16em] text-ink-subtle sm:block">
            Heirloom Recipes
          </span>
        )}
      </span>
    </Link>
  )
}

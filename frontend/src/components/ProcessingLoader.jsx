import { CookingPot } from 'lucide-react'
import { useEffect, useState } from 'react'

const PROCESSING_MESSAGES = [
  'Listening to dadi...',
  'Watching her hands...',
  'Understanding her andaaz...',
  'Measuring thoda sa...',
  'Writing down her secret tips...',
]

export default function ProcessingLoader({ intervalMs = 2800 }) {
  const [messageIndex, setMessageIndex] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % PROCESSING_MESSAGES.length)
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])

  return (
    <div className="flex flex-col items-center text-center">
      {/* Animated simmering pot with steam wisps */}
      <div className="relative mb-6 flex h-32 w-32 items-center justify-center">
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-saffron/10 blur-xl"
        />

        {/* Rising steam lines */}
        <svg
          aria-hidden="true"
          viewBox="0 0 80 40"
          className="pointer-events-none absolute -top-3 left-1/2 h-11 w-20 -translate-x-1/2 text-saffron/70"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <path
            d="M22 36 C18 24, 26 16, 22 4"
            className="animate-steam-1"
          />
          <path
            d="M40 36 C36 22, 44 14, 40 2"
            className="animate-steam-2"
          />
          <path
            d="M58 36 C54 24, 62 16, 58 6"
            className="animate-steam-3"
          />
        </svg>

        <div className="animate-gentle-bob relative flex h-24 w-24 items-center justify-center rounded-full border border-saffron/30 bg-saffron-soft text-saffron shadow-[var(--shadow-warm)]">
          <CookingPot className="h-12 w-12" strokeWidth={1.65} />
        </div>
      </div>

      <p
        key={messageIndex}
        aria-live="polite"
        className="animate-fade-up font-serif text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
      >
        {PROCESSING_MESSAGES[messageIndex]}
      </p>

      <div className="mt-5 flex items-center gap-2" aria-hidden="true">
        {PROCESSING_MESSAGES.map((msg, idx) => (
          <span
            key={msg}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              idx === messageIndex ? 'w-7 bg-saffron' : 'w-1.5 bg-cream-border'
            }`}
          />
        ))}
      </div>
    </div>
  )
}

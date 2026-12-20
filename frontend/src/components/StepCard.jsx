import { Clock, Eye, MessageSquareQuote, Play } from 'lucide-react'
import { formatTimestamp } from '../services/videoValidation'

export default function StepCard({
  step,
  isLast = false,
  hasVideo = false,
  onSeekTimestamp,
}) {
  if (!step) return null

  const stepNumber = step.number ?? '•'
  const hasDuration =
    typeof step.duration_minutes === 'number' &&
    Number.isFinite(step.duration_minutes) &&
    step.duration_minutes >= 0
  const hasTimestamp =
    typeof step.timestamp_seconds === 'number' &&
    Number.isFinite(step.timestamp_seconds) &&
    step.timestamp_seconds >= 0
  const timestampText = hasTimestamp
    ? formatTimestamp(step.timestamp_seconds)
    : null
  const canSeek = hasTimestamp && hasVideo && typeof onSeekTimestamp === 'function'

  return (
    <article className="print-avoid-break relative flex gap-4 sm:gap-5">
      {/* Timeline rail */}
      <div className="flex flex-col items-center">
        <div className="z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-parchment bg-saffron font-serif text-sm font-bold text-parchment shadow-sm sm:h-10 sm:w-10 sm:text-base">
          {stepNumber}
        </div>
        {!isLast && (
          <div
            aria-hidden="true"
            className="my-1 w-0.5 flex-1 rounded-full bg-gradient-to-b from-saffron/45 via-cream-border to-cream-border"
          />
        )}
      </div>

      {/* Step content card */}
      <div
        className={`min-w-0 flex-1 rounded-2xl border border-cream-border bg-cream/65 p-4 sm:p-5 ${
          isLast ? '' : 'mb-4'
        }`}
      >
        <p className="text-sm leading-relaxed font-medium text-ink sm:text-base">
          {step.instruction || 'Step instruction unavailable.'}
        </p>

        {(hasDuration || hasTimestamp) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
            {hasDuration && (
              <span className="inline-flex items-center gap-1 rounded-full border border-cream-border bg-parchment px-2.5 py-1 font-medium text-ink-muted">
                <Clock className="h-3.5 w-3.5 text-saffron" />
                {step.duration_minutes} min
              </span>
            )}

            {hasTimestamp &&
              (canSeek ? (
                <>
                  <button
                    type="button"
                    onClick={() => onSeekTimestamp(step.timestamp_seconds)}
                    aria-label={`Jump to ${timestampText} in video for step ${stepNumber}`}
                    className="print:hidden inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-saffron/40 bg-parchment px-2.5 py-1 font-semibold text-saffron-dark transition-colors hover:bg-saffron-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/50"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Watch at {timestampText}
                  </button>
                  <span className="hidden items-center gap-1 rounded-full border border-cream-border bg-parchment px-2.5 py-1 font-medium text-ink-subtle print:inline-flex">
                    At {timestampText}
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-cream-border bg-parchment px-2.5 py-1 font-medium text-ink-subtle">
                  At {timestampText}
                </span>
              ))}
          </div>
        )}

        {step.original_phrase && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-cream-border/80 bg-parchment/85 px-3.5 py-2.5">
            <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
            <p className="font-serif text-xs italic leading-relaxed text-ink-muted sm:text-sm">
              &ldquo;{step.original_phrase}&rdquo;
            </p>
          </div>
        )}

        {step.visual_cue && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-cardamom/20 bg-cardamom-soft/75 px-3.5 py-2.5">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-cardamom" />
            <div className="text-xs leading-relaxed sm:text-sm">
              <span className="font-semibold text-cardamom">Visual cue: </span>
              <span className="text-ink-muted">{step.visual_cue}</span>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

import { CheckCircle2, Clock, Eye, Play, Sparkles } from 'lucide-react'
import {
  formatConfidenceLabel,
  formatEstimationLabel,
  formatIngredientQuantity,
  isEstimatedIngredient,
} from '../services/recipeUtils'
import { formatTimestamp } from '../services/videoValidation'

const METHOD_META = {
  stated: {
    icon: CheckCircle2,
    badgeClass: 'bg-cardamom-soft text-cardamom border-cardamom/25',
  },
  seen_in_video: {
    icon: Eye,
    badgeClass: 'bg-saffron-soft text-saffron-dark border-saffron/30',
  },
  inferred: {
    icon: Sparkles,
    badgeClass: 'bg-sand text-ink-muted border-gold/40',
  },
}

const CONFIDENCE_STYLES = {
  high: {
    pill: 'bg-cardamom-soft text-cardamom border-cardamom/20',
    dot: 'bg-cardamom',
  },
  medium: {
    pill: 'bg-saffron-soft text-saffron-dark border-saffron/25',
    dot: 'bg-saffron',
  },
  low: {
    pill: 'bg-terracotta-soft text-terracotta border-terracotta/25',
    dot: 'bg-terracotta',
  },
}

export default function IngredientItem({
  ingredient,
  originalServings = null,
  currentServings = null,
  hasVideo = false,
  onSeekTimestamp,
}) {
  if (!ingredient) return null

  const estimated = isEstimatedIngredient(ingredient)
  const quantityText = formatIngredientQuantity(
    ingredient,
    originalServings,
    currentServings,
  )
  const isScaled =
    typeof ingredient.quantity_value === 'number' &&
    typeof originalServings === 'number' &&
    typeof currentServings === 'number' &&
    originalServings > 0 &&
    currentServings !== originalServings
  const originalQuantityText = isScaled
    ? formatIngredientQuantity(ingredient, originalServings, originalServings)
    : null

  const method = ingredient.estimation_method
  const methodLabel = formatEstimationLabel(method)
  const methodMeta = METHOD_META[method] || METHOD_META.inferred
  const MethodIcon = methodMeta.icon

  const confidence = ingredient.confidence
  const confidenceLabel = formatConfidenceLabel(confidence)
  const confidenceMeta =
    CONFIDENCE_STYLES[confidence] || CONFIDENCE_STYLES.medium

  const hasTimestamp =
    typeof ingredient.timestamp_seconds === 'number' &&
    Number.isFinite(ingredient.timestamp_seconds) &&
    ingredient.timestamp_seconds >= 0
  const timestampText = hasTimestamp
    ? formatTimestamp(ingredient.timestamp_seconds)
    : null
  const canSeek = hasTimestamp && hasVideo && typeof onSeekTimestamp === 'function'

  return (
    <li
      className={`print-avoid-break rounded-2xl border p-4 transition-colors ${
        estimated
          ? 'border-dashed border-gold/60 border-l-4 border-l-saffron bg-cream/80'
          : 'border-cream-border border-l-4 border-l-cardamom bg-parchment/90'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-ink sm:text-base">
              {ingredient.name || 'Unnamed ingredient'}
            </p>
            {estimated && (
              <span className="rounded-full bg-saffron-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-saffron-dark">
                Estimated
              </span>
            )}
          </div>

          {ingredient.original_phrase && (
            <p className="mt-1 font-serif text-xs italic leading-relaxed text-ink-muted sm:text-sm">
              &ldquo;{ingredient.original_phrase}&rdquo;
            </p>
          )}
        </div>

        <div className="shrink-0 text-right">
          <span
            className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
              estimated
                ? 'border border-saffron/30 bg-saffron-soft text-saffron-dark'
                : 'border border-cream-border bg-sand text-ink'
            }`}
          >
            {quantityText}
          </span>
          {originalQuantityText && (
            <p className="mt-1 text-[10px] text-ink-subtle">
              orig. {originalQuantityText}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-medium">
        {methodLabel && (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${methodMeta.badgeClass}`}
          >
            <MethodIcon className="h-3 w-3" />
            {methodLabel}
          </span>
        )}

        {confidenceLabel && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${confidenceMeta.pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${confidenceMeta.dot}`} />
            {confidenceLabel} confidence
          </span>
        )}

        {hasTimestamp &&
          (canSeek ? (
            <>
              <button
                type="button"
                onClick={() => onSeekTimestamp(ingredient.timestamp_seconds)}
                aria-label={`Jump to ${timestampText} in video for ${ingredient.name || 'ingredient'}`}
                className="print:hidden inline-flex cursor-pointer items-center gap-1 rounded-full border border-saffron/40 bg-parchment px-2.5 py-0.5 text-saffron-dark transition-colors hover:bg-saffron-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/50"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                {timestampText}
              </button>
              <span className="hidden items-center gap-1 rounded-full border border-cream-border bg-parchment px-2.5 py-0.5 text-ink-subtle print:inline-flex">
                <Clock className="h-3 w-3" />
                {timestampText}
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-cream-border bg-parchment px-2.5 py-0.5 text-ink-subtle">
              <Clock className="h-3 w-3" />
              {timestampText}
            </span>
          ))}
      </div>
    </li>
  )
}

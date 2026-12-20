import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Clock,
  Copy,
  Eye,
  Flame,
  HeartHandshake,
  Info,
  Languages,
  Loader2,
  MessageSquareQuote,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Share2,
  Sparkles,
  Timer,
  Users,
  UtensilsCrossed,
  Zap,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  QUANTITY_DISCLAIMER,
  formatRecipeAsText,
  getSafeServings,
  getTotalTimeMinutes,
} from '../services/recipeUtils'
import Button from './Button'
import IngredientItem from './IngredientItem'
import StepCard from './StepCard'

const MIN_SERVINGS = 1
const MAX_SERVINGS = 50

function StatPill({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-cream-border bg-cream/80 px-3.5 py-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-saffron-soft text-saffron-dark">
        <Icon className="h-4 w-4" strokeWidth={1.85} />
      </div>
      <div className="text-left leading-tight">
        <p className="text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
          {label}
        </p>
        <p className="text-sm font-semibold text-ink">{value}</p>
      </div>
    </div>
  )
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  // Fallback for older or non-secure browser contexts
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(textarea)
  if (!ok) {
    throw new Error('Copy command failed')
  }
}

/**
 * Reusable, props-driven recipe dashboard.
 * Accepts live API or demo data via `recipe` prop — never hardcodes recipe content.
 */
export default function RecipeView({
  recipe = null,
  isDemo = false,
  source = null,
  cacheHit = false,
  shareId = null,
  isSaved = false,
  saveStatus = 'idle',
  saveError = '',
  onSaveToCookbook,
  modeHint = null,
  videoUrl = null,
  onBack,
  onUploadAnother,
}) {
  const videoRef = useRef(null)
  const copyTimerRef = useRef(null)
  const shareTimerRef = useRef(null)

  const originalServings = getSafeServings(recipe)
  const [servingsState, setServingsState] = useState({
    recipeRef: recipe,
    value: originalServings,
  })
  const [copyStatus, setCopyStatus] = useState('idle') // idle | copied | error
  const [shareStatus, setShareStatus] = useState('idle') // idle | copied | error

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current)
      }
      if (shareTimerRef.current) {
        window.clearTimeout(shareTimerRef.current)
      }
    }
  }, [])

  // Keep serving count tied to the active recipe without mutating props or using effects
  const currentServings =
    servingsState.recipeRef === recipe &&
    typeof servingsState.value === 'number'
      ? servingsState.value
      : originalServings

  const updateServings = (nextValue) => {
    const clamped = Math.max(MIN_SERVINGS, Math.min(MAX_SERVINGS, nextValue))
    setServingsState({ recipeRef: recipe, value: clamped })
  }

  const handleSeekTimestamp = (seconds) => {
    if (!videoRef.current || !Number.isFinite(seconds) || seconds < 0) return
    videoRef.current.currentTime = seconds
    videoRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    videoRef.current.play?.().catch(() => {
      // Autoplay may be blocked; seeking still completes cleanly.
    })
  }

  const handleCopyRecipe = async () => {
    if (!recipe) return
    const text = formatRecipeAsText(recipe, currentServings)
    if (copyTimerRef.current) {
      window.clearTimeout(copyTimerRef.current)
    }

    try {
      await copyTextToClipboard(text)
      setCopyStatus('copied')
      copyTimerRef.current = window.setTimeout(() => {
        setCopyStatus('idle')
      }, 2400)
    } catch {
      setCopyStatus('error')
      copyTimerRef.current = window.setTimeout(() => {
        setCopyStatus('idle')
      }, 3000)
    }
  }

  const handlePrintRecipe = () => {
    window.print()
  }

  const handleShareLink = async () => {
    if (!shareId) return
    const shareUrl = `${window.location.origin}/recipe/${shareId}`
    if (shareTimerRef.current) {
      window.clearTimeout(shareTimerRef.current)
    }
    try {
      await copyTextToClipboard(shareUrl)
      setShareStatus('copied')
      shareTimerRef.current = window.setTimeout(() => {
        setShareStatus('idle')
      }, 2400)
    } catch {
      setShareStatus('error')
      shareTimerRef.current = window.setTimeout(() => {
        setShareStatus('idle')
      }, 3000)
    }
  }

  if (!recipe) {
    return (
      <div className="animate-fade-up space-y-6">
        <div className="rounded-3xl border border-cream-border bg-parchment p-6 shadow-[var(--shadow-warm)] sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-saffron/30 bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron-dark">
              <UtensilsCrossed className="h-3.5 w-3.5" />
              {modeHint === 'demo'
                ? 'Demo Mode Shell — Ready to load from GET /api/demo-recipe'
                : 'Recipe Display Shell'}
            </span>
            {onBack && (
              <Button variant="ghost" size="sm" onClick={onBack}>
                <ArrowLeft className="h-4 w-4" />
                Back Home
              </Button>
            )}
          </div>

          <div className="mt-5 space-y-2">
            <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
              Recipe Title Appears Here
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
              {modeHint === 'demo'
                ? 'Load the Gajar Ka Halwa demo recipe from the backend using Try Demo Recipe on the homepage.'
                : 'This reusable dashboard renders any validated Recipe JSON returned by the Andaaz Se backend via props, with serving scaling, timeline steps, copy, and print support.'}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatPill icon={Clock} label="Prep Time" value="— min" />
            <StatPill icon={Flame} label="Cook Time" value="— min" />
            <StatPill icon={Timer} label="Total Time" value="— min" />
            <StatPill icon={Users} label="Servings" value="—" />
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rounded-3xl border border-cream-border bg-parchment p-6 shadow-[var(--shadow-warm-sm)] lg:col-span-5">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Ingredients
            </h2>
            <p className="mt-1 text-xs text-ink-subtle">
              Scalable quantities, stated vs. estimated badges, confidence &amp;
              original Hinglish phrase
            </p>

            <div className="mt-4 space-y-3">
              {[1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="rounded-2xl border border-dashed border-cream-border bg-cream/60 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="h-3.5 w-32 rounded-full bg-sand" />
                    <span className="h-5 w-16 rounded-full bg-sand" />
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5 text-xs text-ink-subtle">
                    <MessageSquareQuote className="h-3.5 w-3.5 text-gold" />
                    <span>Original Hindi / Hinglish phrase placeholder</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-3xl border border-cream-border bg-parchment p-6 shadow-[var(--shadow-warm-sm)] lg:col-span-7">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Cooking Steps
            </h2>
            <p className="mt-1 text-xs text-ink-subtle">
              Timeline steps with durations, timestamps, Hindi terms &amp; visual cues
            </p>

            <div className="mt-4 space-y-3">
              {[1, 2].map((num) => (
                <div
                  key={num}
                  className="flex gap-4 rounded-2xl border border-dashed border-cream-border bg-cream/60 p-4"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-saffron-soft font-serif text-sm font-bold text-saffron-dark">
                    {num}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="h-3.5 w-3/4 rounded-full bg-sand" />
                    <div className="flex items-center gap-2 rounded-xl border border-cream-border/80 bg-parchment/80 px-3 py-2 text-xs text-ink-subtle">
                      <MessageSquareQuote className="h-3.5 w-3.5 shrink-0 text-gold" />
                      <span>Original Hindi / Hinglish cue placeholder</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-cardamom/20 bg-cardamom-soft/60 px-3 py-2 text-xs text-cardamom">
                      <Eye className="h-3.5 w-3.5 shrink-0" />
                      <span>Visual / sensory cue placeholder</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="rounded-3xl border border-gold/30 bg-sand/65 p-6 shadow-[var(--shadow-warm-sm)] sm:p-7">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-parchment text-gold shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Dadi&apos;s Special Tips
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            Practical home-cooking tips extracted from the video (such as flame
            control, texture checks, and seasoning instincts) will render here
            once a recipe is passed into{' '}
            <code className="rounded bg-parchment px-1.5 py-0.5 text-xs">
              RecipeView
            </code>
            .
          </p>
        </section>

        <p className="text-center text-xs text-ink-subtle">
          {QUANTITY_DISCLAIMER}
        </p>
      </div>
    )
  }

  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : []
  const steps = Array.isArray(recipe.steps) ? recipe.steps : []
  const tips = Array.isArray(recipe.dadi_tips)
    ? recipe.dadi_tips.filter((tip) => typeof tip === 'string' && tip.trim())
    : []

  const totalTime = getTotalTimeMinutes(recipe)
  const hasVideo = Boolean(videoUrl)
  const prepValue =
    typeof recipe.prep_time_minutes === 'number'
      ? `${recipe.prep_time_minutes} min`
      : '—'
  const cookValue =
    typeof recipe.cook_time_minutes === 'number'
      ? `${recipe.cook_time_minutes} min`
      : '—'
  const totalValue = totalTime !== null ? `${totalTime} min` : '—'
  const servingsValue =
    currentServings !== null ? `${currentServings}` : '—'
  const isScaled =
    originalServings !== null &&
    currentServings !== null &&
    currentServings !== originalServings

  return (
    <div className="animate-fade-up space-y-6">
      {/* Header summary card */}
      <section className="print-reset-card print-avoid-break rounded-3xl border border-cream-border bg-parchment p-6 shadow-[var(--shadow-warm)] sm:p-9">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isDemo ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-saffron/30 bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron-dark">
                <Sparkles className="h-3.5 w-3.5" />
                Demo Recipe
              </span>
            ) : cacheHit || source === 'cache' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-sand px-3 py-1 text-xs font-semibold text-ink">
                <Zap className="h-3.5 w-3.5 text-gold" />
                Cached Result (Instant)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-cardamom/25 bg-cardamom-soft px-3 py-1 text-xs font-semibold text-cardamom">
                <Sparkles className="h-3.5 w-3.5" />
                AI-Extracted Recipe
              </span>
            )}
            {recipe.language_detected && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-cream px-3 py-1 text-xs font-medium text-ink-muted">
                <Languages className="h-3.5 w-3.5 text-saffron" />
                {recipe.language_detected}
              </span>
            )}
          </div>

          <div className="print:hidden flex flex-wrap items-center gap-2">
            {shareId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleShareLink}
                aria-label="Copy shareable recipe link"
              >
                {shareStatus === 'copied' ? (
                  <>
                    <Check className="h-4 w-4 text-cardamom" />
                    Link Copied!
                  </>
                ) : (
                  <>
                    <Share2 className="h-4 w-4" />
                    Share Link
                  </>
                )}
              </Button>
            )}

            {onSaveToCookbook && !isSaved && (
              <Button
                variant="primary"
                size="sm"
                disabled={saveStatus === 'saving'}
                onClick={onSaveToCookbook}
                aria-label="Save recipe to your cookbook"
              >
                {saveStatus === 'saving' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Bookmark className="h-4 w-4" />
                )}
                {saveStatus === 'saving' ? 'Saving...' : 'Save to Cookbook'}
              </Button>
            )}

            {isSaved && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-cardamom/25 bg-cardamom-soft px-3 py-1.5 text-xs font-semibold text-cardamom">
                <BookmarkCheck className="h-3.5 w-3.5" />
                Saved
              </span>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={handleCopyRecipe}
              aria-label="Copy recipe to clipboard"
            >
              {copyStatus === 'copied' ? (
                <>
                  <Check className="h-4 w-4 text-cardamom" />
                  Copied!
                </>
              ) : copyStatus === 'error' ? (
                <>
                  <AlertCircle className="h-4 w-4 text-terracotta" />
                  Copy Failed
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copy Recipe
                </>
              )}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handlePrintRecipe}
              aria-label="Print recipe or save as PDF"
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>

            {onBack && (
              <Button variant="ghost" size="sm" onClick={onBack}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            )}
            {onUploadAnother && (
              <Button variant="outline" size="sm" onClick={onUploadAnother}>
                New Video
              </Button>
            )}
          </div>
        </div>

        <h1 className="mt-4 font-serif text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          {recipe.title || 'Untitled Recipe'}
        </h1>

        {saveError && (
          <p
            role="alert"
            className="print:hidden mt-2 text-xs font-medium text-terracotta"
          >
            {saveError}
          </p>
        )}

        {recipe.description && (
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-muted sm:text-base">
            {recipe.description}
          </p>
        )}

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatPill icon={Clock} label="Prep Time" value={prepValue} />
          <StatPill icon={Flame} label="Cook Time" value={cookValue} />
          <StatPill icon={Timer} label="Total Time" value={totalValue} />
          <StatPill icon={Users} label="Servings" value={servingsValue} />
        </div>
      </section>

      {/* Optional video player for clickable timestamp seeking */}
      {hasVideo && (
        <section className="print:hidden overflow-hidden rounded-3xl border border-cream-border bg-parchment shadow-[var(--shadow-warm-sm)]">
          <div className="flex items-center justify-between border-b border-cream-border px-5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Reference Video
            </p>
            <p className="text-xs text-ink-subtle">
              Click any timestamp below to jump right to that moment
            </p>
          </div>
          <div className="bg-[#2A1D14]">
            <video
              ref={videoRef}
              src={videoUrl}
              controls
              playsInline
              className="aspect-video w-full object-contain"
            />
          </div>
        </section>
      )}

      {/* Quantity disclaimer banner */}
      <div
        role="note"
        className="print-reset-card print-avoid-break flex items-start gap-2.5 rounded-2xl border border-gold/35 bg-sand/65 px-4 py-3 text-xs leading-relaxed text-ink-muted sm:text-sm"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
        <p>{QUANTITY_DISCLAIMER}</p>
      </div>

      {/* Ingredients + Cooking Steps */}
      <div className="grid gap-6 print:block print:space-y-6 lg:grid-cols-12">
        <section className="print-reset-card rounded-3xl border border-cream-border bg-parchment p-5 shadow-[var(--shadow-warm-sm)] sm:p-6 lg:col-span-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-ink">
                Ingredients
              </h2>
              <p className="mt-0.5 text-xs text-ink-subtle">
                {ingredients.length} items
                {isScaled ? ` · Scaled from ${originalServings} to ${currentServings}` : ''}
              </p>
            </div>

            {/* Interactive serving size scaler */}
            {originalServings !== null && (
              <div className="print:hidden flex items-center gap-1.5 rounded-full border border-cream-border bg-cream p-1">
                <button
                  type="button"
                  onClick={() => updateServings(currentServings - 1)}
                  disabled={currentServings <= MIN_SERVINGS}
                  aria-label="Decrease servings"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-parchment text-ink transition-colors hover:bg-saffron-soft hover:text-saffron-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/60 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span
                  aria-live="polite"
                  className="min-w-[4.5rem] px-1 text-center text-xs font-semibold text-ink"
                >
                  {currentServings} {currentServings === 1 ? 'serving' : 'servings'}
                </span>
                <button
                  type="button"
                  onClick={() => updateServings(currentServings + 1)}
                  disabled={currentServings >= MAX_SERVINGS}
                  aria-label="Increase servings"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-parchment text-ink transition-colors hover:bg-saffron-soft hover:text-saffron-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/60 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                {isScaled && (
                  <button
                    type="button"
                    onClick={() => updateServings(originalServings)}
                    aria-label="Reset servings to original amount"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-sand hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron/60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Visual legend distinguishing stated vs. estimated */}
          {ingredients.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-subtle">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-1 rounded-full bg-cardamom" />
                Solid border = Stated
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-1 rounded-full bg-saffron" />
                Dashed border = Estimated
              </span>
            </div>
          )}

          {ingredients.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {ingredients.map((ingredient, index) => (
                <IngredientItem
                  key={`${ingredient?.name || 'item'}-${index}`}
                  ingredient={ingredient}
                  originalServings={originalServings}
                  currentServings={currentServings}
                  hasVideo={hasVideo}
                  onSeekTimestamp={handleSeekTimestamp}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-2xl border border-dashed border-cream-border bg-cream/60 p-4 text-sm text-ink-subtle">
              No ingredients were listed for this recipe.
            </p>
          )}
        </section>

        <section className="print-reset-card rounded-3xl border border-cream-border bg-parchment p-5 shadow-[var(--shadow-warm-sm)] sm:p-6 lg:col-span-7">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Cooking Steps
            </h2>
            <span className="text-xs font-medium text-ink-subtle">
              {steps.length} {steps.length === 1 ? 'step' : 'steps'}
            </span>
          </div>

          {steps.length > 0 ? (
            <div className="mt-5">
              {steps.map((step, index) => (
                <StepCard
                  key={`${step?.number ?? index}-${index}`}
                  step={step}
                  isLast={index === steps.length - 1}
                  hasVideo={hasVideo}
                  onSeekTimestamp={handleSeekTimestamp}
                />
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-2xl border border-dashed border-cream-border bg-cream/60 p-4 text-sm text-ink-subtle">
              No cooking steps were listed for this recipe.
            </p>
          )}
        </section>
      </div>

      {/* Dadi's Special Tips */}
      <section className="print-reset-card print-avoid-break rounded-3xl border border-gold/35 bg-gradient-to-br from-sand/85 via-saffron-soft/45 to-parchment p-6 shadow-[var(--shadow-warm-sm)] sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-parchment text-saffron shadow-sm">
            <HeartHandshake className="h-5 w-5" strokeWidth={1.85} />
          </div>
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Dadi&apos;s Special Tips
            </h2>
            <p className="text-xs text-ink-subtle">
              Small kitchen secrets that make all the difference
            </p>
          </div>
        </div>

        {tips.length > 0 ? (
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {tips.map((tip, index) => (
              <li
                key={index}
                className="print-avoid-break flex items-start gap-3 rounded-2xl border border-cream-border bg-parchment/90 p-4 text-sm leading-relaxed text-ink-muted"
              >
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-2xl border border-dashed border-cream-border bg-parchment/70 p-4 text-sm text-ink-subtle">
            No extra kitchen tips were noted for this recipe.
          </p>
        )}
      </section>
    </div>
  )
}

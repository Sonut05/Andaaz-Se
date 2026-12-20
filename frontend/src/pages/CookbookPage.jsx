import {
  BookHeart,
  Check,
  Clock,
  Languages,
  Loader2,
  LogIn,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import { useAuth } from '../context/AuthContext'
import { deleteSavedRecipe, fetchMyRecipes } from '../services/api'

const SOURCE_BADGES = {
  gemini: {
    label: 'AI-Extracted',
    className: 'bg-cardamom-soft text-cardamom border-cardamom/25',
  },
  cache: {
    label: 'Cached',
    className: 'bg-sand text-ink-muted border-gold/40',
  },
  demo: {
    label: 'Demo',
    className: 'bg-saffron-soft text-saffron-dark border-saffron/30',
  },
}

export default function CookbookPage() {
  const navigate = useNavigate()
  const { user, isAuthenticated, isLoading: authLoading } = useAuth()

  const [recipes, setRecipes] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [copiedId, setCopiedId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)

  useEffect(() => {
    if (!isAuthenticated) return undefined

    const controller = new AbortController()
    let active = true

    queueMicrotask(() => {
      if (active) setLoading(true)
    })

    fetchMyRecipes(controller.signal)
      .then((list) => {
        if (!active) return
        setRecipes(list)
        setError('')
        setLoading(false)
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return
        setError(err?.message || 'Could not load your cookbook.')
        setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [isAuthenticated])

  const handleCopyShareLink = async (shareId) => {
    const shareUrl = `${window.location.origin}/recipe/${shareId}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopiedId(shareId)
      window.setTimeout(() => setCopiedId((prev) => (prev === shareId ? null : prev)), 2000)
    } catch {
      // Fallback ignored; user can still open link directly.
    }
  }

  const handleDelete = async (shareId) => {
    setDeletingId(shareId)
    try {
      await deleteSavedRecipe(shareId)
      setRecipes((prev) => prev.filter((item) => item.share_id !== shareId))
    } catch (err) {
      setError(err?.message || 'Could not remove recipe.')
    } finally {
      setDeletingId(null)
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 items-center justify-center px-4 py-16">
        <Loader2 className="h-8 w-8 animate-spin text-saffron" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-14 sm:px-6">
        <section className="animate-fade-up w-full rounded-3xl border border-cream-border bg-parchment p-8 text-center shadow-[var(--shadow-warm)] sm:p-10">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-saffron-soft text-saffron-dark">
            <BookHeart className="h-7 w-7" />
          </div>
          <h1 className="font-serif text-3xl font-bold text-ink">
            Your Family Cookbook
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-muted sm:text-base">
            Sign in or create a free account to save every extracted recipe,
            revisit your cooking history, and share recipe links with family.
          </p>
          <div className="mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/login', { state: { from: '/cookbook' } })}
            >
              <LogIn className="h-4 w-4" />
              Sign In / Create Account
            </Button>
            <Button variant="outline" size="md" onClick={() => navigate('/')}>
              <Upload className="h-4 w-4" />
              Upload Video
            </Button>
          </div>
        </section>
      </div>
    )
  }

  const normalizedQuery = query.trim().toLowerCase()
  const filteredRecipes = normalizedQuery
    ? recipes.filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedQuery) ||
          item.language_detected.toLowerCase().includes(normalizedQuery),
      )
    : recipes

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-saffron/30 bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron-dark">
            <BookHeart className="h-3.5 w-3.5" />
            {user?.name}&apos;s Cookbook
          </span>
          <h1 className="mt-3 font-serif text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Saved Recipes &amp; History
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every video you analyze while signed in is saved here with a shareable link.
          </p>
        </div>

        <Button variant="primary" size="md" onClick={() => navigate('/')}>
          <Upload className="h-4 w-4" />
          New Video
        </Button>
      </div>

      {/* Search */}
      {recipes.length > 0 && (
        <div className="relative mt-6 max-w-md">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved recipes or language..."
            aria-label="Search saved recipes"
            className="w-full rounded-full border border-cream-border bg-parchment py-2.5 pl-11 pr-4 text-sm text-ink placeholder:text-ink-subtle focus:border-saffron focus:outline-none focus:ring-2 focus:ring-saffron/30"
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-2xl border border-terracotta/25 bg-terracotta-soft px-4 py-3 text-sm text-terracotta"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-saffron" />
          <p className="mt-3 text-sm text-ink-muted">Loading your saved recipes...</p>
        </div>
      ) : filteredRecipes.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-cream-border bg-parchment/80 px-6 py-14 text-center">
          <Sparkles className="mx-auto h-9 w-9 text-saffron/70" />
          <h2 className="mt-3 font-serif text-2xl font-semibold text-ink">
            {recipes.length === 0
              ? 'Your cookbook is waiting for its first recipe'
              : 'No recipes match your search'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted">
            {recipes.length === 0
              ? 'Upload a cooking video while signed in or save the Gajar Ka Halwa demo recipe to start building your collection.'
              : 'Try clearing the search box to see all saved recipes.'}
          </p>
          {recipes.length === 0 && (
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="primary" size="md" onClick={() => navigate('/')}>
                Upload a Video
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={() => navigate('/recipe?mode=demo')}
              >
                Open Demo Recipe
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredRecipes.map((item) => {
            const badge = SOURCE_BADGES[item.source] || SOURCE_BADGES.gemini
            const totalTime =
              (item.prep_time_minutes || 0) + (item.cook_time_minutes || 0)
            const dateLabel = new Date(item.created_at).toLocaleDateString(
              undefined,
              { month: 'short', day: 'numeric', year: 'numeric' },
            )

            return (
              <article
                key={item.share_id}
                className="flex flex-col justify-between rounded-3xl border border-cream-border bg-parchment p-5 shadow-[var(--shadow-warm-sm)] transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[11px] text-ink-subtle">{dateLabel}</span>
                  </div>

                  <Link
                    to={`/recipe/${item.share_id}`}
                    className="mt-3 block font-serif text-xl font-semibold text-ink transition-colors hover:text-saffron-dark"
                  >
                    {item.title}
                  </Link>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1">
                      <Clock className="h-3.5 w-3.5 text-saffron" />
                      {totalTime} min
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1">
                      <Users className="h-3.5 w-3.5 text-saffron" />
                      {item.servings}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1">
                      <Languages className="h-3.5 w-3.5 text-saffron" />
                      {item.language_detected}
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-cream-border/80 pt-3.5">
                  <Link
                    to={`/recipe/${item.share_id}`}
                    className="text-xs font-semibold text-saffron-dark hover:underline"
                  >
                    Open Recipe →
                  </Link>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopyShareLink(item.share_id)}
                      aria-label={`Copy share link for ${item.title}`}
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sand hover:text-ink"
                    >
                      {copiedId === item.share_id ? (
                        <Check className="h-4 w-4 text-cardamom" />
                      ) : (
                        <Share2 className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === item.share_id}
                      onClick={() => handleDelete(item.share_id)}
                      aria-label={`Delete ${item.title}`}
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-terracotta-soft hover:text-terracotta disabled:opacity-50"
                    >
                      {deletingId === item.share_id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

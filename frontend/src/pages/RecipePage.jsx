import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import ErrorStateCard from '../components/ErrorStateCard'
import RecipeView from '../components/RecipeView'
import { useAuth } from '../context/AuthContext'
import {
  fetchDemoRecipe,
  fetchSharedRecipe,
  saveRecipeToCookbook,
} from '../services/api'

/**
 * Hosts the reusable props-driven RecipeView dashboard.
 * Supports:
 * - Router state (fresh upload / cache hit / demo navigation)
 * - Shareable links (/recipe/:shareId loaded from database)
 * - Direct demo visits (/recipe?mode=demo loaded from GET /api/demo-recipe)
 */
export default function RecipePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { shareId: urlShareId } = useParams()
  const [searchParams] = useSearchParams()
  const { isAuthenticated } = useAuth()

  const stateRecipe = location.state?.recipe || null
  const stateIsDemo = Boolean(location.state?.isDemo)
  const stateSource = location.state?.source || (stateIsDemo ? 'demo' : 'gemini')
  const stateCacheHit = Boolean(location.state?.cacheHit)
  const stateShareId = location.state?.shareId || urlShareId || null
  const videoFile = location.state?.videoFile || null
  const stateVideoUrl = location.state?.videoUrl || null
  const modeHint = searchParams.get('mode')

  const [fetchAttempt, setFetchAttempt] = useState(0)
  const [loadedState, setLoadedState] = useState({
    loading: !stateRecipe && (Boolean(urlShareId) || modeHint === 'demo'),
    recipe: null,
    isDemo: false,
    source: null,
    cacheHit: false,
    shareId: null,
    isOwner: false,
    error: null,
  })
  const [saveState, setSaveState] = useState({ status: 'idle', error: '' }) // idle | saving | saved | error
  const [savedShareId, setSavedShareId] = useState(null)
  const [blobPreview, setBlobPreview] = useState({ file: null, url: null })

  // StrictMode-safe local video preview URL lifecycle for real uploaded/recorded files
  useEffect(() => {
    if (!videoFile) return undefined

    const url = URL.createObjectURL(videoFile)
    let active = true
    queueMicrotask(() => {
      if (active) {
        setBlobPreview({ file: videoFile, url })
      }
    })

    return () => {
      active = false
      URL.revokeObjectURL(url)
    }
  }, [videoFile])

  // Load shared recipe (/recipe/:shareId) OR demo recipe (/recipe?mode=demo) when no router state
  useEffect(() => {
    if (stateRecipe) return undefined
    if (!urlShareId && modeHint !== 'demo') return undefined

    const controller = new AbortController()
    let active = true

    const promise = urlShareId
      ? fetchSharedRecipe(urlShareId, controller.signal).then((detail) => ({
          recipe: detail.recipe,
          isDemo: detail.source === 'demo',
          source: detail.source,
          cacheHit: detail.source === 'cache',
          shareId: detail.share_id,
          isOwner: Boolean(detail.is_owner),
        }))
      : fetchDemoRecipe(controller.signal).then((result) => ({
          recipe: result.recipe,
          isDemo: result.isDemo,
          source: result.source,
          cacheHit: false,
          shareId: null,
          isOwner: false,
        }))

    promise
      .then((payload) => {
        if (!active) return
        setLoadedState({
          loading: false,
          ...payload,
          error: null,
        })
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return
        setLoadedState({
          loading: false,
          recipe: null,
          isDemo: false,
          source: null,
          cacheHit: false,
          shareId: null,
          isOwner: false,
          error: {
            type:
              err?.errorType ||
              (urlShareId ? 'not_found' : 'demo_unavailable'),
            message: err?.message,
          },
        })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [stateRecipe, urlShareId, modeHint, fetchAttempt])

  const activeRecipe = stateRecipe || loadedState.recipe
  const activeIsDemo = stateRecipe ? stateIsDemo : loadedState.isDemo
  const activeSource = stateRecipe ? stateSource : loadedState.source
  const activeCacheHit = stateRecipe ? stateCacheHit : loadedState.cacheHit
  const activeShareId = savedShareId || (stateRecipe ? stateShareId : loadedState.shareId)
  const isOwner = Boolean(loadedState.isOwner || savedShareId)

  const handleRetryLoad = () => {
    setLoadedState({
      loading: true,
      recipe: null,
      isDemo: false,
      source: null,
      cacheHit: false,
      shareId: null,
      isOwner: false,
      error: null,
    })
    setFetchAttempt((prev) => prev + 1)
  }

  const handleSaveToCookbook = async () => {
    if (!activeRecipe) return
    if (!isAuthenticated) {
      navigate('/login', {
        state: { from: location.pathname + location.search },
      })
      return
    }
    setSaveState({ status: 'saving', error: '' })
    try {
      const saved = await saveRecipeToCookbook({
        recipe: activeRecipe,
        source: activeIsDemo ? 'demo' : activeSource || 'gemini',
      })
      setSavedShareId(saved.share_id)
      setSaveState({ status: 'saved', error: '' })
      navigate(`/recipe/${saved.share_id}`, {
        replace: true,
        state: {
          recipe: activeRecipe,
          isDemo: activeIsDemo,
          source: saved.source,
          cacheHit: activeCacheHit,
          shareId: saved.share_id,
          videoFile,
        },
      })
    } catch (err) {
      setSaveState({
        status: 'error',
        error: err?.message || 'Could not save recipe.',
      })
    }
  }

  const shouldShowLoading =
    !stateRecipe &&
    (Boolean(urlShareId) || modeHint === 'demo') &&
    !loadedState.recipe &&
    !loadedState.error

  if (shouldShowLoading || (!stateRecipe && loadedState.loading)) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <Loader2 className="h-9 w-9 animate-spin text-saffron" />
        <p className="mt-4 font-serif text-xl font-semibold text-ink">
          {urlShareId ? 'Opening shared recipe...' : 'Loading demo recipe...'}
        </p>
      </div>
    )
  }

  if (!stateRecipe && loadedState.error) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <ErrorStateCard
          type={loadedState.error.type}
          message={loadedState.error.message}
          onRetry={urlShareId ? () => navigate('/') : handleRetryLoad}
          showDemoAction={loadedState.error.type !== 'demo_unavailable'}
        />
      </div>
    )
  }

  const resolvedBlobUrl =
    videoFile && blobPreview.file === videoFile ? blobPreview.url : null
  const activeVideoUrl = stateRecipe ? resolvedBlobUrl || stateVideoUrl : null

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 print:max-w-none print:px-0 print:py-0 sm:px-6 sm:py-12">
      <RecipeView
        recipe={activeRecipe}
        isDemo={activeIsDemo}
        source={activeSource}
        cacheHit={activeCacheHit}
        shareId={activeShareId}
        isSaved={isOwner || saveState.status === 'saved'}
        saveStatus={saveState.status}
        saveError={saveState.error}
        onSaveToCookbook={handleSaveToCookbook}
        videoUrl={activeVideoUrl}
        modeHint={modeHint}
        onBack={() => navigate('/')}
        onUploadAnother={() => navigate('/')}
      />
    </div>
  )
}

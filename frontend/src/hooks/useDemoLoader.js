import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchDemoRecipe } from '../services/api'

/**
 * Loads the cached demo recipe from GET /api/demo-recipe (never calls Gemini).
 * Navigates to /recipe on success, or /error on failure without hardcoded fallbacks.
 */
export function useDemoLoader() {
  const navigate = useNavigate()
  const [isLoadingDemo, setIsLoadingDemo] = useState(false)

  const loadDemo = useCallback(async () => {
    if (isLoadingDemo) return
    setIsLoadingDemo(true)

    try {
      const result = await fetchDemoRecipe()
      navigate('/recipe', {
        state: {
          recipe: result.recipe,
          isDemo: result.isDemo,
          source: result.source,
          videoFile: null,
        },
      })
    } catch (err) {
      navigate('/error', {
        state: {
          type: err?.errorType || 'demo_unavailable',
          message: err?.message,
          retryTo: '/recipe?mode=demo',
        },
      })
    } finally {
      setIsLoadingDemo(false)
    }
  }, [isLoadingDemo, navigate])

  return { isLoadingDemo, loadDemo }
}

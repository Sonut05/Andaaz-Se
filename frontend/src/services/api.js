/**
 * Backend API client for Andaaz Se.
 * Uses VITE_API_URL (default: http://localhost:8000).
 * Never stores or exposes Gemini API credentials.
 */

const DEFAULT_API_URL = 'http://localhost:8000'
const AUTH_TOKEN_KEY = 'andaaz_auth_token'
const HEALTH_TIMEOUT_MS = 10_000
const DEMO_TIMEOUT_MS = 15_000
const DEFAULT_API_TIMEOUT_MS = 15_000
const UPLOAD_TIMEOUT_MS = 180_000 // 3 min (covers upload + Gemini 120s poll + retries)

export function getApiBaseUrl() {
  const raw =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
    DEFAULT_API_URL
  return String(raw).trim().replace(/\/+$/, '')
}

export const API_BASE_URL = getApiBaseUrl()

export function getStoredToken() {
  try {
    return globalThis.localStorage?.getItem(AUTH_TOKEN_KEY) || null
  } catch {
    return null
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      globalThis.localStorage?.setItem(AUTH_TOKEN_KEY, token)
    } else {
      globalThis.localStorage?.removeItem(AUTH_TOKEN_KEY)
    }
  } catch {
    // Ignore storage errors (private mode / Node test env).
  }
}

export function clearStoredToken() {
  setStoredToken(null)
}

function buildAuthHeaders(tokenOverride) {
  const token = tokenOverride !== undefined ? tokenOverride : getStoredToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}

export class ApiError extends Error {
  constructor(message, { status = 0, errorType = 'processing_failed', cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ApiError'
    this.status = status
    this.errorType = errorType
  }
}

export function isValidRecipePayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  if (typeof data.title !== 'string' || !data.title.trim()) return false
  if (typeof data.servings !== 'number' || !Number.isFinite(data.servings) || data.servings < 1) {
    return false
  }
  if (!Array.isArray(data.ingredients) || !Array.isArray(data.steps)) return false
  if (data.dadi_tips !== undefined && !Array.isArray(data.dadi_tips)) return false
  return true
}

function mapHttpErrorType(status, detail = '', isDemo = false) {
  const lower = String(detail).toLowerCase()

  if (isDemo) return 'demo_unavailable'
  if (status === 400 && lower.includes('empty')) return 'empty_upload'
  if (status === 401) return 'auth_error'
  if (status === 413) return 'file_too_large'
  if (status === 415) return 'unsupported_format'
  if (status === 429) return 'rate_limit'
  if (status === 504) return 'timeout'
  if (
    status === 503 &&
    (lower.includes('gemini_api_key') || lower.includes('gemini_model'))
  ) {
    return 'config_error'
  }
  if (status === 503) return 'backend_unavailable'
  return 'processing_failed'
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_API_TIMEOUT_MS) {
  const controller = new AbortController()
  const externalSignal = options.signal
  let timedOut = false

  const onExternalAbort = () => controller.abort(externalSignal.reason)
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        'The request timed out while waiting for the server. Please try again.',
        { status: 504, errorType: 'timeout', cause: err },
      )
    }
    if (err?.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      'Unable to connect to the Andaaz Se backend server. Please confirm it is running.',
      { status: 0, errorType: 'backend_unavailable', cause: err },
    )
  } finally {
    globalThis.clearTimeout(timer)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

async function readJsonSafely(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

export async function checkBackendHealth(signal, timeoutMs = HEALTH_TIMEOUT_MS) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/health`,
    { method: 'GET', signal },
    timeoutMs,
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data) {
    throw new ApiError(data?.detail || 'Backend health check failed.', {
      status: response.status,
      errorType: 'backend_unavailable',
    })
  }
  return data
}

export async function fetchDemoRecipe(signal, timeoutMs = DEMO_TIMEOUT_MS) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/demo-recipe`,
    { method: 'GET', signal },
    timeoutMs,
  )
  const data = await readJsonSafely(response)

  if (!response.ok) {
    const detail = data?.detail || 'Unable to load the demo recipe right now.'
    throw new ApiError(detail, {
      status: response.status,
      errorType: mapHttpErrorType(response.status, detail, true),
    })
  }

  if (!isValidRecipePayload(data)) {
    throw new ApiError(
      'The demo recipe response did not match the expected recipe format.',
      { status: 502, errorType: 'demo_unavailable' },
    )
  }

  const recipeSourceHeader = (response.headers.get('X-Recipe-Source') || '')
    .trim()
    .toLowerCase()
  const demoModeHeader = (response.headers.get('X-Demo-Mode') || '')
    .trim()
    .toLowerCase()

  return {
    recipe: data,
    isDemo: demoModeHeader === 'true' || recipeSourceHeader === 'demo',
    source: recipeSourceHeader || 'demo',
    cacheHit: false,
    shareId: null,
  }
}

/**
 * Uploads a video file to POST /api/process-video using FormData field 'file'.
 * Never sets multipart Content-Type manually and never falls back to demo data.
 */
export async function uploadVideoForRecipe(
  file,
  signal,
  timeoutMs = UPLOAD_TIMEOUT_MS,
) {
  if (!file) {
    throw new ApiError('Please select a video file to process.', {
      status: 400,
      errorType: 'empty_upload',
    })
  }

  const formData = new FormData()
  formData.append('file', file)

  const authHeaders = buildAuthHeaders()
  const fetchOptions = {
    method: 'POST',
    body: formData,
    signal,
  }
  if (Object.keys(authHeaders).length > 0) {
    fetchOptions.headers = authHeaders
  }

  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/process-video`,
    fetchOptions,
    timeoutMs,
  )

  const data = await readJsonSafely(response)

  if (!response.ok) {
    const detail =
      data?.detail || 'We could not turn this video into a recipe. Please try again.'
    throw new ApiError(detail, {
      status: response.status,
      errorType: mapHttpErrorType(response.status, detail, false),
    })
  }

  if (!isValidRecipePayload(data)) {
    throw new ApiError(
      'The server returned an unexpected recipe format. Please try again.',
      { status: 502, errorType: 'invalid_response' },
    )
  }

  const sourceHeader = (response.headers.get('X-Recipe-Source') || '')
    .trim()
    .toLowerCase()
  const cacheHitHeader = (response.headers.get('X-Cache-Hit') || '')
    .trim()
    .toLowerCase()
  const shareId = (response.headers.get('X-Share-Id') || '').trim() || null

  return {
    recipe: data,
    isDemo: false,
    source: sourceHeader || 'gemini',
    cacheHit: cacheHitHeader === 'true',
    shareId,
  }
}

// ---------------------------------------------------------------------------
// Auth & User Accounts
// ---------------------------------------------------------------------------

export async function registerUser({ name, email, password }, signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/auth/register`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data?.access_token) {
    throw new ApiError(data?.detail || 'Could not create account.', {
      status: response.status,
      errorType: response.status === 409 ? 'processing_failed' : 'auth_error',
    })
  }
  return data
}

export async function loginUser({ email, password }, signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/auth/login`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data?.access_token) {
    throw new ApiError(data?.detail || 'Invalid email or password.', {
      status: response.status,
      errorType: 'auth_error',
    })
  }
  return data
}

export async function fetchCurrentUser(token, signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/auth/me`,
    {
      method: 'GET',
      headers: buildAuthHeaders(token),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data) {
    throw new ApiError(data?.detail || 'Session expired.', {
      status: response.status,
      errorType: 'auth_error',
    })
  }
  return data
}

// ---------------------------------------------------------------------------
// Personal Cookbook / History & Shareable Links
// ---------------------------------------------------------------------------

export async function fetchMyRecipes(signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/recipes`,
    {
      method: 'GET',
      headers: buildAuthHeaders(),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !Array.isArray(data)) {
    throw new ApiError(data?.detail || 'Could not load your cookbook.', {
      status: response.status,
      errorType: response.status === 401 ? 'auth_error' : 'processing_failed',
    })
  }
  return data
}

export async function saveRecipeToCookbook(
  { recipe, source = 'gemini', videoHash = null },
  signal,
) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/recipes`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(),
      },
      body: JSON.stringify({ recipe, source, video_hash: videoHash }),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data?.share_id) {
    throw new ApiError(data?.detail || 'Could not save recipe to your cookbook.', {
      status: response.status,
      errorType: response.status === 401 ? 'auth_error' : 'processing_failed',
    })
  }
  return data
}

export async function fetchSharedRecipe(shareId, signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/recipes/${encodeURIComponent(shareId)}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok || !data?.recipe) {
    throw new ApiError(data?.detail || 'Shared recipe not found.', {
      status: response.status,
      errorType: response.status === 404 ? 'not_found' : 'processing_failed',
    })
  }
  return data
}

export async function deleteSavedRecipe(shareId, signal) {
  const response = await fetchWithTimeout(
    `${getApiBaseUrl()}/api/recipes/${encodeURIComponent(shareId)}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders(),
      signal,
    },
  )
  const data = await readJsonSafely(response)
  if (!response.ok) {
    throw new ApiError(data?.detail || 'Could not delete recipe.', {
      status: response.status,
      errorType: response.status === 401 ? 'auth_error' : 'processing_failed',
    })
  }
  return data
}

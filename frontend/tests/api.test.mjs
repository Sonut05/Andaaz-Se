import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  ApiError,
  checkBackendHealth,
  deleteSavedRecipe,
  fetchDemoRecipe,
  fetchMyRecipes,
  fetchSharedRecipe,
  isValidRecipePayload,
  loginUser,
  registerUser,
  saveRecipeToCookbook,
  uploadVideoForRecipe,
} from '../src/services/api.js'

const originalFetch = globalThis.fetch

const VALID_RECIPE = {
  title: 'Test Dal Tadka',
  description: 'Simple home-style lentil dish.',
  servings: 4,
  prep_time_minutes: 10,
  cook_time_minutes: 20,
  language_detected: 'Hinglish',
  ingredients: [
    {
      name: 'Toor dal',
      quantity_value: 1,
      unit: 'cup',
      original_phrase: 'Ek katori dal',
      estimation_method: 'stated',
      confidence: 'high',
      timestamp_seconds: 5,
    },
  ],
  steps: [
    {
      number: 1,
      instruction: 'Boil dal until soft.',
      duration_minutes: 15,
      visual_cue: 'Dal mashes easily',
      original_phrase: 'Dal pakao',
      timestamp_seconds: 10,
    },
  ],
  dadi_tips: ['Soak for 15 minutes first.'],
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('Andaaz Se API client', () => {
  it('connects to /api/health', async () => {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/api\/health$/)
      return new Response(JSON.stringify({ status: 'ok', gemini_configured: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const result = await checkBackendHealth()
    assert.equal(result.status, 'ok')
  })

  it('maps network failure on /api/health to backend_unavailable', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    await assert.rejects(
      () => checkBackendHealth(),
      (err) => err instanceof ApiError && err.errorType === 'backend_unavailable',
    )
  })

  it('fetches demo recipe and detects demo headers', async () => {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/api\/demo-recipe$/)
      return new Response(JSON.stringify(VALID_RECIPE), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Recipe-Source': 'demo',
          'X-Demo-Mode': 'true',
        },
      })
    }
    const result = await fetchDemoRecipe()
    assert.equal(result.isDemo, true)
    assert.equal(result.source, 'demo')
    assert.equal(result.recipe.title, 'Test Dal Tadka')
  })

  it('rejects demo failure without returning hardcoded recipe data', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: 'Demo recipe cache file was not found.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    await assert.rejects(
      () => fetchDemoRecipe(),
      (err) =>
        err instanceof ApiError &&
        err.errorType === 'demo_unavailable' &&
        err.status === 404,
    )
  })

  it('rejects invalid demo recipe payload', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ title: 'Broken' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    await assert.rejects(
      () => fetchDemoRecipe(),
      (err) => err instanceof ApiError && err.errorType === 'demo_unavailable',
    )
  })

  it('uploads real video File via FormData field "file" without manual Content-Type', async () => {
    let capturedOptions = null
    let capturedUrl = null
    globalThis.fetch = async (url, options) => {
      capturedUrl = String(url)
      capturedOptions = options
      return new Response(JSON.stringify(VALID_RECIPE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const file = new File([new Uint8Array([1, 2, 3, 4])], 'dadi.mp4', {
      type: 'video/mp4',
    })
    const result = await uploadVideoForRecipe(file)

    assert.match(capturedUrl, /\/api\/process-video$/)
    assert.equal(capturedOptions.method, 'POST')
    assert.ok(capturedOptions.body instanceof FormData)
    assert.equal(capturedOptions.body.get('file').name, 'dadi.mp4')
    assert.equal(capturedOptions.headers, undefined)
    assert.equal(result.isDemo, false)
    assert.equal(result.source, 'gemini')
    assert.equal(result.recipe.title, 'Test Dal Tadka')
  })

  it('uploads a recorded Blob converted to File cleanly', async () => {
    const blob = new Blob([new Uint8Array([9, 8, 7])], { type: 'video/webm' })
    const recordedFile = new File([blob], 'dadi-recording.webm', {
      type: 'video/webm',
    })

    let uploadedEntry = null
    globalThis.fetch = async (_url, options) => {
      uploadedEntry = options.body.get('file')
      return new Response(JSON.stringify(VALID_RECIPE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const result = await uploadVideoForRecipe(recordedFile)
    assert.equal(uploadedEntry.name, 'dadi-recording.webm')
    assert.equal(uploadedEntry.type, 'video/webm')
    assert.equal(result.isDemo, false)
  })

  it('maps Gemini and upload HTTP errors cleanly without loading demo data', async () => {
    const cases = [
      [401, 'Gemini authentication failed.', 'auth_error'],
      [413, 'Uploaded video exceeds 100 MB.', 'file_too_large'],
      [415, 'Unsupported video format.', 'unsupported_format'],
      [429, 'Gemini API rate limit reached.', 'rate_limit'],
      [503, 'GEMINI_API_KEY is not configured.', 'config_error'],
      [504, 'Video processing timed out.', 'timeout'],
      [500, 'Unexpected error.', 'processing_failed'],
    ]

    const file = new File([new Uint8Array([1])], 'clip.mp4', { type: 'video/mp4' })
    for (const [status, detail, expectedType] of cases) {
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ detail }), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      await assert.rejects(
        () => uploadVideoForRecipe(file),
        (err) =>
          err instanceof ApiError &&
          err.status === status &&
          err.errorType === expectedType &&
          !('recipe' in err),
      )
    }
  })

  it('handles missing file and invalid recipe JSON on upload', async () => {
    await assert.rejects(
      () => uploadVideoForRecipe(null),
      (err) => err instanceof ApiError && err.errorType === 'empty_upload',
    )

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    const file = new File([new Uint8Array([1])], 'clip.mp4', { type: 'video/mp4' })
    await assert.rejects(
      () => uploadVideoForRecipe(file),
      (err) => err instanceof ApiError && err.errorType === 'invalid_response',
    )
  })

  it('enforces timeout on slow requests', async () => {
    globalThis.fetch = async (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    const file = new File([new Uint8Array([1])], 'clip.mp4', { type: 'video/mp4' })
    await assert.rejects(
      () => uploadVideoForRecipe(file, undefined, 25),
      (err) => err instanceof ApiError && err.errorType === 'timeout',
    )
  })

  it('validates Recipe JSON shape strictly', () => {
    assert.equal(isValidRecipePayload(VALID_RECIPE), true)
    assert.equal(isValidRecipePayload(null), false)
    assert.equal(isValidRecipePayload({ title: '', servings: 2, ingredients: [], steps: [] }), false)
    assert.equal(isValidRecipePayload({ title: 'X', servings: 0, ingredients: [], steps: [] }), false)
  })

  it('detects cache hit and share ID headers from /api/process-video', async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify(VALID_RECIPE), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Recipe-Source': 'cache',
          'X-Cache-Hit': 'true',
          'X-Share-Id': 'abc123xy',
        },
      })

    const file = new File([new Uint8Array([1, 2])], 'cached.mp4', { type: 'video/mp4' })
    const result = await uploadVideoForRecipe(file)
    assert.equal(result.cacheHit, true)
    assert.equal(result.source, 'cache')
    assert.equal(result.shareId, 'abc123xy')
  })

  it('supports auth, cookbook save/list/delete, and shared recipe fetch', async () => {
    globalThis.fetch = async (url, options) => {
      const u = String(url)
      if (u.endsWith('/api/auth/register') || u.endsWith('/api/auth/login')) {
        return new Response(
          JSON.stringify({
            access_token: 'jwt-token-123',
            token_type: 'bearer',
            user: { id: 1, name: 'Asha', email: 'asha@example.com', created_at: '2026-12-20T00:00:00Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (u.endsWith('/api/recipes') && options.method === 'POST') {
        return new Response(
          JSON.stringify({
            share_id: 'abcd1234',
            title: VALID_RECIPE.title,
            language_detected: 'Hinglish',
            servings: 4,
            prep_time_minutes: 10,
            cook_time_minutes: 20,
            source: 'gemini',
            created_at: '2026-12-20T00:00:00Z',
            is_owner: true,
            recipe: VALID_RECIPE,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (u.endsWith('/api/recipes') && options.method === 'GET') {
        return new Response(
          JSON.stringify([{ share_id: 'abcd1234', title: VALID_RECIPE.title }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (u.endsWith('/api/recipes/abcd1234') && options.method === 'GET') {
        return new Response(
          JSON.stringify({
            share_id: 'abcd1234',
            source: 'gemini',
            is_owner: false,
            recipe: VALID_RECIPE,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (u.endsWith('/api/recipes/abcd1234') && options.method === 'DELETE') {
        return new Response(JSON.stringify({ detail: 'Deleted.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('Not Found', { status: 404 })
    }

    const reg = await registerUser({ name: 'Asha', email: 'asha@example.com', password: 'secret' })
    assert.equal(reg.access_token, 'jwt-token-123')
    const login = await loginUser({ email: 'asha@example.com', password: 'secret' })
    assert.equal(login.user.email, 'asha@example.com')

    const saved = await saveRecipeToCookbook({ recipe: VALID_RECIPE })
    assert.equal(saved.share_id, 'abcd1234')
    const list = await fetchMyRecipes()
    assert.equal(list.length, 1)
    const shared = await fetchSharedRecipe('abcd1234')
    assert.equal(shared.recipe.title, VALID_RECIPE.title)
    const deleted = await deleteSavedRecipe('abcd1234')
    assert.equal(deleted.detail, 'Deleted.')
  })
})

/**
 * Centralized user-friendly copy for all Andaaz Se error states.
 */

export const ERROR_TYPES = {
  unsupported_format: {
    title: 'That video format is not supported',
    message:
      'Please choose a video saved as MP4, MOV, or WEBM so we can listen to dadi clearly.',
    tip: 'If your video is in another format like AVI or MKV, converting it to MP4 usually takes just a few seconds.',
    primaryActionLabel: 'Choose Another Video',
    retryTo: '/',
  },
  file_too_large: {
    title: 'This video is a little too large',
    message:
      'Andaaz Se supports videos up to 100 MB. Try trimming the clip or lowering the export resolution.',
    tip: 'Short, focused clips of the key cooking steps work best and process much faster.',
    primaryActionLabel: 'Upload Smaller Video',
    retryTo: '/',
  },
  empty_upload: {
    title: 'We could not read that video file',
    message:
      'The selected file looks empty or incomplete. Please check the file and try uploading it again.',
    tip: 'Make sure the video plays properly on your device before selecting it.',
    primaryActionLabel: 'Try Uploading Again',
    retryTo: '/',
  },
  permission_denied: {
    title: 'Camera or microphone access was blocked',
    message:
      'To record dadi directly in your browser, please allow camera and microphone permissions in your browser settings.',
    tip: 'Look for the camera icon near your browser address bar, switch permissions to Allow, then retry — or upload an existing video instead.',
    primaryActionLabel: 'Retry Camera Access',
    retryTo: '/record',
  },
  auth_error: {
    title: 'Gemini API authentication failed',
    message:
      'The backend could not authenticate with Google Gemini. Please verify GEMINI_API_KEY in backend/.env.',
    tip: 'After updating backend/.env, restart uvicorn so the backend picks up the new key.',
    primaryActionLabel: 'Retry',
    retryTo: '/',
  },
  config_error: {
    title: 'Gemini is not configured on the server yet',
    message:
      'The backend is missing GEMINI_API_KEY or GEMINI_MODEL in backend/.env.',
    tip: 'Set both values in backend/.env and restart uvicorn, or explore the Demo Recipe separately.',
    primaryActionLabel: 'Retry',
    retryTo: '/',
  },
  rate_limit: {
    title: 'Gemini rate limit reached',
    message:
      'Too many requests were sent to Google Gemini in a short window. Please pause briefly and try again.',
    tip: 'Waiting a minute usually clears temporary rate limits. Your video was not replaced with demo data.',
    primaryActionLabel: 'Retry Processing',
    retryTo: '/',
  },
  timeout: {
    title: 'Video processing took too long',
    message:
      'Waiting for the server or Gemini timed out. Please try a shorter video or retry in a moment.',
    tip: 'Short, clear clips under a few minutes tend to finish much faster.',
    primaryActionLabel: 'Retry Processing',
    retryTo: '/',
  },
  invalid_response: {
    title: 'We received an invalid recipe format',
    message:
      'The response did not match the expected recipe structure. No fake or demo recipe was shown.',
    tip: 'Try uploading the video again so Gemini can re-generate the recipe cleanly.',
    primaryActionLabel: 'Retry Processing',
    retryTo: '/',
  },
  demo_unavailable: {
    title: 'Demo recipe could not be loaded',
    message:
      'We could not fetch the cached demo recipe from the backend right now.',
    tip: 'Ensure the backend server is running and backend/cache/demo_recipe.json contains valid JSON.',
    primaryActionLabel: 'Retry Demo Recipe',
    retryTo: '/recipe?mode=demo',
  },
  processing_failed: {
    title: 'We could not finish turning this video into a recipe',
    message:
      'Something interrupted video processing. No demo recipe was substituted for your video.',
    tip: 'Try again in a moment, make sure the clip has clear audio and lighting, or explore the demo recipe separately.',
    primaryActionLabel: 'Retry Processing',
    retryTo: '/',
  },
  backend_unavailable: {
    title: 'Our kitchen server is unreachable right now',
    message:
      'We could not connect to the Andaaz Se backend API. Please confirm the server is running and try again.',
    tip: 'Run uvicorn main:app --reload inside backend/ and make sure it is listening on port 8000.',
    primaryActionLabel: 'Retry Connection',
    retryTo: '/',
  },
  not_found: {
    title: 'This page is not in our recipe box',
    message:
      'The link you opened does not exist. Head back home to upload a video, record one, or try the demo recipe.',
    tip: null,
    primaryActionLabel: 'Go Home',
    retryTo: '/',
  },
}

export function getErrorConfig(type) {
  return ERROR_TYPES[type] || ERROR_TYPES.processing_failed
}

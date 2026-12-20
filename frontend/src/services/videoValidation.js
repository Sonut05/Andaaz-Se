/**
 * Shared client-side video validation rules matching the Andaaz Se backend API.
 */

export const ALLOWED_EXTENSIONS = ['.mp4', '.mov', '.webm']
export const ALLOWED_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm']
export const MAX_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024 // 100 MB
export const ACCEPT_ATTRIBUTE = '.mp4,.mov,.webm,video/mp4,video/quicktime,video/webm'

export function getFileExtension(filename = '') {
  const index = filename.lastIndexOf('.')
  if (index === -1) return ''
  return filename.slice(index).toLowerCase()
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatTimestamp(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00'
  const rounded = Math.floor(totalSeconds)
  const mins = Math.floor(rounded / 60)
  const secs = rounded % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

/**
 * Validates a File object against supported format, non-empty, and 100 MB rules.
 * Returns { valid: true } or { valid: false, errorType, message }.
 */
export function validateVideoFile(file) {
  if (!file) {
    return {
      valid: false,
      errorType: 'empty_upload',
      message: 'Please select a cooking video file to continue.',
    }
  }

  const extension = getFileExtension(file.name)
  const mime = (file.type || '').split(';')[0].trim().toLowerCase()
  const hasValidExt = ALLOWED_EXTENSIONS.includes(extension)
  const hasValidMime =
    !mime || mime === 'application/octet-stream' || ALLOWED_MIME_TYPES.includes(mime)

  if (!hasValidExt || !hasValidMime) {
    return {
      valid: false,
      errorType: 'unsupported_format',
      message:
        'Unsupported file format. Please choose an MP4, MOV, or WEBM video.',
    }
  }

  if (file.size === 0) {
    return {
      valid: false,
      errorType: 'empty_upload',
      message: 'This file appears to be empty. Please upload a valid video.',
    }
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return {
      valid: false,
      errorType: 'file_too_large',
      message: `This video is ${formatFileSize(file.size)}, which exceeds the 100 MB limit.`,
    }
  }

  return { valid: true }
}

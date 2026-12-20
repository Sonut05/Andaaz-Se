import { formatTimestamp } from './videoValidation.js'

export const QUANTITY_DISCLAIMER =
  'Quantities marked estimated are AI approximations. Adjust to taste.'

export function getSafeServings(recipe) {
  const value = recipe?.servings
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.round(value)
  }
  return null
}

export function getTotalTimeMinutes(recipe) {
  const prep =
    typeof recipe?.prep_time_minutes === 'number' &&
    Number.isFinite(recipe.prep_time_minutes) &&
    recipe.prep_time_minutes >= 0
      ? recipe.prep_time_minutes
      : null
  const cook =
    typeof recipe?.cook_time_minutes === 'number' &&
    Number.isFinite(recipe.cook_time_minutes) &&
    recipe.cook_time_minutes >= 0
      ? recipe.cook_time_minutes
      : null

  if (prep === null && cook === null) return null
  return (prep ?? 0) + (cook ?? 0)
}

/**
 * Scales a numeric quantity without mutating the original recipe object.
 * Formula: scaled = original * (newServings / originalServings)
 */
export function scaleQuantity(quantityValue, originalServings, newServings) {
  if (
    quantityValue === null ||
    quantityValue === undefined ||
    typeof quantityValue !== 'number' ||
    !Number.isFinite(quantityValue)
  ) {
    return null
  }

  if (
    typeof originalServings !== 'number' ||
    !Number.isFinite(originalServings) ||
    originalServings <= 0 ||
    typeof newServings !== 'number' ||
    !Number.isFinite(newServings) ||
    newServings <= 0
  ) {
    return quantityValue
  }

  return quantityValue * (newServings / originalServings)
}

/**
 * Formats a scaled numeric quantity with sensible culinary decimal precision.
 */
export function formatScaledQuantity(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return ''
  }

  const rounded = Math.round(value * 100) / 100
  if (Number.isInteger(rounded)) {
    return String(rounded)
  }

  // Strip trailing zeroes after at most 2 decimals (e.g., 1.50 -> "1.5", 0.75 -> "0.75")
  return rounded.toFixed(2).replace(/\.?0+$/, '')
}

export function isEstimatedIngredient(ingredient) {
  const method = ingredient?.estimation_method
  return method === 'seen_in_video' || method === 'inferred'
}

export function formatIngredientQuantity(
  ingredient,
  originalServings,
  newServings,
) {
  const unit = typeof ingredient?.unit === 'string' ? ingredient.unit.trim() : ''
  const scaled = scaleQuantity(
    ingredient?.quantity_value,
    originalServings,
    newServings,
  )

  if (scaled === null) {
    return unit || 'As needed'
  }

  const formattedNumber = formatScaledQuantity(scaled)
  return unit ? `${formattedNumber} ${unit}` : formattedNumber
}

export function formatEstimationLabel(method) {
  if (method === 'stated') return 'Stated'
  if (method === 'seen_in_video') return 'Seen in video'
  if (method === 'inferred') return 'Inferred'
  return ''
}

export function formatConfidenceLabel(confidence) {
  if (confidence === 'high') return 'High'
  if (confidence === 'medium') return 'Medium'
  if (confidence === 'low') return 'Low'
  return ''
}

/**
 * Formats a full recipe as clean plain text for Clipboard copy.
 */
export function formatRecipeAsText(recipe, currentServings = null) {
  if (!recipe) return ''

  const originalServings = getSafeServings(recipe)
  const effectiveServings =
    typeof currentServings === 'number' && currentServings >= 1
      ? currentServings
      : originalServings
  const totalTime = getTotalTimeMinutes(recipe)

  const lines = []
  lines.push(recipe.title || 'Untitled Recipe')
  if (recipe.description) {
    lines.push(recipe.description)
  }
  lines.push('')

  const meta = []
  if (typeof recipe.prep_time_minutes === 'number') {
    meta.push(`Prep: ${recipe.prep_time_minutes} min`)
  }
  if (typeof recipe.cook_time_minutes === 'number') {
    meta.push(`Cook: ${recipe.cook_time_minutes} min`)
  }
  if (totalTime !== null) {
    meta.push(`Total: ${totalTime} min`)
  }
  if (effectiveServings !== null) {
    meta.push(`Servings: ${effectiveServings}`)
  }
  if (recipe.language_detected) {
    meta.push(`Language: ${recipe.language_detected}`)
  }
  if (meta.length > 0) {
    lines.push(meta.join(' | '))
    lines.push('')
  }

  lines.push('INGREDIENTS')
  lines.push('-----------')
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : []
  if (ingredients.length === 0) {
    lines.push('No ingredients listed.')
  } else {
    for (const item of ingredients) {
      const qty = formatIngredientQuantity(
        item,
        originalServings,
        effectiveServings,
      )
      const method = formatEstimationLabel(item?.estimation_method)
      const methodSuffix = method ? ` [${method}]` : ''
      const phrase = item?.original_phrase ? ` ("${item.original_phrase}")` : ''
      lines.push(`- ${item?.name || 'Ingredient'}: ${qty}${methodSuffix}${phrase}`)
    }
  }
  lines.push('')

  lines.push('COOKING STEPS')
  lines.push('-------------')
  const steps = Array.isArray(recipe.steps) ? recipe.steps : []
  if (steps.length === 0) {
    lines.push('No cooking steps listed.')
  } else {
    steps.forEach((step, idx) => {
      const num = step?.number ?? idx + 1
      const duration =
        typeof step?.duration_minutes === 'number'
          ? ` (${step.duration_minutes} min)`
          : ''
      const ts =
        typeof step?.timestamp_seconds === 'number'
          ? ` [${formatTimestamp(step.timestamp_seconds)}]`
          : ''
      lines.push(`${num}. ${step?.instruction || ''}${duration}${ts}`)
      if (step?.visual_cue) {
        lines.push(`   Visual cue: ${step.visual_cue}`)
      }
      if (step?.original_phrase) {
        lines.push(`   Dadi's words: "${step.original_phrase}"`)
      }
    })
  }

  const tips = Array.isArray(recipe.dadi_tips)
    ? recipe.dadi_tips.filter((tip) => typeof tip === 'string' && tip.trim())
    : []
  if (tips.length > 0) {
    lines.push('')
    lines.push("DADI'S SPECIAL TIPS")
    lines.push('-------------------')
    for (const tip of tips) {
      lines.push(`- ${tip}`)
    }
  }

  lines.push('')
  lines.push(QUANTITY_DISCLAIMER)
  return lines.join('\n')
}

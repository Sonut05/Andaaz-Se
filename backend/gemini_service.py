"""Gemini API video understanding service for Andaaz Se."""

import asyncio
import json
import logging
import os
import time
from pathlib import Path
from typing import Any

import httpx
import httpx2
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import ValidationError

from schemas import Recipe

logger = logging.getLogger("andaaz_se.gemini")

MAX_PROCESSING_WAIT_SECONDS: float = 120.0
POLL_INTERVAL_SECONDS: float = 2.0
MAX_GENERATION_ATTEMPTS: int = 2
MAX_TRANSIENT_RETRIES: int = 2
RETRY_BACKOFF_BASE_SECONDS: float = 2.0
TRANSIENT_STATUS_CODES: frozenset[int] = frozenset({500, 502, 503, 504})

PLACEHOLDER_API_KEYS: frozenset[str] = frozenset({"your_gemini_api_key"})
PLACEHOLDER_MODELS: frozenset[str] = frozenset(
    {"your_current_flash_model", "your_fallback_flash_model"}
)

RECIPE_SYSTEM_PROMPT: str = """You are an expert at documenting traditional Indian home cooking.

The video shows an Indian grandmother cooking intuitively and speaking in Hindi or Hinglish.

Your responsibility is to convert her cooking video into a detailed, accurate and beginner-friendly recipe.

IMPORTANT RULES:

1. Understand both spoken instructions and visible cooking actions.

2. Estimate vague quantities such as:
- Thoda sa
- Ek mutthi
- Andaaz se
- Bas itna
- Ek chutki

Use visible evidence such as spoon size, hand movements, containers and ingredient quantities.

3. Preserve the original Hindi or Hinglish phrase for every ingredient.

4. Identify the estimation method:
- stated
- seen_in_video
- inferred

5. Assign confidence honestly:
- high
- medium
- low

6. Never invent false precision.

7. Capture visual and sensory cues:
- Colour changes.
- Texture.
- Consistency.
- Ghee separation.
- Sizzling sounds.
- Aroma when explicitly described.

8. Add accurate timestamps for cooking steps and ingredients.

9. Understand traditional Indian cooking terminology:
- Bhoonna
- Ghee
- Khoya
- Elaichi
- Mutthi
- Chutki

10. Write recipe instructions in simple English while retaining Hindi cooking terms in brackets.

11. Only include ingredients and actions supported by the video.

12. If something cannot be identified, clearly communicate uncertainty.

13. Do not invent visual details that cannot be reliably observed."""

USER_EXTRACTION_PROMPT: str = (
    "Analyze this cooking video carefully and return the complete structured recipe "
    "as valid JSON matching the required schema."
)

RETRY_EXTRACTION_PROMPT: str = (
    "The previous output could not be validated against the required Recipe JSON schema. "
    "Analyze the video again and return strictly valid JSON that matches every required "
    "field and enum value in the schema."
)

_TIMEOUT_EXCEPTIONS: tuple[type[BaseException], ...] = (
    TimeoutError,
    httpx.TimeoutException,
    httpx2.TimeoutException,
)
_NETWORK_EXCEPTIONS: tuple[type[BaseException], ...] = (
    ConnectionError,
    httpx.RequestError,
    httpx2.RequestError,
)


class GeminiServiceError(RuntimeError):
    """Base error with safe HTTP status code and user-friendly message."""

    def __init__(self, user_message: str, status_code: int = 502) -> None:
        super().__init__(user_message)
        self.user_message = user_message
        self.status_code = status_code


class GeminiConfigError(GeminiServiceError):
    """Raised when required Gemini environment variables are missing."""

    def __init__(self, user_message: str) -> None:
        super().__init__(user_message=user_message, status_code=503)


class GeminiAuthError(GeminiServiceError):
    """Raised when Gemini rejects the configured API key."""

    def __init__(
        self,
        user_message: str = (
            "Gemini authentication failed. Please verify GEMINI_API_KEY in backend/.env."
        ),
    ) -> None:
        super().__init__(user_message=user_message, status_code=401)


class GeminiRateLimitError(GeminiServiceError):
    """Raised when Gemini rate limits or quota are exceeded."""

    def __init__(
        self,
        user_message: str = (
            "Gemini API rate limit reached. Please wait a moment and try again."
        ),
    ) -> None:
        super().__init__(user_message=user_message, status_code=429)


class GeminiProcessingError(GeminiServiceError):
    """Raised when Gemini rejects or fails to process the uploaded video."""

    def __init__(self, user_message: str, status_code: int = 422) -> None:
        super().__init__(user_message=user_message, status_code=status_code)


class GeminiTimeoutError(GeminiServiceError):
    """Raised when Gemini file processing or network communication times out."""

    def __init__(
        self,
        user_message: str = (
            "Video processing timed out while waiting for Gemini. Please try a shorter video or retry."
        ),
    ) -> None:
        super().__init__(user_message=user_message, status_code=504)


class GeminiInvalidResponseError(GeminiServiceError):
    """Raised when Gemini returns invalid JSON or schema-mismatched data after retry."""

    def __init__(
        self,
        user_message: str = (
            "Gemini returned an invalid recipe response after retrying. Please try again."
        ),
    ) -> None:
        super().__init__(user_message=user_message, status_code=502)


class GeminiUpstreamError(GeminiServiceError):
    """Raised on unexpected Gemini server or network errors."""

    def __init__(
        self,
        user_message: str = (
            "Unable to reach Gemini right now. Please try again shortly."
        ),
    ) -> None:
        super().__init__(user_message=user_message, status_code=502)


def get_api_key() -> str | None:
    """Return the configured Gemini API key without exposing or hardcoding it."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key or key in PLACEHOLDER_API_KEYS:
        return None
    return key


def get_model_name() -> str | None:
    """Return the configured Gemini model name from the environment."""
    model = os.getenv("GEMINI_MODEL", "").strip()
    if not model or model in PLACEHOLDER_MODELS:
        return None
    return model


def get_fallback_model_name() -> str | None:
    """Return the optional fallback Gemini model name from the environment."""
    fallback = os.getenv("GEMINI_FALLBACK_MODEL", "").strip()
    if not fallback or fallback in PLACEHOLDER_MODELS:
        return None
    primary = get_model_name()
    if primary and fallback == primary:
        return None
    return fallback


def is_configured() -> bool:
    """Check whether required Gemini environment variables are set."""
    return get_api_key() is not None and get_model_name() is not None


def validate_config() -> tuple[str, str]:
    """Validate that both GEMINI_API_KEY and GEMINI_MODEL are configured."""
    api_key = get_api_key()
    model_name = get_model_name()

    if not api_key:
        raise GeminiConfigError(
            "GEMINI_API_KEY is not configured. Copy backend/.env.example to "
            "backend/.env and set a valid API key."
        )
    if not model_name:
        raise GeminiConfigError(
            "GEMINI_MODEL is not configured. Set a valid Gemini Flash model in "
            "backend/.env."
        )
    return api_key, model_name


def get_client() -> genai.Client:
    """Create and return a lazily initialized Gemini API client."""
    api_key = get_api_key()
    if not api_key:
        raise GeminiConfigError(
            "GEMINI_API_KEY is not configured. Copy backend/.env.example to "
            "backend/.env and set a valid API key."
        )
    return genai.Client(api_key=api_key)


def _extract_state_name(file_obj: Any) -> str:
    """Normalize a Gemini File state enum or string to an uppercase state name."""
    state = getattr(file_obj, "state", None)
    if state is None:
        return "STATE_UNSPECIFIED"
    if hasattr(state, "name"):
        return str(state.name).upper()
    raw = str(state).strip().upper()
    return raw.rsplit(".", 1)[-1]


def _map_api_error(exc: BaseException) -> GeminiServiceError:
    """Convert SDK, HTTP, or network exceptions into safe domain errors."""
    if isinstance(exc, GeminiServiceError):
        return exc

    if isinstance(exc, _TIMEOUT_EXCEPTIONS):
        return GeminiTimeoutError(
            "The request to Gemini timed out. Please check your connection and try again."
        )

    if isinstance(exc, genai_errors.APIError):
        code = getattr(exc, "code", None)
        message_lower = (getattr(exc, "message", None) or "").lower()

        if code in (401, 403) or (
            code == 400
            and ("api key" in message_lower or "api_key_invalid" in message_lower)
        ):
            return GeminiAuthError()
        if code == 404:
            return GeminiProcessingError(
                "The configured Gemini model was not found or is unavailable for this API key. "
                "Please update GEMINI_MODEL in backend/.env.",
                status_code=502,
            )
        if code == 429:
            return GeminiRateLimitError()
        if code in (408, 504):
            return GeminiTimeoutError()
        if code in (400, 415):
            return GeminiProcessingError(
                "Gemini could not process this video. Please verify the file is a valid MP4, MOV, or WEBM video.",
                status_code=422,
            )
        if code is not None and 500 <= int(code) < 600:
            return GeminiUpstreamError(
                "Gemini encountered a temporary server error. Please try again shortly."
            )
        return GeminiUpstreamError()

    if isinstance(exc, _NETWORK_EXCEPTIONS):
        return GeminiUpstreamError(
            "A network error occurred while communicating with Gemini. Please try again."
        )

    return GeminiUpstreamError(
        "An unexpected error occurred while processing the video with Gemini."
    )


def upload_video_file(
    client: genai.Client,
    file_path: Path,
    mime_type: str | None = None,
    display_name: str | None = None,
) -> Any:
    """Upload a local video file to Gemini via the Files API."""
    config_kwargs: dict[str, str] = {}
    if mime_type and mime_type != "application/octet-stream":
        config_kwargs["mime_type"] = mime_type
    if display_name:
        config_kwargs["display_name"] = display_name

    config = types.UploadFileConfig(**config_kwargs) if config_kwargs else None

    try:
        return client.files.upload(file=str(file_path), config=config)
    except Exception as exc:
        logger.warning("Gemini file upload failed (%s).", type(exc).__name__)
        raise _map_api_error(exc) from exc


def wait_for_file_active(
    client: genai.Client,
    file_name: str,
    timeout_seconds: float = MAX_PROCESSING_WAIT_SECONDS,
    poll_interval_seconds: float = POLL_INTERVAL_SECONDS,
) -> Any:
    """Poll Gemini file status until it becomes ACTIVE, FAILED, or times out."""
    deadline = time.monotonic() + timeout_seconds

    while True:
        try:
            file_info = client.files.get(name=file_name)
        except Exception as exc:
            logger.warning("Gemini file status poll failed (%s).", type(exc).__name__)
            raise _map_api_error(exc) from exc

        state = _extract_state_name(file_info)
        if state == "ACTIVE":
            return file_info
        if state == "FAILED":
            raise GeminiProcessingError(
                "Gemini failed to process the uploaded video. Please try a different video file.",
                status_code=422,
            )

        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise GeminiTimeoutError(
                f"Video processing timed out after {int(timeout_seconds)} seconds. "
                "Please try a shorter video or retry."
            )

        time.sleep(min(poll_interval_seconds, remaining))


def delete_remote_file(client: genai.Client, file_name: str | None) -> bool:
    """Safely delete an uploaded Gemini file without masking primary errors."""
    if not file_name:
        return True
    try:
        client.files.delete(name=file_name)
        return True
    except Exception as exc:
        logger.warning(
            "Failed to delete remote Gemini file %s (%s).",
            file_name,
            type(exc).__name__,
        )
        return False


def _parse_recipe_response(response: Any) -> Recipe:
    """Parse and strictly validate a Gemini response against the Recipe schema."""
    parsed = getattr(response, "parsed", None)
    if parsed is not None:
        if isinstance(parsed, Recipe):
            return Recipe.model_validate(parsed.model_dump())
        if isinstance(parsed, dict):
            return Recipe.model_validate(parsed)

    raw_text = getattr(response, "text", None)
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise ValueError("Gemini returned an empty response.")

    data = json.loads(raw_text)
    return Recipe.model_validate(data)


def _is_transient_error(exc: BaseException) -> bool:
    """Return True for retryable upstream/network failures (e.g., HTTP 503)."""
    if isinstance(exc, _TIMEOUT_EXCEPTIONS) or isinstance(exc, _NETWORK_EXCEPTIONS):
        return True
    if isinstance(exc, genai_errors.APIError):
        code = getattr(exc, "code", None)
        return code is not None and int(code) in TRANSIENT_STATUS_CODES
    return False


def _should_try_fallback(error: GeminiServiceError) -> bool:
    """Return True when a fallback model can reasonably recover from this error."""
    if isinstance(error, (GeminiUpstreamError, GeminiTimeoutError)):
        return True
    if isinstance(error, GeminiProcessingError) and error.status_code == 502:
        return True
    return False


def _generate_with_model(
    client: genai.Client,
    uploaded_file: Any,
    model_name: str,
    config: types.GenerateContentConfig,
) -> Recipe:
    """Generate a validated Recipe with one model, retrying transient 5xx and bad JSON."""
    for attempt in range(1, MAX_GENERATION_ATTEMPTS + 1):
        prompt = USER_EXTRACTION_PROMPT if attempt == 1 else RETRY_EXTRACTION_PROMPT
        response: Any = None

        for transient_try in range(MAX_TRANSIENT_RETRIES + 1):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=[uploaded_file, prompt],
                    config=config,
                )
                break
            except Exception as exc:
                code = getattr(exc, "code", None)
                can_retry = (
                    _is_transient_error(exc) and transient_try < MAX_TRANSIENT_RETRIES
                )
                logger.warning(
                    "Gemini generate_content failed on model=%s attempt=%d transient_try=%d/%d (%s, code=%s, retrying=%s).",
                    model_name,
                    attempt,
                    transient_try + 1,
                    MAX_TRANSIENT_RETRIES + 1,
                    type(exc).__name__,
                    code,
                    can_retry,
                )
                if not can_retry:
                    raise _map_api_error(exc) from exc
                delay = RETRY_BACKOFF_BASE_SECONDS * (2**transient_try)
                time.sleep(delay)

        try:
            return _parse_recipe_response(response)
        except (ValueError, json.JSONDecodeError, ValidationError) as exc:
            logger.warning(
                "Gemini recipe validation failed on model=%s attempt=%d/%d (%s).",
                model_name,
                attempt,
                MAX_GENERATION_ATTEMPTS,
                type(exc).__name__,
            )
            if attempt >= MAX_GENERATION_ATTEMPTS:
                raise GeminiInvalidResponseError() from exc

    raise GeminiInvalidResponseError()


def generate_recipe_from_file(
    client: genai.Client,
    uploaded_file: Any,
    model_name: str,
    fallback_model_name: str | None = None,
) -> Recipe:
    """Generate a validated Recipe from an ACTIVE Gemini video file.

    - Retries transient 5xx/network errors with exponential backoff (2s, 4s).
    - Retries once if Gemini returns invalid JSON or schema-mismatched data.
    - Falls back to an optional secondary Flash model on 5xx/timeout/404.
    """
    config = types.GenerateContentConfig(
        system_instruction=RECIPE_SYSTEM_PROMPT,
        response_mime_type="application/json",
        response_schema=Recipe,
        temperature=0.2,
    )

    models_to_try = [model_name]
    if fallback_model_name and fallback_model_name != model_name:
        models_to_try.append(fallback_model_name)

    last_error: GeminiServiceError | None = None
    for idx, active_model in enumerate(models_to_try):
        try:
            return _generate_with_model(client, uploaded_file, active_model, config)
        except GeminiServiceError as exc:
            last_error = exc
            has_next = idx + 1 < len(models_to_try)
            if has_next and _should_try_fallback(exc):
                logger.warning(
                    "Model %s failed (%s); falling back to %s.",
                    active_model,
                    type(exc).__name__,
                    models_to_try[idx + 1],
                )
                continue
            raise

    if last_error is not None:
        raise last_error
    raise GeminiInvalidResponseError()


def analyze_video(
    file_path: Path,
    mime_type: str | None = None,
    display_name: str | None = None,
    *,
    timeout_seconds: float = MAX_PROCESSING_WAIT_SECONDS,
    poll_interval_seconds: float = POLL_INTERVAL_SECONDS,
) -> Recipe:
    """Upload a video to Gemini, wait until ACTIVE, extract Recipe, and clean up."""
    _, model_name = validate_config()
    fallback_model_name = get_fallback_model_name()
    client = get_client()
    uploaded_file: Any = None

    try:
        uploaded_file = upload_video_file(
            client=client,
            file_path=file_path,
            mime_type=mime_type,
            display_name=display_name,
        )
        remote_name = getattr(uploaded_file, "name", None)
        if not remote_name:
            raise GeminiProcessingError(
                "Gemini did not return a valid file reference for the uploaded video.",
                status_code=502,
            )

        active_file = wait_for_file_active(
            client=client,
            file_name=remote_name,
            timeout_seconds=timeout_seconds,
            poll_interval_seconds=poll_interval_seconds,
        )
        return generate_recipe_from_file(
            client=client,
            uploaded_file=active_file,
            model_name=model_name,
            fallback_model_name=fallback_model_name,
        )
    finally:
        remote_name = getattr(uploaded_file, "name", None) if uploaded_file else None
        delete_remote_file(client, remote_name)


async def analyze_video_async(
    file_path: Path,
    mime_type: str | None = None,
    display_name: str | None = None,
    *,
    timeout_seconds: float = MAX_PROCESSING_WAIT_SECONDS,
    poll_interval_seconds: float = POLL_INTERVAL_SECONDS,
) -> Recipe:
    """Run Gemini video analysis in a worker thread to keep FastAPI non-blocking."""
    return await asyncio.to_thread(
        analyze_video,
        file_path,
        mime_type,
        display_name,
        timeout_seconds=timeout_seconds,
        poll_interval_seconds=poll_interval_seconds,
    )

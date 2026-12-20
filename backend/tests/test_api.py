"""Automated backend tests for Andaaz Se (Phase 2 + Phase 3)."""

import json
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import ValidationError

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import aws_service  # noqa: E402
import database  # noqa: E402
import gemini_service  # noqa: E402
import main  # noqa: E402
import worker  # noqa: E402
from schemas import Ingredient, Recipe, Step  # noqa: E402

client = TestClient(main.app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def isolated_test_database(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Give every test a fresh SQLite DB so video cache and users never leak across tests."""
    monkeypatch.setenv("JWT_SECRET_KEY", "unit-test-jwt-secret-key-at-least-32-chars")
    db_file = tmp_path / "test_andaaz.db"
    database.reconfigure_database(f"sqlite:///{db_file.as_posix()}")


def _list_temp_uploads() -> set[Path]:
    return set(Path(tempfile.gettempdir()).glob("andaaz_upload_*"))


def _sample_recipe_dict() -> dict:
    return {
        "title": "Dadi's Aloo Gobi",
        "description": "Home-style spiced cauliflower and potato stir-fry.",
        "servings": 4,
        "prep_time_minutes": 10,
        "cook_time_minutes": 25,
        "language_detected": "Hinglish",
        "ingredients": [
            {
                "name": "Cauliflower",
                "quantity_value": 1.0,
                "unit": "medium head",
                "original_phrase": "Ek gobi ka phool",
                "estimation_method": "seen_in_video",
                "confidence": "medium",
                "timestamp_seconds": 12,
            },
            {
                "name": "Turmeric",
                "quantity_value": 0.5,
                "unit": "tsp",
                "original_phrase": "Ek chutki haldi",
                "estimation_method": "inferred",
                "confidence": "low",
                "timestamp_seconds": 38,
            },
        ],
        "steps": [
            {
                "number": 1,
                "instruction": "Roast (bhoonna) the spices gently in warm ghee.",
                "duration_minutes": 2.0,
                "visual_cue": "Spices sizzle and turn aromatic",
                "original_phrase": "Masalon ko ghee mein bhoon lo",
                "timestamp_seconds": 35,
            }
        ],
        "dadi_tips": ["Cook uncovered on low flame so the cauliflower stays crisp."],
    }


def _make_fake_genai_client(
    *,
    states: list[types.FileState] | None = None,
    generate_side_effects: list[object] | None = None,
    remote_name: str = "files/test-video-123",
) -> MagicMock:
    fake_client = MagicMock()
    uploaded = SimpleNamespace(name=remote_name, state=types.FileState.PROCESSING)
    fake_client.files.upload.return_value = uploaded

    poll_states = states if states is not None else [types.FileState.ACTIVE]
    fake_client.files.get.side_effect = [
        SimpleNamespace(name=remote_name, state=state) for state in poll_states
    ]
    fake_client.files.delete.return_value = SimpleNamespace()

    if generate_side_effects is not None:
        fake_client.models.generate_content.side_effect = generate_side_effects
    else:
        fake_client.models.generate_content.return_value = SimpleNamespace(
            parsed=None,
            text=json.dumps(_sample_recipe_dict()),
        )

    return fake_client


# ---------------------------------------------------------------------------
# Phase 2 API & Schema Regression Tests
# ---------------------------------------------------------------------------


def test_root_endpoint() -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert response.json() == {"message": "Andaaz Se API is running."}


def test_health_check() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "andaaz-se-api"
    assert isinstance(payload["gemini_configured"], bool)
    assert "gemini_api_key" not in json.dumps(payload).lower()


def test_cors_allows_localhost_5173() -> None:
    response = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_cors_allows_vercel_preview_regex_and_blocks_unrelated_origins() -> None:
    preview_origin = (
        "https://andaaz-6v77n4o0y-sonutiwari042006-1649s-projects.vercel.app"
    )
    allowed = client.options(
        "/api/process-video",
        headers={
            "Origin": preview_origin,
            "Access-Control-Request-Method": "POST",
        },
    )
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == preview_origin

    blocked = client.options(
        "/api/process-video",
        headers={
            "Origin": "https://evil-site.vercel.app",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert blocked.status_code == 400
    assert blocked.headers.get("access-control-allow-origin") is None


def test_demo_recipe_returns_gajar_ka_halwa_and_demo_headers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Demo mode must work independently without Gemini credentials.
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)

    response = client.get("/api/demo-recipe")
    assert response.status_code == 200
    assert response.headers.get("x-recipe-source") == "demo"
    assert response.headers.get("x-demo-mode") == "true"

    recipe = Recipe.model_validate(response.json())
    assert recipe.title == "Gajar Ka Halwa"
    assert recipe.servings >= 1
    assert recipe.prep_time_minutes > 0
    assert recipe.cook_time_minutes > 0
    assert recipe.language_detected == "Hinglish"


def test_demo_recipe_data_quality() -> None:
    response = client.get("/api/demo-recipe")
    assert response.status_code == 200
    recipe = Recipe.model_validate(response.json())

    # At least 10 ingredients including every required core ingredient.
    assert len(recipe.ingredients) >= 10
    ingredient_names = " | ".join(item.name.lower() for item in recipe.ingredients)
    for required in (
        "carrot",
        "milk",
        "ghee",
        "sugar",
        "khoya",
        "cardamom",
        "cashew",
        "almond",
        "raisin",
        "pistachio",
    ):
        assert required in ingredient_names, f"Missing required ingredient: {required}"

    for item in recipe.ingredients:
        assert item.timestamp_seconds >= 0
        assert item.original_phrase.strip()
        assert item.unit.strip()
        assert item.estimation_method in ("stated", "seen_in_video", "inferred")
        assert item.confidence in ("high", "medium", "low")

    # At least 10 sequential cooking steps, each with a visual cue and Hinglish phrase.
    assert len(recipe.steps) >= 10
    assert [step.number for step in recipe.steps] == list(range(1, len(recipe.steps) + 1))
    for step in recipe.steps:
        assert step.visual_cue.strip(), f"Step {step.number} is missing a visual cue"
        assert step.original_phrase.strip()
        assert step.timestamp_seconds >= 0
        assert step.duration_minutes is not None and step.duration_minutes > 0

    # At least 5 practical dadi tips.
    assert len(recipe.dadi_tips) >= 5
    assert all(tip.strip() for tip in recipe.dadi_tips)


def test_demo_recipe_endpoint_error_cases(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    missing_path = tmp_path / "missing.json"
    monkeypatch.setattr(main, "DEMO_RECIPE_PATH", missing_path)
    missing_res = client.get("/api/demo-recipe")
    assert missing_res.status_code == 404
    assert "not found" in missing_res.json()["detail"].lower()

    invalid_json_path = tmp_path / "invalid.json"
    invalid_json_path.write_text("{not valid json", encoding="utf-8")
    monkeypatch.setattr(main, "DEMO_RECIPE_PATH", invalid_json_path)
    json_res = client.get("/api/demo-recipe")
    assert json_res.status_code == 500
    assert "invalid json" in json_res.json()["detail"].lower()

    bad_schema_path = tmp_path / "bad_schema.json"
    bad_schema_path.write_text(json.dumps({"title": "Incomplete"}), encoding="utf-8")
    monkeypatch.setattr(main, "DEMO_RECIPE_PATH", bad_schema_path)
    schema_res = client.get("/api/demo-recipe")
    assert schema_res.status_code == 500
    assert "schema" in schema_res.json()["detail"].lower()


def test_failed_video_processing_never_falls_back_to_demo(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    fake_client = _make_fake_genai_client(
        remote_name="files/no-fallback-1",
        states=[types.FileState.FAILED],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    assert response.status_code == 422
    assert "gajar ka halwa" not in response.text.lower()
    assert response.headers.get("x-demo-mode") is None


@pytest.mark.parametrize(
    ("filename", "content_type"),
    [
        ("notes.txt", "text/plain"),
        ("movie.avi", "video/x-msvideo"),
        ("spoofed.mp4", "text/plain"),
    ],
)
def test_invalid_file_upload_rejected(filename: str, content_type: str) -> None:
    response = client.post(
        "/api/process-video",
        files={"file": (filename, b"some content", content_type)},
    )
    assert response.status_code == 415
    assert "detail" in response.json()


def test_empty_file_upload_rejected() -> None:
    before = _list_temp_uploads()
    response = client.post(
        "/api/process-video",
        files={"file": ("empty.mp4", b"", "video/mp4")},
    )
    after = _list_temp_uploads()
    assert response.status_code == 400
    assert "empty" in response.json()["detail"].lower()
    assert after == before


def test_missing_file_upload_rejected() -> None:
    response = client.post("/api/process-video")
    assert response.status_code == 422
    assert "file" in response.json()["detail"].lower()


def test_oversized_upload_rejected_and_cleaned(monkeypatch: pytest.MonkeyPatch) -> None:
    assert main.MAX_UPLOAD_SIZE_BYTES == 100 * 1024 * 1024

    monkeypatch.setattr(main, "MAX_UPLOAD_SIZE_BYTES", 1024)
    monkeypatch.setattr(main, "UPLOAD_CHUNK_SIZE_BYTES", 256)
    monkeypatch.setattr(
        gemini_service,
        "analyze_video_async",
        MagicMock(side_effect=AssertionError("Should not invoke Gemini on oversized upload")),
    )

    before = _list_temp_uploads()
    oversized_response = client.post(
        "/api/process-video",
        files={"file": ("too_big.mp4", b"x" * 1025, "video/mp4")},
    )
    after = _list_temp_uploads()
    assert oversized_response.status_code == 413
    assert "exceeds" in oversized_response.json()["detail"].lower()
    assert after == before


def test_pydantic_recipe_validation_valid() -> None:
    recipe = Recipe.model_validate(_sample_recipe_dict())
    assert recipe.servings == 4
    assert len(recipe.ingredients) == 2
    assert recipe.steps[0].number == 1


def test_pydantic_recipe_validation_invalid() -> None:
    with pytest.raises(ValidationError):
        Ingredient(
            name="Salt",
            quantity_value=1.0,
            unit="tsp",
            original_phrase="namak",
            estimation_method="guessed",  # type: ignore[arg-type]
            confidence="high",
            timestamp_seconds=1,
        )

    with pytest.raises(ValidationError):
        Ingredient(
            name="Salt",
            quantity_value=1.0,
            unit="tsp",
            original_phrase="namak",
            estimation_method="stated",
            confidence="certain",  # type: ignore[arg-type]
            timestamp_seconds=1,
        )

    with pytest.raises(ValidationError):
        Step(
            number=0,
            instruction="Invalid step number",
            duration_minutes=1.0,
            visual_cue="",
            original_phrase="step",
            timestamp_seconds=-5,
        )

    with pytest.raises(ValidationError):
        Recipe(
            title="   ",
            description="",
            servings=0,
            prep_time_minutes=-1,
            cook_time_minutes=10,
            language_detected="English",
            ingredients=[],
            steps=[],
            dadi_tips=[],
        )


def test_unexpected_server_error_handler_hides_details() -> None:
    route_path = "/_test/unexpected-error"

    def boom() -> None:
        raise RuntimeError("sensitive_api_key_value")

    main.app.add_api_route(route_path, boom, methods=["GET"])
    try:
        response = client.get(route_path)
    finally:
        main.app.router.routes = [
            r for r in main.app.router.routes if getattr(r, "path", None) != route_path
        ]

    assert response.status_code == 500
    body = response.json()
    assert body == {
        "detail": "An unexpected server error occurred. Please try again later."
    }
    assert "sensitive_api_key_value" not in json.dumps(body)


# ---------------------------------------------------------------------------
# Phase 3 Gemini Configuration, Upload, Polling, Retry & Cleanup Tests
# ---------------------------------------------------------------------------


def test_missing_api_key_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")

    with pytest.raises(gemini_service.GeminiConfigError) as exc:
        gemini_service.validate_config()
    assert exc.value.status_code == 503
    assert "GEMINI_API_KEY" in exc.value.user_message

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    assert response.status_code == 503
    assert "GEMINI_API_KEY" in response.json()["detail"]


def test_missing_model_config_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)

    with pytest.raises(gemini_service.GeminiConfigError) as exc:
        gemini_service.validate_config()
    assert exc.value.status_code == 503
    assert "GEMINI_MODEL" in exc.value.user_message

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    assert response.status_code == 503
    assert "GEMINI_MODEL" in response.json()["detail"]


def test_gemini_client_initialization(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    mock_client_cls = MagicMock(return_value="mocked-client")
    monkeypatch.setattr(gemini_service.genai, "Client", mock_client_cls)

    created = gemini_service.get_client()
    assert created == "mocked-client"
    mock_client_cls.assert_called_once_with(api_key="test-fake-key")


def test_gemini_file_upload_and_active_polling(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    video_file = tmp_path / "recipe.mp4"
    video_file.write_bytes(b"fake-mp4-data")

    fake_client = _make_fake_genai_client(
        states=[
            types.FileState.PROCESSING,
            types.FileState.PROCESSING,
            types.FileState.ACTIVE,
        ]
    )
    sleep_calls: list[float] = []
    monkeypatch.setattr(gemini_service.time, "sleep", lambda s: sleep_calls.append(s))

    uploaded = gemini_service.upload_video_file(
        fake_client, video_file, mime_type="video/mp4", display_name="recipe.mp4"
    )
    active = gemini_service.wait_for_file_active(
        fake_client,
        uploaded.name,
        timeout_seconds=120.0,
        poll_interval_seconds=0.5,
    )

    assert active.state == types.FileState.ACTIVE
    assert fake_client.files.upload.call_count == 1
    upload_kwargs = fake_client.files.upload.call_args.kwargs
    assert upload_kwargs["file"] == str(video_file)
    assert upload_kwargs["config"].mime_type == "video/mp4"
    assert upload_kwargs["config"].display_name == "recipe.mp4"
    assert fake_client.files.get.call_count == 3
    assert len(sleep_calls) == 2


def test_gemini_file_processing_failed_stops_polling(tmp_path: Path) -> None:
    fake_client = _make_fake_genai_client(
        states=[types.FileState.PROCESSING, types.FileState.FAILED]
    )

    with pytest.raises(gemini_service.GeminiProcessingError) as exc:
        gemini_service.wait_for_file_active(
            fake_client,
            "files/failed-1",
            timeout_seconds=10.0,
            poll_interval_seconds=0.0,
        )
    assert exc.value.status_code == 422
    assert fake_client.files.get.call_count == 2


def test_gemini_processing_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_client = MagicMock()
    fake_client.files.get.return_value = SimpleNamespace(
        name="files/slow-1", state=types.FileState.PROCESSING
    )
    ticks = iter([0.0, 50.0, 121.0])
    monkeypatch.setattr(gemini_service.time, "monotonic", lambda: next(ticks))
    monkeypatch.setattr(gemini_service.time, "sleep", lambda _: None)

    with pytest.raises(gemini_service.GeminiTimeoutError) as exc:
        gemini_service.wait_for_file_active(
            fake_client,
            "files/slow-1",
            timeout_seconds=120.0,
            poll_interval_seconds=2.0,
        )
    assert exc.value.status_code == 504
    assert "timed out" in exc.value.user_message.lower()


@pytest.mark.parametrize(
    ("filename", "content_type"),
    [
        ("sample.mp4", "video/mp4"),
        ("sample.mov", "video/quicktime"),
        ("sample.webm", "video/webm"),
    ],
)
def test_successful_recipe_generation_and_cleanup(
    monkeypatch: pytest.MonkeyPatch,
    filename: str,
    content_type: str,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    fake_client = _make_fake_genai_client(remote_name="files/ok-123")
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    before = _list_temp_uploads()
    response = client.post(
        "/api/process-video",
        files={"file": (filename, b"valid-video-bytes", content_type)},
    )
    after = _list_temp_uploads()

    assert response.status_code == 200
    recipe = Recipe.model_validate(response.json())
    assert recipe.title == "Dadi's Aloo Gobi"
    assert fake_client.models.generate_content.call_count == 1
    gen_kwargs = fake_client.models.generate_content.call_args.kwargs
    assert gen_kwargs["model"] == "gemini-2.5-flash"
    assert gen_kwargs["config"].response_mime_type == "application/json"
    assert gen_kwargs["config"].response_schema is Recipe
    assert fake_client.files.delete.called
    fake_client.files.delete.assert_called_once_with(name="files/ok-123")
    assert after == before


def test_invalid_json_response_retries_once_and_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    fake_client = _make_fake_genai_client(
        remote_name="files/bad-json-1",
        generate_side_effects=[
            SimpleNamespace(parsed=None, text="{broken json"),
            SimpleNamespace(parsed=None, text='{"title": "Missing required fields"}'),
        ],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    before = _list_temp_uploads()
    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    after = _list_temp_uploads()

    assert response.status_code == 502
    assert "invalid recipe response" in response.json()["detail"].lower()
    assert fake_client.models.generate_content.call_count == 2
    fake_client.files.delete.assert_called_once_with(name="files/bad-json-1")
    assert after == before


def test_retry_recovers_on_second_attempt(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    fake_client = _make_fake_genai_client(
        remote_name="files/retry-ok-1",
        generate_side_effects=[
            SimpleNamespace(parsed=None, text="{invalid"),
            SimpleNamespace(parsed=None, text=json.dumps(_sample_recipe_dict())),
        ],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )

    assert response.status_code == 200
    assert Recipe.model_validate(response.json()).title == "Dadi's Aloo Gobi"
    assert fake_client.models.generate_content.call_count == 2
    fake_client.files.delete.assert_called_once_with(name="files/retry-ok-1")


def test_gemini_rate_limit_and_cleanup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    rate_limit_error = genai_errors.APIError(
        429,
        {"error": {"message": "Quota exceeded", "status": "RESOURCE_EXHAUSTED"}},
    )
    fake_client = _make_fake_genai_client(
        remote_name="files/rate-limit-1",
        generate_side_effects=[rate_limit_error],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    before = _list_temp_uploads()
    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    after = _list_temp_uploads()

    assert response.status_code == 429
    assert "rate limit" in response.json()["detail"].lower()
    fake_client.files.delete.assert_called_once_with(name="files/rate-limit-1")
    assert after == before


def test_gemini_auth_error_hides_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "super-secret-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    auth_error = genai_errors.APIError(
        400,
        {"error": {"message": "API key not valid: super-secret-fake-key"}},
    )
    fake_client = _make_fake_genai_client(
        remote_name="files/auth-err-1",
        generate_side_effects=[auth_error],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )

    assert response.status_code == 401
    assert "authentication failed" in response.json()["detail"].lower()
    assert "super-secret-fake-key" not in response.text
    fake_client.files.delete.assert_called_once_with(name="files/auth-err-1")


def test_remote_file_cleanup_on_processing_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    fake_client = _make_fake_genai_client(
        remote_name="files/fail-poll-1",
        states=[types.FileState.FAILED],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    before = _list_temp_uploads()
    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )
    after = _list_temp_uploads()

    assert response.status_code == 422
    fake_client.files.delete.assert_called_once_with(name="files/fail-poll-1")
    assert after == before


def test_transient_503_retries_with_backoff_and_succeeds(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.delenv("GEMINI_FALLBACK_MODEL", raising=False)

    sleep_delays: list[float] = []
    monkeypatch.setattr(gemini_service.time, "sleep", lambda d: sleep_delays.append(d))

    error_503 = genai_errors.APIError(
        503,
        {"error": {"message": "Service unavailable", "status": "UNAVAILABLE"}},
    )
    fake_client = _make_fake_genai_client(
        remote_name="files/retry-503-1",
        generate_side_effects=[
            error_503,
            error_503,
            SimpleNamespace(parsed=None, text=json.dumps(_sample_recipe_dict())),
        ],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )

    assert response.status_code == 200
    assert Recipe.model_validate(response.json()).title == "Dadi's Aloo Gobi"
    assert sleep_delays == [2.0, 4.0]
    assert fake_client.models.generate_content.call_count == 3
    fake_client.files.delete.assert_called_once_with(name="files/retry-503-1")


def test_persistent_503_falls_back_to_secondary_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash")
    monkeypatch.setattr(gemini_service.time, "sleep", lambda _: None)

    error_503 = genai_errors.APIError(
        503,
        {"error": {"message": "High demand", "status": "UNAVAILABLE"}},
    )
    fake_client = _make_fake_genai_client(
        remote_name="files/fallback-503-1",
        generate_side_effects=[
            error_503,
            error_503,
            error_503,
            SimpleNamespace(parsed=None, text=json.dumps(_sample_recipe_dict())),
        ],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )

    assert response.status_code == 200
    assert Recipe.model_validate(response.json()).title == "Dadi's Aloo Gobi"
    models_called = [
        call.kwargs["model"]
        for call in fake_client.models.generate_content.call_args_list
    ]
    assert models_called == [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
    ]
    fake_client.files.delete.assert_called_once_with(name="files/fallback-503-1")


def test_404_model_unavailable_falls_back_immediately(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "retired-model")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash")

    sleep_delays: list[float] = []
    monkeypatch.setattr(gemini_service.time, "sleep", lambda d: sleep_delays.append(d))

    error_404 = genai_errors.APIError(
        404,
        {"error": {"message": "Model not found", "status": "NOT_FOUND"}},
    )
    fake_client = _make_fake_genai_client(
        remote_name="files/fallback-404-1",
        generate_side_effects=[
            error_404,
            SimpleNamespace(parsed=None, text=json.dumps(_sample_recipe_dict())),
        ],
    )
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    response = client.post(
        "/api/process-video",
        files={"file": ("sample.mp4", b"video-bytes", "video/mp4")},
    )

    assert response.status_code == 200
    assert sleep_delays == []
    models_called = [
        call.kwargs["model"]
        for call in fake_client.models.generate_content.call_args_list
    ]
    assert models_called == ["retired-model", "gemini-3.5-flash"]
    fake_client.files.delete.assert_called_once_with(name="files/fallback-404-1")


# ---------------------------------------------------------------------------
# Auth, Personal Cookbook, Shareable Links & Video Cache Tests
# ---------------------------------------------------------------------------


def _register_and_get_headers(email: str, name: str = "Priya", password: str = "secret123") -> dict[str, str]:
    res = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password},
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_auth_register_login_me_and_errors() -> None:
    reg = client.post(
        "/api/auth/register",
        json={"name": "Asha", "email": "Asha@Example.com", "password": "password123"},
    )
    assert reg.status_code == 201
    body = reg.json()
    assert body["user"]["email"] == "asha@example.com"
    assert "password" not in json.dumps(body).lower()

    # Duplicate email rejected
    dup = client.post(
        "/api/auth/register",
        json={"name": "Asha 2", "email": "asha@example.com", "password": "password123"},
    )
    assert dup.status_code == 409

    # Wrong password rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Valid login + /api/auth/me
    good_login = client.post(
        "/api/auth/login",
        json={"email": "asha@example.com", "password": "password123"},
    )
    assert good_login.status_code == 200
    token = good_login.json()["access_token"]

    me_unauth = client.get("/api/auth/me")
    assert me_unauth.status_code == 401

    me_ok = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_ok.status_code == 200
    assert me_ok.json()["email"] == "asha@example.com"


def test_cookbook_save_list_share_and_delete_permissions() -> None:
    # Unauthenticated cookbook access rejected
    assert client.get("/api/recipes").status_code == 401

    owner_headers = _register_and_get_headers("owner@example.com", name="Dadi")
    other_headers = _register_and_get_headers("other@example.com", name="Guest")

    # Save recipe
    save_res = client.post(
        "/api/recipes",
        headers=owner_headers,
        json={"recipe": _sample_recipe_dict(), "source": "gemini"},
    )
    assert save_res.status_code == 201
    saved = save_res.json()
    share_id = saved["share_id"]
    assert len(share_id) == 8
    assert saved["is_owner"] is True

    # List cookbook
    list_res = client.get("/api/recipes", headers=owner_headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1
    assert list_res.json()[0]["share_id"] == share_id

    # Shareable link works anonymously (no login required)
    public_res = client.get(f"/api/recipes/{share_id}")
    assert public_res.status_code == 200
    assert public_res.json()["recipe"]["title"] == "Dadi's Aloo Gobi"
    assert public_res.json()["is_owner"] is False

    # Unknown share link returns 404
    assert client.get("/api/recipes/doesnotexist").status_code == 404

    # Non-owner cannot delete
    forbidden_del = client.delete(f"/api/recipes/{share_id}", headers=other_headers)
    assert forbidden_del.status_code == 403

    # Owner can delete
    ok_del = client.delete(f"/api/recipes/{share_id}", headers=owner_headers)
    assert ok_del.status_code == 200
    assert client.get(f"/api/recipes/{share_id}").status_code == 404


def test_video_cache_skips_second_gemini_call_and_saves_to_user_cookbook(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    fake_client = _make_fake_genai_client(remote_name="files/cached-vid-1")
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_client)

    payload = b"unique-cooking-video-bytes-for-cache-test"

    # First upload (anonymous) — calls Gemini and populates VideoCache + share link
    first = client.post(
        "/api/process-video",
        files={"file": ("halwa.mp4", payload, "video/mp4")},
    )
    assert first.status_code == 200
    assert first.headers.get("x-cache-hit") == "false"
    assert first.headers.get("x-recipe-source") == "gemini"
    first_share_id = first.headers.get("x-share-id")
    assert first_share_id
    assert fake_client.models.generate_content.call_count == 1

    # Second upload (signed-in user, exact same bytes) — hits cache, skips Gemini!
    user_headers = _register_and_get_headers("cook@example.com", name="Cook")
    second = client.post(
        "/api/process-video",
        headers=user_headers,
        files={"file": ("halwa_renamed.mp4", payload, "video/mp4")},
    )
    assert second.status_code == 200
    assert second.headers.get("x-cache-hit") == "true"
    assert second.headers.get("x-recipe-source") == "cache"
    assert second.json()["title"] == "Dadi's Aloo Gobi"
    assert fake_client.models.generate_content.call_count == 1  # NOT called again!

    # Also auto-saved into the signed-in user's cookbook
    my_recipes = client.get("/api/recipes", headers=user_headers).json()
    assert len(my_recipes) == 1
    assert my_recipes[0]["source"] == "cache"


# ---------------------------------------------------------------------------
# AWS S3 Presigned Upload, SQS Jobs, Worker, Cache & Secrets Manager Tests
# ---------------------------------------------------------------------------


def test_aws_presign_upload_validation_and_success(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("AWS_S3_BUCKET", raising=False)
    unconf = client.post(
        "/api/aws/presign-upload",
        json={"filename": "clip.mp4", "content_type": "video/mp4", "file_size": 1000},
    )
    assert unconf.status_code == 503

    monkeypatch.setenv("AWS_S3_BUCKET", "andaaz-test-bucket")
    monkeypatch.setenv("AWS_REGION", "ap-south-1")

    fake_s3 = MagicMock()
    fake_s3.generate_presigned_url.return_value = "https://s3.example.com/presigned-put"
    monkeypatch.setattr(aws_service, "get_s3_client", lambda: fake_s3)

    ok = client.post(
        "/api/aws/presign-upload",
        json={"filename": "../evil/dadi.mp4", "content_type": "video/mp4", "file_size": 2048},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["upload_url"] == "https://s3.example.com/presigned-put"
    assert body["s3_key"].startswith("uploads/")
    assert body["s3_key"].endswith(".mp4")
    assert body["bucket"] == "andaaz-test-bucket"
    assert body["required_headers"]["x-amz-server-side-encryption"] == "AES256"

    bad_ext = client.post(
        "/api/aws/presign-upload",
        json={"filename": "bad.avi", "content_type": "video/x-msvideo", "file_size": 100},
    )
    assert bad_ext.status_code == 415

    too_big = client.post(
        "/api/aws/presign-upload",
        json={
            "filename": "huge.mp4",
            "content_type": "video/mp4",
            "file_size": 101 * 1024 * 1024,
        },
    )
    assert too_big.status_code == 413


def test_aws_sqs_job_worker_pipeline_cache_and_cleanup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AWS_S3_BUCKET", "andaaz-test-bucket")
    monkeypatch.setenv("AWS_SQS_QUEUE_URL", "https://sqs.ap-south-1.amazonaws.com/123/jobs")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    fake_sqs = MagicMock()
    fake_sqs.send_message.return_value = {"MessageId": "msg-1"}
    monkeypatch.setattr(aws_service, "get_sqs_client", lambda: fake_sqs)

    video_bytes = b"s3-cooking-video-sample-bytes"

    def _make_fake_s3() -> MagicMock:
        s3 = MagicMock()
        stream = MagicMock()
        stream.read.side_effect = [video_bytes, b""]
        s3.get_object.return_value = {"Body": stream}
        return s3

    fake_s3 = _make_fake_s3()
    monkeypatch.setattr(aws_service, "get_s3_client", lambda: fake_s3)

    fake_genai = _make_fake_genai_client(remote_name="files/s3-job-1")
    monkeypatch.setattr(gemini_service, "get_client", lambda: fake_genai)

    # Bad key rejected
    assert (
        client.post(
            "/api/aws/jobs",
            json={
                "s3_key": "other/hack.mp4",
                "filename": "hack.mp4",
                "content_type": "video/mp4",
            },
        ).status_code
        == 400
    )

    # Queue job 1
    user_headers = _register_and_get_headers("s3user@example.com", name="S3 User")
    job_res = client.post(
        "/api/aws/jobs",
        headers=user_headers,
        json={
            "s3_key": "uploads/job1.mp4",
            "filename": "dal.mp4",
            "content_type": "video/mp4",
        },
    )
    assert job_res.status_code == 202
    job_id = job_res.json()["job_id"]
    assert job_res.json()["status"] == "pending"
    assert fake_sqs.send_message.call_count == 1

    # Execute worker for job 1 (cache miss -> Gemini)
    worker.process_job_record(job_id)

    status_res = client.get(f"/api/aws/jobs/{job_id}")
    assert status_res.status_code == 200
    status_body = status_res.json()
    assert status_body["status"] == "completed"
    assert status_body["source"] == "gemini"
    assert status_body["recipe"]["title"] == "Dadi's Aloo Gobi"
    assert status_body["share_id"]
    fake_s3.delete_object.assert_called_with(
        Bucket="andaaz-test-bucket", Key="uploads/job1.mp4"
    )
    assert fake_genai.models.generate_content.call_count == 1

    # Queue job 2 with identical S3 video bytes -> hits VideoCache, skips Gemini!
    fake_s3_2 = _make_fake_s3()
    monkeypatch.setattr(aws_service, "get_s3_client", lambda: fake_s3_2)
    job_res_2 = client.post(
        "/api/aws/jobs",
        headers=user_headers,
        json={
            "s3_key": "uploads/job2.mp4",
            "filename": "dal_copy.mp4",
            "content_type": "video/mp4",
        },
    )
    job_id_2 = job_res_2.json()["job_id"]
    worker.process_job_record(job_id_2)

    status_2 = client.get(f"/api/aws/jobs/{job_id_2}").json()
    assert status_2["status"] == "completed"
    assert status_2["source"] == "cache"
    assert fake_genai.models.generate_content.call_count == 1
    fake_s3_2.delete_object.assert_called_with(
        Bucket="andaaz-test-bucket", Key="uploads/job2.mp4"
    )

    assert client.get("/api/aws/jobs/missing-id").status_code == 404


def test_aws_secrets_manager_loader(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AWS_SECRETS_MANAGER_SECRET_NAME", "andaaz-se/prod")
    monkeypatch.setenv("EXISTING_KEY", "keep-me")
    monkeypatch.delenv("LOADED_FROM_AWS", raising=False)

    fake_sm = MagicMock()
    fake_sm.get_secret_value.return_value = {
        "SecretString": json.dumps(
            {"EXISTING_KEY": "overwrite-attempt", "LOADED_FROM_AWS": "ok-value"}
        )
    }
    monkeypatch.setattr(aws_service, "get_secrets_client", lambda: fake_sm)

    assert aws_service.load_secrets_from_aws() is True
    assert os.environ["EXISTING_KEY"] == "keep-me"
    assert os.environ["LOADED_FROM_AWS"] == "ok-value"
    monkeypatch.delenv("LOADED_FROM_AWS", raising=False)

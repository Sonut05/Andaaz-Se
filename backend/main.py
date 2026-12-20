"""FastAPI entry point for Andaaz Se (Auth, Cookbook, Share Links & Video Cache)."""

import hashlib
import json
import logging
import os
import tempfile
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

load_dotenv(Path(__file__).resolve().parent / ".env")

import aws_service  # noqa: E402

aws_service.load_secrets_from_aws()
aws_service.configure_logging()

import auth  # noqa: E402
import database  # noqa: E402
import gemini_service  # noqa: E402
from schemas import (  # noqa: E402
    AuthResponse,
    CreateJobRequest,
    ErrorResponse,
    HealthResponse,
    JobStatusResponse,
    PresignUploadRequest,
    PresignUploadResponse,
    Recipe,
    SavedRecipeDetail,
    SavedRecipeSummary,
    SaveRecipeRequest,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
)

logger = logging.getLogger("andaaz_se")

ALLOWED_VIDEO_EXTENSIONS: frozenset[str] = frozenset({".mp4", ".mov", ".webm"})
ALLOWED_VIDEO_CONTENT_TYPES: frozenset[str] = frozenset(
    {
        "video/mp4",
        "video/quicktime",
        "video/webm",
    }
)
MAX_UPLOAD_SIZE_BYTES: int = 100 * 1024 * 1024  # 100 MB
UPLOAD_CHUNK_SIZE_BYTES: int = 1024 * 1024  # 1 MB
DEMO_RECIPE_PATH: Path = Path(__file__).resolve().parent / "cache" / "demo_recipe.json"


DEFAULT_CORS_ORIGIN_REGEX: str = (
    r"^https://andaaz-[a-z0-9-]+-sonutiwari042006-1649s-projects\.vercel\.app$"
)


def _get_allowed_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if raw:
        origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
        if origins:
            return origins
    return ["http://localhost:5173", "http://127.0.0.1:5173"]


def _get_allowed_origin_regex() -> str:
    raw = os.getenv("CORS_ORIGIN_REGEX", "").strip()
    return raw or DEFAULT_CORS_ORIGIN_REGEX


@asynccontextmanager
async def lifespan(_app: FastAPI):
    database.init_db()
    yield


app = FastAPI(
    title="Andaaz Se API",
    description=(
        "Backend API for Andaaz Se with Gemini video understanding, "
        "video caching, user accounts, personal cookbooks, and shareable recipes."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_origin_regex=_get_allowed_origin_regex(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Recipe-Source",
        "X-Demo-Mode",
        "X-Cache-Hit",
        "X-Share-Id",
    ],
)


def _format_size_limit(limit_bytes: int) -> str:
    if limit_bytes >= 1024 * 1024 and limit_bytes % (1024 * 1024) == 0:
        return f"{limit_bytes // (1024 * 1024)} MB"
    return f"{limit_bytes} bytes"


def _cleanup_temp_file(path: Path | None) -> bool:
    """Safely delete a temporary file if it exists."""
    if path is None:
        return True
    try:
        path.unlink(missing_ok=True)
        return not path.exists()
    except OSError:
        logger.warning("Failed to remove temporary file: %s", path.name)
        return False


def _user_to_response(user: database.User) -> UserResponse:
    return UserResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        created_at=user.created_at.isoformat(),
    )


def _saved_to_summary(
    record: database.SavedRecipe,
    current_user: database.User | None = None,
) -> SavedRecipeSummary:
    return SavedRecipeSummary(
        share_id=record.share_id,
        title=record.title,
        language_detected=record.language_detected,
        servings=record.servings,
        prep_time_minutes=record.prep_time_minutes,
        cook_time_minutes=record.cook_time_minutes,
        source=record.source,
        created_at=record.created_at.isoformat(),
        is_owner=bool(current_user and record.user_id == current_user.id),
    )


def _saved_to_detail(
    record: database.SavedRecipe,
    current_user: database.User | None = None,
) -> SavedRecipeDetail:
    return SavedRecipeDetail(
        share_id=record.share_id,
        title=record.title,
        language_detected=record.language_detected,
        servings=record.servings,
        prep_time_minutes=record.prep_time_minutes,
        cook_time_minutes=record.cook_time_minutes,
        source=record.source,
        created_at=record.created_at.isoformat(),
        is_owner=bool(current_user and record.user_id == current_user.id),
        recipe=Recipe.model_validate(record.recipe_json),
    )


def _create_saved_recipe(
    db: Session,
    recipe: Recipe,
    *,
    user: database.User | None,
    source: str,
    video_hash: str | None = None,
) -> database.SavedRecipe:
    """Persist a recipe with a unique short share_id."""
    for _ in range(5):
        share_id = database.generate_share_id(8)
        record = database.SavedRecipe(
            share_id=share_id,
            user_id=user.id if user else None,
            title=recipe.title,
            language_detected=recipe.language_detected,
            servings=recipe.servings,
            prep_time_minutes=recipe.prep_time_minutes,
            cook_time_minutes=recipe.cook_time_minutes,
            video_hash=video_hash,
            source=source,
            recipe_json=recipe.model_dump(),
            is_public=True,
        )
        db.add(record)
        try:
            db.commit()
            db.refresh(record)
            return record
        except IntegrityError:
            db.rollback()
    raise HTTPException(
        status_code=500,
        detail="Could not generate a unique share link. Please try again.",
    )


def _get_or_create_shared_record_for_hash(
    db: Session,
    recipe: Recipe,
    *,
    user: database.User | None,
    video_hash: str,
    source: str,
) -> database.SavedRecipe:
    """Save to logged-in user's cookbook, or reuse existing public share for anonymous hits."""
    if user is not None:
        existing_user_copy = db.scalars(
            select(database.SavedRecipe)
            .where(
                database.SavedRecipe.user_id == user.id,
                database.SavedRecipe.video_hash == video_hash,
            )
            .order_by(desc(database.SavedRecipe.created_at))
        ).first()
        if existing_user_copy is not None:
            return existing_user_copy
        return _create_saved_recipe(
            db, recipe, user=user, source=source, video_hash=video_hash
        )

    existing_public = db.scalars(
        select(database.SavedRecipe)
        .where(
            database.SavedRecipe.video_hash == video_hash,
            database.SavedRecipe.is_public.is_(True),
        )
        .order_by(desc(database.SavedRecipe.created_at))
    ).first()
    if existing_public is not None:
        return existing_public

    return _create_saved_recipe(
        db, recipe, user=None, source=source, video_hash=video_hash
    )


def validate_video_metadata(upload: UploadFile) -> tuple[str, str, str]:
    """Validate uploaded video filename, extension, and MIME content type."""
    raw_name = (upload.filename or "").strip()
    safe_name = Path(raw_name).name
    if not safe_name:
        raise HTTPException(
            status_code=400,
            detail="A valid video filename is required.",
        )

    extension = Path(safe_name).suffix.lower()
    if extension not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail=(
                "Unsupported video format. Please upload an MP4, MOV, or WEBM file."
            ),
        )

    content_type = (upload.content_type or "").split(";", 1)[0].strip().lower()
    if (
        content_type
        and content_type != "application/octet-stream"
        and content_type not in ALLOWED_VIDEO_CONTENT_TYPES
    ):
        raise HTTPException(
            status_code=415,
            detail=(
                "Unsupported content type for video upload. "
                "Allowed types are MP4 (video/mp4), MOV (video/quicktime), and WEBM (video/webm)."
            ),
        )

    effective_content_type = content_type or "application/octet-stream"
    return safe_name, extension, effective_content_type


async def save_upload_to_temp(
    upload: UploadFile,
    suffix: str,
) -> tuple[Path, int, str]:
    """Stream an uploaded video to a temp file, enforcing size limit and hashing SHA-256."""
    temp_path: Path | None = None
    total_bytes = 0
    digest = hashlib.sha256()

    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            delete=False,
            suffix=suffix,
            prefix="andaaz_upload_",
        ) as temp_file:
            temp_path = Path(temp_file.name)

            while True:
                chunk = await upload.read(UPLOAD_CHUNK_SIZE_BYTES)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_SIZE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=(
                            "Uploaded video exceeds the maximum allowed size of "
                            f"{_format_size_limit(MAX_UPLOAD_SIZE_BYTES)}."
                        ),
                    )
                digest.update(chunk)
                temp_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=400,
                detail="Uploaded file is empty. Please upload a valid non-empty video.",
            )

        return temp_path, total_bytes, digest.hexdigest()
    except Exception:
        _cleanup_temp_file(temp_path)
        raise


def load_demo_recipe(path: Path | None = None) -> Recipe:
    """Load and validate the cached demo recipe JSON against the Recipe schema."""
    target_path = path if path is not None else DEMO_RECIPE_PATH
    try:
        raw_text = target_path.read_text(encoding="utf-8")
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail="Demo recipe cache file was not found.",
        ) from exc

    try:
        raw_data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=500,
            detail="Demo recipe cache contains invalid JSON.",
        ) from exc

    try:
        return Recipe.model_validate(raw_data)
    except ValidationError as exc:
        logger.error("Demo recipe validation failed: %s", exc.errors())
        raise HTTPException(
            status_code=500,
            detail="Demo recipe data does not match the expected Recipe schema.",
        ) from exc


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(
    request: Request,
    exc: StarletteHTTPException,
) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
    return JSONResponse(status_code=exc.status_code, content={"detail": detail})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    for error in exc.errors():
        error_type = error.get("type", "")
        loc = error.get("loc", ())

        if error_type == "json_invalid":
            return JSONResponse(
                status_code=400,
                content={"detail": "Request body contains invalid JSON."},
            )

        if error_type == "missing" and "file" in loc:
            return JSONResponse(
                status_code=422,
                content={
                    "detail": (
                        "Missing video file. Please attach a file under the 'file' form field."
                    )
                },
            )

        msg = error.get("msg")
        if msg and isinstance(msg, str):
            cleaned_msg = msg.removeprefix("Value error, ")
            return JSONResponse(status_code=422, content={"detail": cleaned_msg})

    return JSONResponse(
        status_code=422,
        content={"detail": "Invalid request payload. Please verify your input and try again."},
    )


@app.exception_handler(gemini_service.GeminiServiceError)
async def gemini_exception_handler(
    request: Request,
    exc: gemini_service.GeminiServiceError,
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.user_message},
    )


@app.exception_handler(aws_service.AwsServiceError)
async def aws_exception_handler(
    request: Request,
    exc: aws_service.AwsServiceError,
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.user_message},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(
    request: Request,
    exc: Exception,
) -> JSONResponse:
    logger.exception("Unhandled server error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "An unexpected server error occurred. Please try again later."
        },
    )


@app.get("/")
def read_root() -> dict[str, str]:
    return {"message": "Andaaz Se API is running."}


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="andaaz-se-api",
        gemini_configured=gemini_service.is_configured(),
        gemini_model=gemini_service.get_model_name(),
    )


# ---------------------------------------------------------------------------
# User Accounts & Authentication
# ---------------------------------------------------------------------------


@app.post(
    "/api/auth/register",
    response_model=AuthResponse,
    status_code=201,
    responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def register_user(
    payload: UserRegisterRequest,
    db: Session = Depends(database.get_db),
) -> AuthResponse:
    existing = db.scalars(
        select(database.User).where(database.User.email == payload.email)
    ).first()
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Please sign in instead.",
        )

    user = database.User(
        name=payload.name,
        email=payload.email,
        password_hash=auth.hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Please sign in instead.",
        ) from exc
    db.refresh(user)

    token = auth.create_access_token(user.id, user.email)
    return AuthResponse(access_token=token, user=_user_to_response(user))


@app.post(
    "/api/auth/login",
    response_model=AuthResponse,
    responses={401: {"model": ErrorResponse}},
)
def login_user(
    payload: UserLoginRequest,
    db: Session = Depends(database.get_db),
) -> AuthResponse:
    user = db.scalars(
        select(database.User).where(database.User.email == payload.email)
    ).first()
    if user is None or not auth.verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password.",
        )

    token = auth.create_access_token(user.id, user.email)
    return AuthResponse(access_token=token, user=_user_to_response(user))


@app.get(
    "/api/auth/me",
    response_model=UserResponse,
    responses={401: {"model": ErrorResponse}},
)
def get_me(current_user: database.User = Depends(auth.get_current_user)) -> UserResponse:
    return _user_to_response(current_user)


# ---------------------------------------------------------------------------
# Personal Cookbook / History & Shareable Recipe Links
# ---------------------------------------------------------------------------


@app.get(
    "/api/recipes",
    response_model=list[SavedRecipeSummary],
    responses={401: {"model": ErrorResponse}},
)
def list_my_recipes(
    current_user: database.User = Depends(auth.get_current_user),
    db: Session = Depends(database.get_db),
) -> list[SavedRecipeSummary]:
    records = db.scalars(
        select(database.SavedRecipe)
        .where(database.SavedRecipe.user_id == current_user.id)
        .order_by(desc(database.SavedRecipe.created_at))
    ).all()
    return [_saved_to_summary(record, current_user) for record in records]


@app.post(
    "/api/recipes",
    response_model=SavedRecipeDetail,
    status_code=201,
    responses={401: {"model": ErrorResponse}},
)
def save_recipe_to_cookbook(
    payload: SaveRecipeRequest,
    current_user: database.User = Depends(auth.get_current_user),
    db: Session = Depends(database.get_db),
) -> SavedRecipeDetail:
    record = _create_saved_recipe(
        db,
        payload.recipe,
        user=current_user,
        source=payload.source or "gemini",
        video_hash=payload.video_hash,
    )
    return _saved_to_detail(record, current_user)


@app.get(
    "/api/recipes/{share_id}",
    response_model=SavedRecipeDetail,
    responses={404: {"model": ErrorResponse}},
)
def get_shared_recipe(
    share_id: str,
    current_user: database.User | None = Depends(auth.get_optional_user),
    db: Session = Depends(database.get_db),
) -> SavedRecipeDetail:
    normalized = share_id.strip().lower()
    record = db.scalars(
        select(database.SavedRecipe).where(
            database.SavedRecipe.share_id == normalized
        )
    ).first()
    if record is None or (
        not record.is_public
        and (current_user is None or record.user_id != current_user.id)
    ):
        raise HTTPException(
            status_code=404,
            detail="Shared recipe not found.",
        )
    return _saved_to_detail(record, current_user)


@app.delete(
    "/api/recipes/{share_id}",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
)
def delete_saved_recipe(
    share_id: str,
    current_user: database.User = Depends(auth.get_current_user),
    db: Session = Depends(database.get_db),
) -> dict[str, str]:
    normalized = share_id.strip().lower()
    record = db.scalars(
        select(database.SavedRecipe).where(
            database.SavedRecipe.share_id == normalized
        )
    ).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    if record.user_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="You can only delete recipes from your own cookbook.",
        )

    db.delete(record)
    db.commit()
    return {"detail": "Recipe removed from your cookbook."}


# ---------------------------------------------------------------------------
# Demo Recipe & Cached Gemini Video Processing
# ---------------------------------------------------------------------------


@app.get(
    "/api/demo-recipe",
    response_model=Recipe,
    responses={
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
def get_demo_recipe(response: Response) -> Recipe:
    recipe = load_demo_recipe()
    response.headers["X-Recipe-Source"] = "demo"
    response.headers["X-Demo-Mode"] = "true"
    return recipe


@app.post(
    "/api/process-video",
    response_model=Recipe,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        415: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
        504: {"model": ErrorResponse},
    },
)
async def process_video(
    response: Response,
    file: UploadFile = File(...),
    current_user: database.User | None = Depends(auth.get_optional_user),
    db: Session = Depends(database.get_db),
) -> Recipe:
    """Validate, check SHA-256 video cache, analyze with Gemini if uncached, and persist share link."""
    temp_path: Path | None = None
    try:
        safe_name, extension, content_type = validate_video_metadata(file)
        temp_path, _, video_hash = await save_upload_to_temp(file, suffix=extension)

        # 1. Check persistent video cache before calling Gemini
        cached_entry = db.get(database.VideoCache, video_hash)
        if cached_entry is not None:
            try:
                cached_recipe = Recipe.model_validate(cached_entry.recipe_json)
            except ValidationError:
                db.delete(cached_entry)
                db.commit()
            else:
                cached_entry.hit_count += 1
                cached_entry.last_accessed_at = database.utcnow()
                db.commit()

                saved = _get_or_create_shared_record_for_hash(
                    db,
                    cached_recipe,
                    user=current_user,
                    video_hash=video_hash,
                    source="cache",
                )
                response.headers["X-Recipe-Source"] = "cache"
                response.headers["X-Cache-Hit"] = "true"
                response.headers["X-Share-Id"] = saved.share_id
                return cached_recipe

        # 2. Cache miss — analyze via Gemini
        recipe = await gemini_service.analyze_video_async(
            file_path=temp_path,
            mime_type=content_type,
            display_name=safe_name,
        )

        # 3. Store extracted recipe in VideoCache
        cache_record = database.VideoCache(
            video_hash=video_hash,
            model_name=gemini_service.get_model_name() or "unknown",
            recipe_json=recipe.model_dump(),
            hit_count=0,
        )
        db.add(cache_record)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()

        # 4. Save to user cookbook (if signed in) and create public share link
        saved = _create_saved_recipe(
            db,
            recipe,
            user=current_user,
            source="gemini",
            video_hash=video_hash,
        )
        response.headers["X-Recipe-Source"] = "gemini"
        response.headers["X-Cache-Hit"] = "false"
        response.headers["X-Share-Id"] = saved.share_id
        return recipe
    finally:
        _cleanup_temp_file(temp_path)
        await file.close()


# ---------------------------------------------------------------------------
# AWS S3 Presigned Uploads & SQS Background Jobs (Phases 2–4)
# ---------------------------------------------------------------------------


@app.post(
    "/api/aws/presign-upload",
    response_model=PresignUploadResponse,
    responses={
        400: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        415: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
)
def presign_s3_upload(payload: PresignUploadRequest) -> PresignUploadResponse:
    """Return a short-lived S3 presigned PUT URL for direct browser video upload."""
    result = aws_service.create_presigned_upload_url(
        filename=payload.filename,
        content_type=payload.content_type,
        file_size=payload.file_size,
    )
    return PresignUploadResponse(**result)


@app.post(
    "/api/aws/jobs",
    response_model=JobStatusResponse,
    status_code=202,
    responses={
        400: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
)
def create_background_job(
    payload: CreateJobRequest,
    current_user: database.User | None = Depends(auth.get_optional_user),
    db: Session = Depends(database.get_db),
) -> JobStatusResponse:
    """Persist a JobRecord and enqueue it on Amazon SQS for background extraction."""
    if not payload.s3_key.startswith("uploads/"):
        raise HTTPException(status_code=400, detail="Invalid S3 object key.")
    aws_service.validate_s3_upload_request(
        filename=payload.filename,
        content_type=payload.content_type,
    )
    if not aws_service.is_sqs_configured():
        raise aws_service.AwsConfigError(
            "AWS SQS is not configured. Set AWS_SQS_QUEUE_URL in backend/.env."
        )

    job_id = str(uuid.uuid4())
    job = database.JobRecord(
        job_id=job_id,
        user_id=current_user.id if current_user else None,
        s3_key=payload.s3_key,
        filename=Path(payload.filename).name,
        content_type=payload.content_type.split(";", 1)[0].strip().lower(),
        status="pending",
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    try:
        aws_service.enqueue_video_job(
            job_id=job.job_id,
            s3_key=job.s3_key,
            filename=job.filename,
            content_type=job.content_type,
            user_id=job.user_id,
        )
    except Exception:
        job.status = "failed"
        job.error_message = "Unable to enqueue processing job."
        db.commit()
        raise

    return JobStatusResponse(
        job_id=job.job_id,
        status=job.status,
        share_id=job.share_id,
        source=job.source,
        error_message=job.error_message,
        recipe=None,
        created_at=job.created_at.isoformat(),
        updated_at=job.updated_at.isoformat(),
    )


@app.get(
    "/api/aws/jobs/{job_id}",
    response_model=JobStatusResponse,
    responses={404: {"model": ErrorResponse}},
)
def get_background_job_status(
    job_id: str,
    db: Session = Depends(database.get_db),
) -> JobStatusResponse:
    """Return status and (when completed) validated Recipe for an SQS job."""
    job = db.get(database.JobRecord, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Processing job not found.")

    recipe: Recipe | None = None
    if job.status == "completed" and job.share_id:
        saved = db.scalars(
            select(database.SavedRecipe).where(
                database.SavedRecipe.share_id == job.share_id
            )
        ).first()
        if saved is not None:
            recipe = Recipe.model_validate(saved.recipe_json)

    return JobStatusResponse(
        job_id=job.job_id,
        status=job.status,
        share_id=job.share_id,
        source=job.source,
        error_message=job.error_message,
        recipe=recipe,
        created_at=job.created_at.isoformat(),
        updated_at=job.updated_at.isoformat(),
    )

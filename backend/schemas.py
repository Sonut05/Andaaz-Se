"""Pydantic v2 schemas for the Andaaz Se API."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

EstimationMethod = Literal["stated", "seen_in_video", "inferred"]
ConfidenceLevel = Literal["high", "medium", "low"]


class HealthResponse(BaseModel):
    """Response model for the API health check endpoint."""

    status: str = Field(default="ok")
    service: str = Field(default="andaaz-se-api")
    gemini_configured: bool = Field(default=False)
    gemini_model: str | None = Field(default=None)


class Ingredient(BaseModel):
    """Structured ingredient extracted from a cooking video."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, description="Canonical ingredient name.")
    quantity_value: float | None = Field(
        default=None,
        ge=0,
        description="Numeric quantity if known or estimated; null for 'to taste'.",
    )
    unit: str = Field(default="", description="Measurement unit (e.g., tsp, cup, g).")
    original_phrase: str = Field(
        ...,
        min_length=1,
        description="Original spoken or captioned phrase from the video.",
    )
    estimation_method: EstimationMethod = Field(
        ...,
        description="How the quantity was determined.",
    )
    confidence: ConfidenceLevel = Field(
        ...,
        description="Confidence level for the extracted ingredient and quantity.",
    )
    timestamp_seconds: int = Field(
        ...,
        ge=0,
        description="Video timestamp in seconds where the ingredient appears.",
    )

    @field_validator("name", "original_phrase")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Field must not be blank.")
        return value


class Step(BaseModel):
    """Structured cooking step extracted from a cooking video."""

    model_config = ConfigDict(str_strip_whitespace=True)

    number: int = Field(..., ge=1, description="1-based sequential step number.")
    instruction: str = Field(..., min_length=1, description="Clear action to perform.")
    duration_minutes: float | None = Field(
        default=None,
        ge=0,
        description="Estimated step duration in minutes, if applicable.",
    )
    visual_cue: str = Field(
        default="",
        description="Observable visual sign indicating the step is done.",
    )
    original_phrase: str = Field(
        ...,
        min_length=1,
        description="Original spoken or captioned phrase from the video.",
    )
    timestamp_seconds: int = Field(
        ...,
        ge=0,
        description="Video timestamp in seconds where the step starts.",
    )

    @field_validator("instruction", "original_phrase")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Field must not be blank.")
        return value


class Recipe(BaseModel):
    """Complete structured recipe schema for Andaaz Se."""

    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(..., min_length=1, description="Recipe title.")
    description: str = Field(default="", description="Short summary of the dish.")
    servings: int = Field(..., ge=1, description="Estimated number of servings.")
    prep_time_minutes: int = Field(
        ...,
        ge=0,
        description="Preparation time in minutes.",
    )
    cook_time_minutes: int = Field(
        ...,
        ge=0,
        description="Cooking time in minutes.",
    )
    language_detected: str = Field(
        ...,
        min_length=1,
        description="Primary language detected in the video.",
    )
    ingredients: list[Ingredient] = Field(default_factory=list)
    steps: list[Step] = Field(default_factory=list)
    dadi_tips: list[str] = Field(
        default_factory=list,
        description="Practical traditional cooking tips and adjustments.",
    )

    @field_validator("title", "language_detected")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Field must not be blank.")
        return value


class VideoUploadResponse(BaseModel):
    """Response model for Phase 2 video upload validation workflow."""

    status: Literal["validated"] = "validated"
    message: str
    filename: str
    content_type: str
    size_bytes: int = Field(..., gt=0)
    temp_file_cleaned: bool
    gemini_processed: bool = False


class ErrorResponse(BaseModel):
    """Standard JSON error payload."""

    detail: str


class UserRegisterRequest(BaseModel):
    """Payload to create a new user account."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=120)
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name must not be blank.")
        return value.strip()

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        local, sep, domain = cleaned.partition("@")
        if not sep or not local or "." not in domain or " " in cleaned:
            raise ValueError("Please provide a valid email address.")
        return cleaned


class UserLoginRequest(BaseModel):
    """Payload to sign into an existing account."""

    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class UserResponse(BaseModel):
    """Safe public representation of a user account (never exposes password hash)."""

    id: int
    name: str
    email: str
    created_at: str


class AuthResponse(BaseModel):
    """Authentication response carrying bearer JWT and user profile."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class SaveRecipeRequest(BaseModel):
    """Payload to manually save a recipe into the authenticated user's cookbook."""

    recipe: Recipe
    source: str = Field(default="gemini", max_length=32)
    video_hash: str | None = Field(default=None, max_length=64)


class SavedRecipeSummary(BaseModel):
    """Lightweight cookbook entry returned in history listings."""

    share_id: str
    title: str
    language_detected: str
    servings: int
    prep_time_minutes: int
    cook_time_minutes: int
    source: str
    created_at: str
    is_owner: bool = False


class SavedRecipeDetail(SavedRecipeSummary):
    """Full persisted recipe returned for shareable links and cookbook view."""

    recipe: Recipe


class PresignUploadRequest(BaseModel):
    """Request payload for a direct browser-to-S3 presigned PUT upload URL."""

    model_config = ConfigDict(str_strip_whitespace=True)

    filename: str = Field(..., min_length=1, max_length=255)
    content_type: str = Field(..., min_length=1, max_length=100)
    file_size: int | None = Field(default=None, ge=0)


class PresignUploadResponse(BaseModel):
    """Short-lived S3 presigned upload details."""

    upload_url: str
    s3_key: str
    bucket: str
    region: str
    content_type: str
    expires_in: int
    required_headers: dict[str, str]


class CreateJobRequest(BaseModel):
    """Request payload to queue an uploaded S3 video for background extraction."""

    model_config = ConfigDict(str_strip_whitespace=True)

    s3_key: str = Field(..., min_length=1, max_length=512)
    filename: str = Field(..., min_length=1, max_length=255)
    content_type: str = Field(..., min_length=1, max_length=100)


class JobStatusResponse(BaseModel):
    """Status payload for a background SQS video-processing job."""

    job_id: str
    status: Literal["pending", "processing", "completed", "failed"]
    share_id: str | None = None
    source: str | None = None
    error_message: str | None = None
    recipe: Recipe | None = None
    created_at: str
    updated_at: str

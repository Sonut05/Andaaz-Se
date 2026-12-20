"""AWS integration module for Andaaz Se (S3, SQS, Secrets Manager, CloudWatch logs).

Uses the default boto3 credential chain so:
- Locally / on Render: reads AWS_ACCESS_KEY_ID & AWS_SECRET_ACCESS_KEY from env (optional).
- On ECS Fargate (Phase 6+): uses the attached IAM Task Role with zero static keys.
"""

import hashlib
import json
import logging
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

logger = logging.getLogger("andaaz_se.aws")

ALLOWED_VIDEO_EXTENSIONS: frozenset[str] = frozenset({".mp4", ".mov", ".webm"})
ALLOWED_VIDEO_CONTENT_TYPES: frozenset[str] = frozenset(
    {"video/mp4", "video/quicktime", "video/webm"}
)
MAX_UPLOAD_SIZE_BYTES: int = 100 * 1024 * 1024  # 100 MB
DEFAULT_PRESIGN_EXPIRY_SECONDS: int = 900  # 15 min
STREAM_CHUNK_BYTES: int = 1024 * 1024  # 1 MB


class AwsServiceError(RuntimeError):
    """Domain error with safe HTTP status code and user-friendly message."""

    def __init__(self, user_message: str, status_code: int = 502) -> None:
        super().__init__(user_message)
        self.user_message = user_message
        self.status_code = status_code


class AwsConfigError(AwsServiceError):
    """Raised when required AWS environment variables are missing."""

    def __init__(self, user_message: str) -> None:
        super().__init__(user_message=user_message, status_code=503)


def get_aws_region() -> str:
    return os.getenv("AWS_REGION", "ap-south-1").strip() or "ap-south-1"


def get_s3_bucket() -> str | None:
    bucket = os.getenv("AWS_S3_BUCKET", "").strip()
    if not bucket or bucket == "your_private_s3_bucket_name":
        return None
    return bucket


def get_sqs_queue_url() -> str | None:
    url = os.getenv("AWS_SQS_QUEUE_URL", "").strip()
    if not url or url == "your_sqs_queue_url":
        return None
    return url


def is_s3_configured() -> bool:
    return get_s3_bucket() is not None


def is_sqs_configured() -> bool:
    return get_sqs_queue_url() is not None


def get_s3_client() -> Any:
    return boto3.client("s3", region_name=get_aws_region())


def get_sqs_client() -> Any:
    return boto3.client("sqs", region_name=get_aws_region())


def get_secrets_client() -> Any:
    return boto3.client("secretsmanager", region_name=get_aws_region())


# ---------------------------------------------------------------------------
# Phase 8: Structured CloudWatch JSON Logging & Secrets Manager
# ---------------------------------------------------------------------------


class JsonLogFormatter(logging.Formatter):
    """Minimal JSON formatter ideal for AWS CloudWatch Logs Insights."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging() -> None:
    """Configure structured JSON logging when LOG_FORMAT=json (CloudWatch-ready)."""
    log_level = os.getenv("LOG_LEVEL", "INFO").upper()
    log_format = os.getenv("LOG_FORMAT", "text").strip().lower()
    root_logger = logging.getLogger()
    root_logger.setLevel(getattr(logging, log_level, logging.INFO))

    if log_format == "json":
        handler = logging.StreamHandler()
        handler.setFormatter(JsonLogFormatter())
        root_logger.handlers = [handler]


def load_secrets_from_aws() -> bool:
    """Load JSON key/value secrets from AWS Secrets Manager into os.environ.

    Only runs when AWS_SECRETS_MANAGER_SECRET_NAME is configured.
    Never overwrites variables already explicitly set in the environment.
    """
    secret_name = os.getenv("AWS_SECRETS_MANAGER_SECRET_NAME", "").strip()
    if not secret_name:
        return False

    try:
        client = get_secrets_client()
        response = client.get_secret_value(SecretId=secret_name)
        secret_string = response.get("SecretString")
        if not secret_string:
            return False
        parsed = json.loads(secret_string)
        if not isinstance(parsed, dict):
            return False
        loaded = 0
        for key, value in parsed.items():
            if isinstance(key, str) and value is not None and not os.getenv(key):
                os.environ[key] = str(value)
                loaded += 1
        logger.info("Loaded %d environment keys from AWS Secrets Manager.", loaded)
        return True
    except (BotoCoreError, ClientError, json.JSONDecodeError) as exc:
        logger.warning("Failed to load AWS Secrets Manager secret (%s).", type(exc).__name__)
        return False


# ---------------------------------------------------------------------------
# Phase 2: S3 Presigned URLs, Validation & Secure Storage
# ---------------------------------------------------------------------------


def validate_s3_upload_request(
    filename: str,
    content_type: str,
    file_size: int | None = None,
) -> tuple[str, str, str]:
    """Validate requested direct S3 upload metadata."""
    safe_name = Path((filename or "").strip()).name
    if not safe_name:
        raise AwsServiceError("A valid video filename is required.", status_code=400)

    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise AwsServiceError(
            "Unsupported video format. Please upload an MP4, MOV, or WEBM file.",
            status_code=415,
        )

    normalized_mime = (content_type or "").split(";", 1)[0].strip().lower()
    if normalized_mime not in ALLOWED_VIDEO_CONTENT_TYPES:
        raise AwsServiceError(
            "Unsupported content type. Allowed: video/mp4, video/quicktime, video/webm.",
            status_code=415,
        )

    if file_size is not None:
        if file_size <= 0:
            raise AwsServiceError(
                "Uploaded file is empty. Please choose a non-empty video.",
                status_code=400,
            )
        if file_size > MAX_UPLOAD_SIZE_BYTES:
            raise AwsServiceError(
                "Uploaded video exceeds the maximum allowed size of 100 MB.",
                status_code=413,
            )

    return safe_name, ext, normalized_mime


def build_s3_key(filename: str) -> str:
    """Build a collision-free, sanitized S3 object key under uploads/."""
    ext = Path(Path(filename).name).suffix.lower() or ".mp4"
    return f"uploads/{uuid.uuid4().hex}{ext}"


def create_presigned_upload_url(
    filename: str,
    content_type: str,
    file_size: int | None = None,
    expires_in: int = DEFAULT_PRESIGN_EXPIRY_SECONDS,
) -> dict[str, Any]:
    """Generate a short-lived S3 presigned PUT URL for direct browser upload."""
    bucket = get_s3_bucket()
    if not bucket:
        raise AwsConfigError(
            "AWS S3 is not configured. Set AWS_S3_BUCKET and AWS_REGION in backend/.env."
        )

    safe_name, _, normalized_mime = validate_s3_upload_request(
        filename=filename,
        content_type=content_type,
        file_size=file_size,
    )
    s3_key = build_s3_key(safe_name)

    try:
        client = get_s3_client()
        upload_url = client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": bucket,
                "Key": s3_key,
                "ContentType": normalized_mime,
                "ServerSideEncryption": "AES256",
            },
            ExpiresIn=expires_in,
        )
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Failed to generate S3 presigned upload URL (%s).", type(exc).__name__)
        raise AwsServiceError(
            "Unable to prepare cloud video upload right now. Please try again.",
            status_code=502,
        ) from exc

    return {
        "upload_url": upload_url,
        "s3_key": s3_key,
        "bucket": bucket,
        "region": get_aws_region(),
        "content_type": normalized_mime,
        "expires_in": expires_in,
        "required_headers": {
            "Content-Type": normalized_mime,
            "x-amz-server-side-encryption": "AES256",
        },
    }


def create_presigned_download_url(
    s3_key: str,
    expires_in: int = DEFAULT_PRESIGN_EXPIRY_SECONDS,
) -> str:
    """Generate a short-lived S3 presigned GET URL for private video playback."""
    bucket = get_s3_bucket()
    if not bucket:
        raise AwsConfigError("AWS S3 is not configured.")
    if not s3_key.startswith("uploads/"):
        raise AwsServiceError("Invalid S3 object key.", status_code=400)

    try:
        client = get_s3_client()
        return client.generate_presigned_url(
            ClientMethod="get_object",
            Params={"Bucket": bucket, "Key": s3_key},
            ExpiresIn=expires_in,
        )
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Failed to generate S3 presigned download URL (%s).", type(exc).__name__)
        raise AwsServiceError("Unable to generate video access link.", status_code=502) from exc


# ---------------------------------------------------------------------------
# Phase 3: Retrieve Video from S3 for Gemini Processing & Cleanup
# ---------------------------------------------------------------------------


def download_s3_object_to_temp(s3_key: str) -> tuple[Path, str]:
    """Stream a private S3 video to a secure local temp file and compute its SHA-256 hash."""
    bucket = get_s3_bucket()
    if not bucket:
        raise AwsConfigError("AWS S3 is not configured.")
    if not s3_key.startswith("uploads/"):
        raise AwsServiceError("Invalid S3 object key.", status_code=400)

    suffix = Path(s3_key).suffix.lower() or ".mp4"
    temp_path: Path | None = None
    digest = hashlib.sha256()
    total_bytes = 0

    try:
        client = get_s3_client()
        obj = client.get_object(Bucket=bucket, Key=s3_key)
        body = obj["Body"]

        with tempfile.NamedTemporaryFile(
            mode="wb",
            delete=False,
            suffix=suffix,
            prefix="andaaz_s3_",
        ) as temp_file:
            temp_path = Path(temp_file.name)
            while True:
                chunk = body.read(STREAM_CHUNK_BYTES)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_UPLOAD_SIZE_BYTES:
                    raise AwsServiceError(
                        "Uploaded video exceeds the maximum allowed size of 100 MB.",
                        status_code=413,
                    )
                digest.update(chunk)
                temp_file.write(chunk)

        if total_bytes == 0:
            raise AwsServiceError("The uploaded S3 video file is empty.", status_code=400)

        return temp_path, digest.hexdigest()
    except AwsServiceError:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        raise
    except ClientError as exc:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        code = exc.response.get("Error", {}).get("Code", "")
        if code in ("NoSuchKey", "404"):
            raise AwsServiceError("Uploaded video was not found in S3.", status_code=404) from exc
        logger.warning("S3 download failed (%s).", code or type(exc).__name__)
        raise AwsServiceError("Unable to read video from S3 storage.", status_code=502) from exc
    except Exception as exc:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        logger.warning("Unexpected S3 download error (%s).", type(exc).__name__)
        raise AwsServiceError("Unable to read video from S3 storage.", status_code=502) from exc


def delete_s3_object(s3_key: str | None) -> bool:
    """Safely delete a temporary S3 video object without masking primary errors."""
    if not s3_key or not s3_key.startswith("uploads/"):
        return True
    bucket = get_s3_bucket()
    if not bucket:
        return False
    try:
        client = get_s3_client()
        client.delete_object(Bucket=bucket, Key=s3_key)
        return True
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Failed to delete S3 object %s (%s).", s3_key, type(exc).__name__)
        return False


# ---------------------------------------------------------------------------
# Phase 4: SQS Background Processing Queue
# ---------------------------------------------------------------------------


def enqueue_video_job(
    job_id: str,
    s3_key: str,
    filename: str,
    content_type: str,
    user_id: int | None = None,
) -> str | None:
    """Push a video recipe-extraction job onto Amazon SQS."""
    queue_url = get_sqs_queue_url()
    if not queue_url:
        raise AwsConfigError(
            "AWS SQS is not configured. Set AWS_SQS_QUEUE_URL in backend/.env."
        )

    message_body = json.dumps(
        {
            "job_id": job_id,
            "s3_key": s3_key,
            "filename": filename,
            "content_type": content_type,
            "user_id": user_id,
        }
    )

    try:
        client = get_sqs_client()
        response = client.send_message(QueueUrl=queue_url, MessageBody=message_body)
        return response.get("MessageId")
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Failed to enqueue SQS job %s (%s).", job_id, type(exc).__name__)
        raise AwsServiceError(
            "Unable to queue video processing job right now. Please try again.",
            status_code=502,
        ) from exc


def receive_job_messages(
    max_messages: int = 1,
    wait_time_seconds: int = 20,
) -> list[dict[str, Any]]:
    """Long-poll Amazon SQS for pending background video jobs."""
    queue_url = get_sqs_queue_url()
    if not queue_url:
        raise AwsConfigError("AWS SQS is not configured.")
    client = get_sqs_client()
    response = client.receive_message(
        QueueUrl=queue_url,
        MaxNumberOfMessages=max_messages,
        WaitTimeSeconds=wait_time_seconds,
    )
    return response.get("Messages", [])


def delete_sqs_message(receipt_handle: str) -> bool:
    """Acknowledge and remove a processed message from SQS."""
    queue_url = get_sqs_queue_url()
    if not queue_url:
        return False
    try:
        client = get_sqs_client()
        client.delete_message(QueueUrl=queue_url, ReceiptHandle=receipt_handle)
        return True
    except (BotoCoreError, ClientError) as exc:
        logger.warning("Failed to delete SQS message (%s).", type(exc).__name__)
        return False

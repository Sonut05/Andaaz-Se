"""Background SQS worker service for Andaaz Se (AWS Phases 3 & 4).

Run locally or as a separate ECS Fargate service:
    python worker.py
"""

import json
import logging
import signal
import time
from pathlib import Path

from dotenv import load_dotenv
from pydantic import ValidationError
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError

load_dotenv(Path(__file__).resolve().parent / ".env")

import aws_service  # noqa: E402

aws_service.load_secrets_from_aws()
aws_service.configure_logging()

import database  # noqa: E402
import gemini_service  # noqa: E402
from schemas import Recipe  # noqa: E402

logger = logging.getLogger("andaaz_se.worker")
_running = True


def _handle_stop_signal(_signum: int, _frame: object) -> None:
    global _running
    logger.info("Shutdown signal received; stopping worker loop after current job.")
    _running = False


def _save_recipe_for_job(
    db,
    recipe: Recipe,
    *,
    user_id: int | None,
    video_hash: str,
    source: str,
) -> database.SavedRecipe:
    if user_id is not None:
        existing_user = db.scalars(
            select(database.SavedRecipe)
            .where(
                database.SavedRecipe.user_id == user_id,
                database.SavedRecipe.video_hash == video_hash,
            )
            .order_by(desc(database.SavedRecipe.created_at))
        ).first()
        if existing_user is not None:
            return existing_user
    elif source == "cache":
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

    for _ in range(5):
        record = database.SavedRecipe(
            share_id=database.generate_share_id(8),
            user_id=user_id,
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
    raise RuntimeError("Could not generate a unique share_id for job result.")


def process_job_record(job_id: str) -> database.JobRecord | None:
    """Download job video from S3, check cache, run Gemini, persist result, and clean up."""
    db = database.SessionLocal()
    temp_path: Path | None = None
    s3_key: str | None = None

    try:
        job = db.get(database.JobRecord, job_id)
        if job is None:
            logger.warning("Job %s not found in database.", job_id)
            return None

        s3_key = job.s3_key
        job.status = "processing"
        job.error_message = None
        job.updated_at = database.utcnow()
        db.commit()

        # 1. Stream video from private S3 to secure local temp file + compute SHA-256
        temp_path, video_hash = aws_service.download_s3_object_to_temp(s3_key)
        job.video_hash = video_hash
        job.updated_at = database.utcnow()
        db.commit()

        # 2. Check SHA-256 video cache before calling Gemini
        cached_entry = db.get(database.VideoCache, video_hash)
        recipe: Recipe | None = None
        source = "gemini"

        if cached_entry is not None:
            try:
                recipe = Recipe.model_validate(cached_entry.recipe_json)
                cached_entry.hit_count += 1
                cached_entry.last_accessed_at = database.utcnow()
                db.commit()
                source = "cache"
            except ValidationError:
                db.delete(cached_entry)
                db.commit()

        # 3. Cache miss — analyze via existing Gemini service
        if recipe is None:
            recipe = gemini_service.analyze_video(
                file_path=temp_path,
                mime_type=job.content_type,
                display_name=job.filename,
            )
            db.add(
                database.VideoCache(
                    video_hash=video_hash,
                    model_name=gemini_service.get_model_name() or "unknown",
                    recipe_json=recipe.model_dump(),
                    hit_count=0,
                )
            )
            try:
                db.commit()
            except IntegrityError:
                db.rollback()

        saved = _save_recipe_for_job(
            db,
            recipe,
            user_id=job.user_id,
            video_hash=video_hash,
            source=source,
        )

        job.status = "completed"
        job.share_id = saved.share_id
        job.source = source
        job.updated_at = database.utcnow()
        db.commit()
        db.refresh(job)
        logger.info("Job %s completed (source=%s, share_id=%s).", job_id, source, saved.share_id)
        return job

    except (gemini_service.GeminiServiceError, aws_service.AwsServiceError) as exc:
        logger.warning("Job %s failed (%s).", job_id, type(exc).__name__)
        job = db.get(database.JobRecord, job_id)
        if job is not None:
            job.status = "failed"
            job.error_message = exc.user_message[:500]
            job.updated_at = database.utcnow()
            db.commit()
            db.refresh(job)
        return job
    except Exception:
        logger.exception("Unexpected worker error while processing job %s.", job_id)
        job = db.get(database.JobRecord, job_id)
        if job is not None:
            job.status = "failed"
            job.error_message = "An unexpected error occurred while processing the video."
            job.updated_at = database.utcnow()
            db.commit()
            db.refresh(job)
        return job
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        # Always remove temporary video from S3 once processing finishes or fails
        aws_service.delete_s3_object(s3_key)
        db.close()


def run_worker_loop() -> None:
    """Long-poll SQS and process jobs until SIGINT/SIGTERM is received."""
    signal.signal(signal.SIGINT, _handle_stop_signal)
    signal.signal(signal.SIGTERM, _handle_stop_signal)
    database.init_db()
    logger.info("Andaaz Se SQS worker started (region=%s).", aws_service.get_aws_region())

    while _running:
        try:
            messages = aws_service.receive_job_messages(
                max_messages=1, wait_time_seconds=20
            )
            for msg in messages:
                receipt_handle = msg.get("ReceiptHandle", "")
                try:
                    body = json.loads(msg.get("Body", "{}"))
                    job_id = body.get("job_id")
                    if job_id:
                        process_job_record(job_id)
                except json.JSONDecodeError:
                    logger.warning("Discarding malformed SQS message.")
                finally:
                    if receipt_handle:
                        aws_service.delete_sqs_message(receipt_handle)
        except Exception:
            logger.exception("Worker loop error; retrying in 5s.")
            time.sleep(5)

    logger.info("Worker stopped cleanly.")


if __name__ == "__main__":
    run_worker_loop()

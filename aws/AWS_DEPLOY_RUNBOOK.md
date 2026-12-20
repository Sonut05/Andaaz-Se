# AWS Phases 2–8 Deployment Runbook (Andaaz Se)

All application code is already built and verified. Use these exact commands to provision each AWS layer when ready.

---

## Phase 2 & 3 — S3 Presigned Uploads + Gemini Retrieval
Implemented in `backend/aws_service.py` and `backend/main.py`:
- `POST /api/aws/presign-upload` → returns short-lived SSE-S3 `PUT` presigned URL under `uploads/<uuid>.<ext>`.
- `aws_service.download_s3_object_to_temp()` streams S3 videos with SHA-256 hashing directly into `gemini_service.analyze_video()`.
- Existing `POST /api/process-video` continues working unchanged for Vercel/Render.

## Phase 4 — SQS Queue & Background Worker
1. Create standard SQS queue **`andaaz-se-jobs`** in `ap-south-1` (Visibility timeout: `300s`, Receive message wait time: `20s`, optional DLQ after 3 receives).
2. Set `AWS_SQS_QUEUE_URL` in env.
3. Endpoints:
   - `POST /api/aws/jobs` (`202 Accepted`) → creates `JobRecord` in DB & pushes to SQS.
   - `GET /api/aws/jobs/{job_id}` → polls `pending` → `processing` → `completed` (includes validated `recipe` & `share_id`) or `failed`.
4. Worker runs via: `python worker.py` (gracefully handles `SIGTERM` on ECS Fargate).

## Phase 5 — Amazon RDS PostgreSQL
1. Create RDS PostgreSQL (`db.t4g.micro`, Free Tier eligible, same VPC & region `ap-south-1`).
2. Store connection string in Secrets Manager as `DATABASE_URL` (`postgresql://user:pass@endpoint:5432/andaazse`).
3. SQLAlchemy automatically normalizes `postgresql://` → `postgresql+psycopg://`, uses `pool_pre_ping=True`, and creates `users`, `saved_recipes`, `video_cache`, and `processing_jobs` on startup.

## Phase 6 — Dockerize & Deploy to ECS Fargate
```powershell
# 1. Create ECR repository
aws ecr create-repository --repository-name andaaz-se-backend --region ap-south-1

# 2. Authenticate Docker, build, tag, and push
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin YOUR-ACCOUNT-ID.dkr.ecr.ap-south-1.amazonaws.com
docker build -t andaaz-se-backend ./backend
docker tag andaaz-se-backend:latest YOUR-ACCOUNT-ID.dkr.ecr.ap-south-1.amazonaws.com/andaaz-se-backend:latest
docker push YOUR-ACCOUNT-ID.dkr.ecr.ap-south-1.amazonaws.com/andaaz-se-backend:latest

# 3. Create CloudWatch log groups
aws logs create-log-group --log-group-name /ecs/andaaz-se-api --region ap-south-1
aws logs create-log-group --log-group-name /ecs/andaaz-se-worker --region ap-south-1

# 4. Register task definitions (replace placeholders first)
aws ecs register-task-definition --cli-input-json file://aws/ecs-task-api.json
aws ecs register-task-definition --cli-input-json file://aws/ecs-task-worker.json
```
Put an **Application Load Balancer (HTTPS via ACM)** in front of the `andaaz-se-api` ECS service (health check `/api/health`).

## Phase 7 — Frontend on S3 + CloudFront (HTTPS)
1. Create private S3 bucket `andaaz-se-frontend-<unique>` (Block Public Access **ON**).
2. Build with your API domain:
   ```powershell
   cd frontend
   $env:VITE_API_URL="https://api.yourdomain.com"
   npm run build
   aws s3 sync dist/ s3://andaaz-se-frontend-<unique> --delete
   ```
3. Create CloudFront distribution pointing to the S3 bucket using **Origin Access Control (OAC)**, **Redirect HTTP to HTTPS**, and custom ACM SSL cert.
4. Add CloudFront **Custom Error Responses** so React Router URLs (`/recipe/abc123`, `/cookbook`, `/login`) work on refresh:
   - `403` → Response page `/index.html`, HTTP code `200`
   - `404` → Response page `/index.html`, HTTP code `200`
5. Add your CloudFront URL to `CORS_ORIGINS` (ECS task env) and `aws/s3-cors.json`.

## Phase 8 — Security & Monitoring
- Attach [iam-policy-production.json](./iam-policy-production.json) to `AndaazSeTaskRole` (no static access keys on Fargate!).
- Store `GEMINI_API_KEY`, `DATABASE_URL`, and `JWT_SECRET_KEY` inside AWS Secrets Manager secret `andaaz-se/prod`.
- Structured JSON logs (`LOG_FORMAT=json`) flow automatically to CloudWatch Logs (`/ecs/andaaz-se-api`, `/ecs/andaaz-se-worker`).
- Recommended CloudWatch Alarms: SQS `ApproximateNumberOfMessagesVisible > 10`, ALB `HTTPCode_Target_5XX_Count > 5`, ECS CPU/Memory `> 80%`.

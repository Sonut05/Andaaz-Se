# AWS Phase 1 — Foundation Setup Guide (Andaaz Se)

This guide sets up the AWS foundation **without changing or breaking** your existing Vercel + Render + Supabase deployment.

---

## 1. AWS Account Safety First (5 minutes)

1. Sign in to the [AWS Management Console](https://console.aws.amazon.com/).
2. **Enable MFA** on your root account (**Account menu → Security credentials → Multi-factor authentication**).
3. **Create a Budget Alert** so you never get surprise charges:
   - Go to **Billing and Cost Management → Budgets → Create budget**
   - Choose **Zero-spend budget** (or Monthly cost budget = `$5`), and enter your email for alerts.
4. **Never use your root account access keys** in application code or `.env`.

---

## 2. Choose Your AWS Region

Pick **one** region and keep S3, SQS, RDS, and ECS in the **same region** for lowest latency and zero cross-region transfer fees:

- Recommended for India: **`ap-south-1`** (Asia Pacific — Mumbai)
- Alternative: **`us-east-1`** (N. Virginia)

---

## 3. Create the Private S3 Bucket (Video Storage)

1. Go to **S3 → Create bucket**.
2. **Bucket name:** globally unique, lowercase, e.g. `andaaz-se-videos-<your-initials-or-number>`
3. **AWS Region:** same region selected above (e.g., `ap-south-1`).
4. **Object Ownership:** ACLs disabled (recommended).
5. **Block Public Access:** keep **Block all public access = ON** (videos are accessed securely via short-lived presigned URLs in Phase 2).
6. **Bucket Versioning:** Disabled (for temporary uploads; keeps costs low).
7. **Default encryption:** Server-side encryption with Amazon S3 managed keys (**SSE-S3**).
8. Click **Create bucket**.

### Apply CORS (required for Phase 2 browser presigned PUT uploads)
- Open your bucket → **Permissions → Cross-origin resource sharing (CORS) → Edit**
- Paste [s3-cors.json](./s3-cors.json), replacing `https://YOUR-PRODUCTION-FRONTEND-DOMAIN` with your real Vercel/CloudFront domain (no trailing slash).

### Apply Lifecycle Rule (auto-delete temp videos & save cost)
- Open your bucket → **Management → Create lifecycle rule**
- Or via AWS CLI:
  ```powershell
  aws s3api put-bucket-lifecycle-configuration `
    --bucket YOUR-BUCKET-NAME `
    --lifecycle-configuration file://aws/s3-lifecycle.json
  ```
- This automatically deletes `uploads/*` objects after **7 days** and aborts incomplete multipart uploads after **1 day**.

---

## 4. Create IAM Policy & User (Local / Render Phase 2)

1. Go to **IAM → Policies → Create policy → JSON**.
2. Paste [iam-policy-least-privilege.json](./iam-policy-least-privilege.json), replacing `YOUR-BUCKET-NAME` with your actual bucket name (in both ARNs).
3. Name it `AndaazSeS3UploadsPolicy` and click **Create policy**.
4. Go to **IAM → Users → Create user**:
   - Name: `andaaz-se-backend-dev`
   - Do **not** grant Console access (programmatic only).
   - Attach existing policy directly → select **`AndaazSeS3UploadsPolicy`**.
5. Open the user → **Security credentials → Create access key → Application running outside AWS**.
6. Copy `Access key ID` and `Secret access key` **once** directly into your gitignored `backend/.env` (never paste or commit them!).

*(Note: In Phase 6 on ECS Fargate, we will switch to an **IAM Task Role** so no static access keys are needed in production!)*

---

## 5. Install AWS CLI (Optional, recommended)

On Windows PowerShell:
```powershell
winget install -e --id Amazon.AWSCLI
```
Restart your terminal and verify:
```powershell
aws --version
aws configure
# Enter your IAM user's Access Key ID, Secret Access Key, region (ap-south-1), output: json
aws s3 ls s3://YOUR-BUCKET-NAME
```

---

## 6. Configure `backend/.env` (Local Only — Gitignored)

Add these optional variables (documented in `backend/.env.example`):

```env
AWS_REGION=ap-south-1
AWS_S3_BUCKET=YOUR-BUCKET-NAME
AWS_ACCESS_KEY_ID=your_iam_access_key_id
AWS_SECRET_ACCESS_KEY=your_iam_secret_access_key
```

---

## Phase 1 Completion Checklist

- [ ] Root account MFA enabled & billing budget alert created
- [ ] Single AWS region chosen (e.g., `ap-south-1`)
- [ ] Private S3 bucket created (Block Public Access ON, SSE-S3 encryption)
- [ ] `s3-cors.json` applied with your frontend origin
- [ ] `s3-lifecycle.json` applied (`uploads/` expires in 7 days)
- [ ] Least-privilege IAM policy `AndaazSeS3UploadsPolicy` attached to `andaaz-se-backend-dev`
- [ ] Credentials placed **only** in gitignored `backend/.env` (never committed)

Once you confirm Phase 1 is ready (and share only your **region** and **bucket name** — **never** paste your AWS secret key!), we will move to **Phase 2 — S3 Integration** (`boto3`, presigned upload URLs, direct browser-to-S3 uploads).

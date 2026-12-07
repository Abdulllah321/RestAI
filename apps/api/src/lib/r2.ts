import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

// Native R2 binding for Cloudflare Workers (injected via worker.ts -> configureR2Bucket).
let _r2Bucket: R2Bucket | null = null;

export function configureR2Bucket(bucket: R2Bucket | undefined) {
  if (bucket) _r2Bucket = bucket;
}

export function isR2Configured(): boolean {
  return Boolean(
    _r2Bucket ||
      (process.env.R2_ACCOUNT_ID &&
        process.env.R2_ACCESS_KEY_ID &&
        process.env.R2_SECRET_ACCESS_KEY),
  );
}

let _s3: S3Client | null = null;

function getS3(): S3Client {
  if (!_s3) {
    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new Error(
        "R2 credentials not configured (R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY)",
      );
    }
    _s3 = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return _s3;
}

async function resolveLocalPath(key: string): Promise<string> {
  const path = await import("node:path");
  const normalized = key.replace(/\\/g, "/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    normalized.includes("\0") ||
    normalized.split("/").some((seg) => seg === ".." || seg === ".")
  ) {
    throw new Error("Invalid upload key");
  }
  const baseDir = path.resolve(process.cwd(), ".local-uploads");
  const full = path.resolve(baseDir, normalized);
  if (!full.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid upload path");
  }
  return full;
}

function contentTypeFromKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "application/octet-stream";
}

export async function uploadToR2(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
) {
  if (_r2Bucket) {
    await _r2Bucket.put(key, body, { httpMetadata: { contentType } });
    return;
  }
  if (isR2Configured()) {
    const bucket = process.env.R2_BUCKET_NAME || "restai-images";
    await getS3().send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
    );
    return;
  }

  // Local disk fallback when Cloudflare R2 is not configured
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const filePath = await resolveLocalPath(key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, body);
}

export async function deleteFromR2(key: string) {
  if (_r2Bucket) {
    await _r2Bucket.delete(key);
    return;
  }
  if (isR2Configured()) {
    const bucket = process.env.R2_BUCKET_NAME || "restai-images";
    await getS3().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }

  const fs = await import("node:fs/promises");
  const filePath = await resolveLocalPath(key);
  try {
    await fs.unlink(filePath);
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      const notFound = new Error("Not found");
      notFound.name = "NotFound";
      throw notFound;
    }
    throw err;
  }
}

export async function readLocalUpload(
  key: string,
): Promise<{ data: Uint8Array; contentType: string } | null> {
  const fs = await import("node:fs/promises");
  try {
    const filePath = await resolveLocalPath(key);
    const data = await fs.readFile(filePath);
    return { data, contentType: contentTypeFromKey(key) };
  } catch {
    return null;
  }
}

export function getPublicUrl(key: string, requestOrigin?: string): string {
  if (isR2Configured() && process.env.R2_PUBLIC_URL) {
    return `${process.env.R2_PUBLIC_URL}/${key}`;
  }
  const base =
    process.env.API_PUBLIC_URL ||
    requestOrigin ||
    `http://localhost:${process.env.API_PORT || "4001"}`;
  return `${base.replace(/\/$/, "")}/api/uploads/public/${key}`;
}

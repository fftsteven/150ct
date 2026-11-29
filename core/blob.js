// File storage for uploads (Video drop). Any S3-compatible bucket; Cloudflare R2 by default.
// Browsers upload and download straight to the bucket with short-lived signed URLs, so files
// never pass through our functions (Vercel caps request bodies at 4.5 MB).
//
// Env:  R2_ACCOUNT_ID (or S3_ENDPOINT), S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION (default "auto")
// The bucket needs CORS for PUT/GET from the site and a lifecycle rule deleting objects after 30 days.
// Tests, dev.js and the preview swap in a mock via globalThis.__MOCK_BLOB.
//
// SigV4 query-string signing with Web Crypto only, so it runs on Node, Vercel and Workers.

const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hmac(key, s) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(s));
}
// RFC 3986: everything but A-Z a-z 0-9 - _ . ~ is escaped.
const uri = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const amzDate = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

// Pure presign, testable against the AWS reference example.
// path: "/bucket/key" (already a path, each segment is encoded here). query: extra params to sign.
export async function presignUrl({ method, endpoint, path, region, accessKeyId, secretAccessKey, date, expires, query = {} }) {
  const host = new URL(endpoint).host;
  const t = amzDate(date), day = t.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const params = {
    ...query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": t,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": "host",
  };
  const qs = Object.keys(params).sort().map((k) => `${uri(k)}=${uri(params[k])}`).join("&");
  const canonPath = path.split("/").map(uri).join("/");
  const canon = [method, canonPath, qs, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", t, scope, await sha256(canon)].join("\n");
  let k = await hmac("AWS4" + secretAccessKey, day);
  for (const part of [region, "s3", "aws4_request"]) k = await hmac(k, part);
  const sig = hex(await hmac(k, toSign));
  return `${new URL(endpoint).origin}${canonPath}?${qs}&X-Amz-Signature=${sig}`;
}

function config(env = globalThis.process?.env || {}) {
  const endpoint = env.S3_ENDPOINT || (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
  const { S3_BUCKET: bucket, S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey, region: env.S3_REGION || "auto" };
}

const HOUR = 3600e3;
// attachment with a plain fallback name and the real one (names can be Korean, emoji...).
function disposition(name) {
  const plain = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "").trim() || "clip";
  return `attachment; filename="${plain}"; filename*=UTF-8''${uri(name)}`;
}

function real(c) {
  // Signing time is rounded down to the hour, so the same file gets the same URL for an hour
  // (pages that refresh every few seconds don't reload videos, and browsers can cache).
  const sign = (method, key, { expires = 900, query, stable } = {}) => presignUrl({
    method, endpoint: c.endpoint, path: `/${c.bucket}/${key}`, region: c.region,
    accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey,
    date: stable ? new Date(Math.floor(Date.now() / HOUR) * HOUR) : new Date(),
    expires: stable ? expires + 3600 : expires, query,
  });
  return {
    putUrl: (key) => sign("PUT", key, { expires: 900 }),
    // download: a filename makes the browser save it instead of playing it.
    getUrl: (key, download) => sign("GET", key, {
      expires: 4 * 3600, stable: true,
      query: download ? { "response-content-disposition": disposition(download) } : {},
    }),
    async size(key) {
      const r = await fetch(await sign("HEAD", key), { method: "HEAD" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("Storage HEAD " + r.status);
      return Number(r.headers.get("content-length")) || 0;
    },
    async del(key) {
      const r = await fetch(await sign("DELETE", key), { method: "DELETE" });
      if (!r.ok && r.status !== 404) throw new Error("Storage DELETE " + r.status);
    },
  };
}

// null when uploads aren't set up (the page says so instead of failing halfway).
export function blob(env) {
  if (globalThis.__MOCK_BLOB) return globalThis.__MOCK_BLOB;
  const c = config(env);
  return c ? real(c) : null;
}

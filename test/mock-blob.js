// In-memory stand-in for core/blob.js. Signed URLs point at `base` (dev.js serves /__blob/).
export function mockBlob(base = "http://blob.test/__blob/") {
  const files = new Map();
  return {
    files,
    putUrl: async (key) => `${base}${key}?put=1`,
    getUrl: async (key, download) => `${base}${key}${download ? "?dl=" + encodeURIComponent(download) : ""}`,
    async size(key) { return files.has(key) ? files.get(key).size : null; },
    async del(key) { files.delete(key); },
    // What a browser's PUT does.
    put(key, data, type = "") { files.set(key, { data, type, size: data.length ?? data.size ?? 0 }); },
  };
}

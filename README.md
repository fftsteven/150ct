# 150ct

Small free web apps for getting together. No accounts, no ads, every link deletes itself after the event.

## Layout

```
public/                     static site (Vercel outputDirectory)
  index.html                toy box landing
  shared/shelf.js           shelf tiles, sprites, donate/Discord links  <- edit to launch an app
  shared/app.css            look shared by every app page (each app sets --hero/--acc)
  apps/potluck/             new.html (create/edit), view.html (guest/host), lib.js
  apps/gift/                Gift exchange: new.html (names, draw on create), view.html (tap your name, see your match), lib.js
  apps/eat/                 Where to eat: one page, no link. Places saved in this browser, tick some, send one text
api/links.js, responses.js  Vercel entries; both just call core/handler.js
core/                       platform: link model, expiry, host keys, rate limits, storage
apps/                       server side of each app (validation, responses)
  index.js                  registry
  potluck/server.js
  gift/server.js            the draw; pairs never leave the server, responder ids hidden even from the host
core/unfurl.js              Google Maps share link -> place name (no API key), GET /api/unfurl
core/mcp.js                 MCP server for AI apps, POST /mcp (see below)
core/places.js              Google Places search for Where to eat, GET /api/places (needs GOOGLE_MAPS_API_KEY)
dev.js                      local server, in-memory Redis
scripts/preview.mjs         one-file clickable preview (dist/preview.html)
test/                       node --test
```

## Platform model

Every app is a type of **link**. The platform owns slug, host key, expiry and responses; the app owns its payload.

- `150ct:link:<slug>` JSON `{ v, type, slug, hostHash, plan, owner, createdAt, updatedAt, expiresAt, data }`
- `150ct:resp:<slug>` hash `responderId -> JSON`
- `150ct:rl:<bucket>:<ip hash>:<hour>` rate limits
- Slug: 8 chars, unambiguous alphabet. Host key: 24 chars, stored as SHA-256, sent as `x-host-key`, delivered in the URL hash so it never hits logs.
- Expiry: event date + 30 days (min 7 days, max 400). Policy lives in `core/links.js` `ttlSeconds()`.
- **Plus later:** `plan` (always `"free"`) and `owner` (always `null`) are on every link, expiry is keyed by plan, and `150ct:owner:<id>` is reserved for a dashboard index. Nothing reads them yet.

URLs: `/` landing, `/<type>` create, `/<type>/<slug>` the link. Host link is the same URL with `#host=<key>`.

API (`core/handler.js`):

| | |
|---|---|
| `GET /api/links?slug=&me=` | link + responses (other guests' ids masked unless host) |
| `POST /api/links` `{type, data}` | create, returns `{slug, hostKey}`. 20/hour per IP |
| `PUT /api/links?slug=` `{data}` | edit, host only |
| `DELETE /api/links?slug=` | delete link and responses, host only |
| `POST /api/responses?slug=` `{id, ...}` | save one guest's response. 300/hour per IP |
| `DELETE /api/responses?slug=&id=` | host removes a response |

### Adding an app

1. `apps/<type>/server.js` exporting `type`, `clean`, `eventDate`, `respond`, `view` (see `apps/index.js`), and register it.
2. `public/apps/<type>/new.html` and `view.html`.
3. Two rewrites in `vercel.json`: `/<type>` and `/<type>/:slug`.
4. Flip its tile in `public/shared/shelf.js` to `status: "live"` with `href: "/<type>"`.

## MCP server

`https://150ct.com/mcp` is a remote MCP server (Streamable HTTP, stateless, no auth) so ChatGPT, Claude and other AI apps can make real links. Tools: `create_potluck`, `create_date_poll`, `create_gift_exchange`, `create_registry`, `cups_to_grams`. Each create tool runs the app's own `clean()` and returns a guest link and a `#host=` link. The AI only makes the link; people still claim, vote and draw. Gift pairs are never returned. Rate limit: 300 links per hour per IP (shared by everyone on one AI provider's IPs). When a new app is added, add a tool in `core/mcp.js`. If an ingredient changes on /grams, update `GRAMS` there too (a test checks).

## Run

```
npm install
npm run dev        # http://localhost:3000, in-memory Redis
npm test
npm run preview    # dist/preview.html
```

## Portability

Handlers are web-standard `(Request) => Response`, crypto is Web Crypto, Redis is Upstash over HTTP. Nothing is Vercel-specific except `api/*.js` (3 lines each) and the rewrites in `vercel.json`. To move to Cloudflare: a Worker that calls `handle(request)` for `/api/*`, static assets from `public/`, the same rewrites as `_redirects`, and the Upstash env vars.

## Deploy (Vercel)

1. Import the GitHub repo in Vercel. Framework preset: Other. No build command. `vercel.json` sets the output directory.
2. Storage: connect the Upstash database (`upstash-kv-cyan-notebook`). It provides `KV_REST_API_URL` / `KV_REST_API_TOKEN` (`UPSTASH_REDIS_REST_*` also accepted). Redeploy after connecting. Keys are prefixed `150ct:` so the database can be shared with the old potluck.
2b. Google search for Where to eat (optional): set `GOOGLE_MAPS_API_KEY` (Places API (New) enabled, key restricted to Places API). Without it the page still works with typed names and pasted links.
3. File storage (Video drop): a Cloudflare R2 bucket. Browsers upload and download straight to it with signed URLs (`core/blob.js`); without these env vars the drop page says uploads aren't on yet.
   - Create bucket `150ct-drop`. Settings > CORS policy:
     `[{"AllowedOrigins":["https://150ct.com","https://www.150ct.com"],"AllowedMethods":["GET","PUT","HEAD"],"AllowedHeaders":["content-type"],"ExposeHeaders":["content-length"],"MaxAgeSeconds":86400}]`
   - Settings > Object lifecycle rules: delete objects 30 days after upload (the app hides clips older than that).
   - R2 > Manage API tokens: Object Read & Write, this bucket only.
   - Vercel env: `R2_ACCOUNT_ID`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (`S3_ENDPOINT` + `S3_REGION` instead of the account id for any other S3-compatible store). `npm run dev` uses an in-memory bucket.
4. Domains: add `150ct.com` (primary) and `150ct.app` set to redirect to it. In Namecheap Advanced DNS, remove the parking records and add the A / CNAME records Vercel shows.

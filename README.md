# Leonardo MCP Connector

A small **remote MCP server** that wraps the Leonardo.ai API so Claude / Cowork can use
your Leonardo account (image generation + image-to-video) as a connector. The server makes
the API calls with your key — Claude never sees the key.

Tools exposed:
- `leonardo_generate_image` — create image(s)
- `leonardo_upload_init_image` — upload an external still (e.g. a Higgsfield cloudfront URL) into Leonardo → `initImageId`
- `leonardo_image_to_video` — animate an image (models: MOTION2, MOTION2FAST, VEO3, VEO3FAST, KLING2_1, KLING2_5; supports `endFrameImageId` for start→end keyframe motion)
- `leonardo_get_generation` — poll a generation, returns `imageUrls` / `videoUrls`

Built on Next.js + [`mcp-handler`](https://www.npmjs.com/package/mcp-handler) (Vercel's MCP adapter).

---

## 1. Put it on GitHub
Create a new GitHub repo and push this `leonardo-mcp-connector/` folder to it
(same GitHub→Vercel flow you already use). Do **not** commit `.env` (it's git-ignored).

## 2. Deploy on Vercel
- In Vercel: **Add New → Project → Import** the GitHub repo.
- Framework preset: **Next.js** (auto-detected). Deploy.
- Then **Project → Settings → Environment Variables**, add:
  - `LEONARDO_API_KEY` = your Leonardo API key (app.leonardo.ai → API Access → Create New Key)
  - `CONNECTOR_SECRET` = a long random string (`openssl rand -hex 24`)
- **Redeploy** so the env vars take effect.

Your MCP endpoint is then:  `https://<your-deployment>.vercel.app/api/mcp`

### Cost
- The heavy compute (image/video) runs on **Leonardo** (your 100k credits), not Vercel.
- Vercel only relays small JSON calls; **Hobby tier is free** for personal use and more than
  enough here. Functions stay well under the 60s limit (the tools submit a job and return an
  id — actual rendering happens on Leonardo and is polled separately).

## 3. Connect it in Claude / Cowork
Add a **custom / remote MCP connector** pointing to:
```
https://<your-deployment>.vercel.app/api/mcp
```
Authentication (pick whichever the connector UI supports):
- **Header:** `Authorization: Bearer <CONNECTOR_SECRET>`, or
- **URL with secret:** `https://<your-deployment>.vercel.app/api/mcp?secret=<CONNECTOR_SECRET>`

The `CONNECTOR_SECRET` ensures only you can call it (i.e. only you can spend your credits).

## 4. Security notes
- The Leonardo key lives only in Vercel env vars (encrypted), never in code or chat.
- Keep `CONNECTOR_SECRET` private; rotate it any time by changing the env var + redeploying.
- If you ever want to revoke access entirely, delete the Leonardo key in app.leonardo.ai.

---

## How the animation workflow runs (Song 1)
1. For each final still in `KI_ANIME_STORY/03_bilder/song1/` (served via its URL), call
   `leonardo_upload_init_image(imageUrl)` → `initImageId`.
2. `leonardo_image_to_video({ imageId: initImageId, imageType: "UPLOADED", prompt: <precise per-shot motion>, model, resolution, duration })`.
   - For transformation shots (fist→open hand, light descending), generate an **end-frame**
     still too, upload it, and pass `endFrameImageId` with `model: "KLING2_1"` for exact motion.
3. `leonardo_get_generation(generationId)` until `status` is `COMPLETE`, then read `videoUrls`.
4. Download the clips and montage with the project's ffmpeg pipeline (transitions + the song + loudnorm).

## Local dev (optional)
```
cp .env.example .env.local   # fill in values
npm install
npm run dev                  # endpoint at http://localhost:3000/api/mcp
```

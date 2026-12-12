# NHAC AI Cloud Music setup

This guide configures the first hosted music-generation provider for Craftbyte Studio.

## 1. Prerequisites

- The hosted Craftbyte Studio Worker is deployed from this repository.
- The Worker has the existing R2 bucket binding named `BUCKET`.
- You have a fal.ai account and an API key.
- The account has billing/credits enabled for inference.

## 2. Add the secret

In the hosting platform's Worker deployment settings for `studio.craftbyte.asia`:

1. Open the deployed Worker/service configuration.
2. Open its environment variables and secrets settings.
3. Add a secret named `FAL_KEY`.
4. Paste the fal.ai API key as the secret value.
5. Save and redeploy the Worker.

The repository identifies an R2 binding named `BUCKET`; use the same existing binding. The exact hosting console may differ from Cloudflare's dashboard.

Do not put this key in `.env.example`, frontend JavaScript, localStorage, GitHub, or a browser request.

## 3. Build and deploy

Build the hosted Worker bundle using the repository's normal deployment process. The bundle must include:

- `dist/music.html`
- `dist/music.css`
- `dist/music.js`
- Updated `web/worker.mjs`

The existing `BUCKET` binding is reused. Music jobs and audio objects are written under the authenticated user's R2 prefix.

## 4. Verify

1. Sign in to Craftbyte Studio.
2. Open `https://studio.craftbyte.asia/music`.
3. Submit original lyrics, or select instrumental, and choose a language and style.
4. Confirm the job progresses from queue to completed.
5. Play the result in the browser and download the audio.
6. Sign in as a different user and confirm the first user's job/audio is not visible.

The test file `tests/test_music_web.mjs` mocks fal.ai responses. It does not spend credits or replace a live smoke test.

## 5. Current MVP limits

- Provider: `fal-ai/ace-step` on fal.ai.
- Duration accepted by the UI: 30–180 seconds.
- Languages exposed in the UI: Vietnamese, Mandarin Chinese, Korean, English. Actual pronunciation and singing quality must be reviewed per output.
- The first release generates audio only. It does not yet generate lyrics, select viral hooks, create storyboard images, render a music video, or publish social posts.
- fal.ai inference is metered. Set provider-side spending limits and monitor usage.
- Generated audio is copied into the user's R2 prefix so the app does not depend on a temporary provider URL.
- Review current provider/model terms and rights to lyrics and other inputs before commercial publication.

## 6. Next integration steps

1. Add a provider adapter interface so fal.ai can be replaced by a self-hosted ACE-Step worker.
2. Add lyrics drafting and trend-research agents.
3. Add audio analysis and hook candidate extraction.
4. Add storyboard, image generation, and FFmpeg/CapCut project export.

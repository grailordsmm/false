# false.ai

false.ai is a local generation workspace. It opens to the model picker. Select **Models** to browse the fal.ai catalog and open a playground with the selected model's input controls.

## Getting started

Use [Node.js 26](https://nodejs.org/) and npm 12. The tested versions are listed in `.node-version` and `package.json`.

```sh
npm ci
npm run dev
```

Open [false.ai](http://127.0.0.1:3000). Select **API keys** in the header, choose fal.ai, OpenRouter, or Vercel AI Gateway, and paste an existing inference key. false.ai selects the most recently added eligible key for the chosen provider. `FAL_KEY` in `.env.local` works as a fallback for fal.ai.

false.ai saves credentials under `.false/api-keys` in the current user's local application data directory, or the home directory when local application data is unavailable. Set `FALSE_KEY_DIR` to choose another directory. The API returns only metadata, and removing a key from the page removes its local copy.

Add a fal.ai key to load **Models** and the **Create** picker. The model list and picker search fetch active model pages from fal.ai. Create shows five featured suggestions. fal.ai is the default runner. **Run with** appears when a supported gateway offers the same model variant and mode. The input controls follow the chosen gateway, and compatible values carry over when you switch. Fields that require a public HTTPS URL show that in the form.

When fal.ai publishes a starter example on its playground, false.ai opens with that example's input and reference media. The Result panel shows the matching example result when available, or the reference media when there is no previewable result. Select or start a run to see its result. Catalog thumbnails come from the Models API.

Select **Run** to submit the job to the chosen provider using its saved key. All providers use the same preview and history. The studio saves history in the current browser and resumes checking pending requests when reopened on the same origin. Gateway job references are saved under `.false/video-runs` and use the original provider key for authenticated status and output requests. Set `FALSE_VIDEO_RUN_DIR` to choose another directory. Output URLs supplied by a gateway can expire.

## Assets library

Open **Assets** to browse media, organize manual collections, and create Characters, Props, Environments, Styles, and Scenes with reference images.

Use **Settings → Storage** to add or replace the Cloudflare R2 keys. Use an R2 S3 key with Object Read & Write permission for the target bucket. The app checks that it can list the bucket before saving the credentials locally. Saved keys take effect immediately. `FALSE_R2_ACCOUNT_ID`, `FALSE_R2_BUCKET`, `FALSE_R2_ACCESS_KEY_ID`, and `FALSE_R2_SECRET_ACCESS_KEY` in `.env.local` remain the fallback. The local server lists, uploads, and serves asset files directly under `assets/` in that bucket. Each upload can be up to 100 MiB.

Media uploads, entity reference files, and completed generation files use R2. Opening Assets also copies available existing library files and generated media to R2. An unavailable source file stays pending for a future retry. Entity details, favorites, tags, and manual collections stay in the current browser. File uploads require a working R2 connection.

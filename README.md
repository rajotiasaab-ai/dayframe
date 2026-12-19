# Dayframe

A single-creator animation studio, daily video generator and social publishing queue. Start with the editable 12-second animation. No account or API key is needed to run a local rehearsal.

## Start on Windows

Use Node.js 26, npm and FFmpeg with ffprobe, H.264 and the flite filter on your PATH. This workspace already has the dependencies installed. For a fresh checkout, run `npm.cmd ci` and then `npm.cmd run configure` to create a private `.env.local`. The command leaves an existing file alone.

1. Open PowerShell in this folder.
2. Run `npm.cmd run dev`.
3. Open [Dayframe](http://127.0.0.1:3000) in the same browser each day. Stop the server with Ctrl+C.

## Try the automation first

1. Go to **Automation** and keep **My own lines** selected. Type one short message per line. Choose **Music and narration** for locally synthesized English speech over an original melody.
2. Select **Generate test video**. Open the top entry in **Post queue** and wait for **Review**. Play or download the MP4. Approving a test finishes a rehearsal only.
3. Choose **Manual** for individual posts, **Review** for daily videos requiring approval, or **Automatic** for a daily run without further approval. Rehearsal is the initial delivery setting. Select a time, zone and destinations and save the routine.
4. For live delivery, follow [account and hosting setup](SETUP.md). After connecting accounts, explicitly select **Live** and review the final confirmation. Live automatic mode authorizes recurring public posts. Selecting **Manual** and saving stops future daily runs. Separately scheduled posts stay in the queue.

## Schedule a Google Drive folder on Cloudflare

1. In the production site, open **Google Drive** and connect the account with access to your folder. The separate Google permission is read-only across Drive. Dayframe lists direct MP4 children of the configured folder. Keep the folder private. A default folder can be set through the Cloudflare Pages secret `DAYFRAME_DRIVE_FOLDER`. Otherwise paste the folder URL and select **Load folder**.
2. Click a file to preview it. The oldest eligible video by Google Drive creation time is marked **Next up**. Include only videos you want to post. Use H.264 MP4s up to 90 MB in portrait 9:16 format, 3–60 seconds long. Drive must finish processing the video metadata. Dayframe skips empty days and subfolders.
3. Under **Accounts**, connect YouTube and select a Facebook Page. Return to **Google Drive**. Choose a daily time in IST, the audience, the synthetic content disclosure and a caption template. Confirm **Enable daily posting** only when you are ready for public posts. The schedule covers both existing and future videos. Avoid running the Gemini inbox on the same videos.
4. You may close the browser. The cloud schedule uses encrypted saved connections for the selected accounts. **Pause daily posting** removes that schedule. Disconnecting a social account also pauses it. In-progress uploads can still finish. Pause before switching accounts. Refresh the Drive view to see recent results. Reconnect if permissions expire.

The Drive schedule has its own history. Dayframe reserves each file ID and content checksum before uploading, including when confirmation fails. Check both platforms before manually posting an unconfirmed result. A submitted video may still be processing. The daily check skips runs delayed more than 15 minutes.

For a new deployment, enable the Google Drive API in the Google Cloud project used for YouTube. Configure the read-only Drive scope and authorized users. The callback is the same `/api/connect/google` URL. Configure the existing Pages secrets, including owner protection. Create a dedicated D1 database, set its binding in `wrangler.jsonc` (production only) and `workers/drive/wrangler.jsonc`, and set the worker's SITE to your production origin. Apply `workers/drive/schema.sql` with Wrangler D1 and deploy the Pages site and the clock separately. Run `npx wrangler deploy --config workers/drive/wrangler.jsonc` after clock changes. The clock has no public route. Once per minute it checks for a due schedule, then issues a single-use ticket to the Pages function. Scheduling is off until explicitly enabled.

## Import videos from a Gemini schedule

Leave your Gemini task running. Dayframe reads a local folder you select. It cannot read Gemini chat or download its results for you.

1. Create a dedicated folder such as `Gemini Videos`. Open **Gemini inbox** in desktop Chrome or Edge and choose that folder. Dayframe requests read access only.
2. Start with **Rehearsal**. Click **Start watching**, then save a new MP4 from Gemini to the folder. Check **Recent imports** and **Post queue**. No social account is needed for this test.
3. For public posting, stop watching and connect your YouTube channel and Facebook Page under **Accounts**. See [account setup](SETUP.md). Select destinations, choose approval or automatic publishing, and set the YouTube audience and synthetic media disclosure as appropriate.
4. Choose **On arrival** or the next occurrence of a time in IST. Multiple videos can share a release time. The filename supplies the title. Add `{title}` to the caption template to include it. Select **Start watching** and confirm the destinations. Approval mode waits for you to approve each post in **Post queue**.

Keep the computer awake and the tab open for folder monitoring and Cloudflare publishing. The Cloudflare build stores the queue and videos in that browser. After a reload, select your folder and settings again. **Stop watching** leaves queued posts intact. Cancel those separately in **Post queue**.

Dayframe picks up new or modified MP4s in the selected folder, skipping subfolders and files already present when watching starts. Use **Import existing MP4** for a missed file or a video you rehearsed before switching to live delivery. Identical files already in the queue are skipped even if renamed. Rehearsals and live posts are tracked separately. Use H.264 MP4 files up to 90 MB. With Facebook selected, Dayframe requires vertical 9:16 videos from 3 to 60 seconds.

## Create individual posts

1. Select **New video**. Choose a blank video or copy an existing project. Copies get their own scenes and start without a posting plan.
2. Select a scene to edit the text, illustration, text animation and duration. Drag to reorder or open the scene menu for move, duplicate and delete actions.
3. Choose portrait, square or landscape. Press Play to preview. Each video supports up to 12 scenes, with 1–10 seconds per scene and 100 characters per scene.
4. Use **Export video** to choose a soundtrack and download an MP4. The server renders at 24 fps. Portrait is 720 × 1280, square is 960 × 960 and landscape is 1280 × 720.
5. Use **Plan post** to save a calendar reminder, or **Post** to prepare a delivery. You can also upload a JPEG or H.264 MP4 from **Media library**. To resume an interrupted library upload, select the same unchanged file again in the same browser.
6. Choose the destinations, shared caption, any platform overrides and the posting time. The calendar and individual post times use India Standard Time. The daily routine can run in another time zone.
7. Open **Post queue** to approve, reschedule, cancel or retry failed destinations. Editing a Studio project leaves existing queued snapshots intact. Cancel and replace a queued post to change its media or caption.
8. **Reports** counts live deliveries and failures. Open a completed post and refresh metrics to request available likes and YouTube views. A dash means no count was retrieved.

Studio projects and draft reminders live in this browser. Clearing site data removes them. Queued posts, renders, uploaded files, routines and connections live on the server in `.dayframe`. **Leave the server running and the computer awake** for scheduled work. The browser may be closed. See [SETUP.md](SETUP.md) for always-on hosting and backup instructions.

## Development

- `npm.cmd run check` checks TypeScript.
- `npm.cmd run build:pages` followed by `npm.cmd run test:drive` tests the Drive UI and cloud schedule using Chrome, an in-memory database, and mock providers.
- `npm.cmd run build:pages` followed by `npm.cmd run test:gemini` checks the inbox with Chrome, FFmpeg, a sandbox folder and simulated social accounts.
- `npm.cmd test` runs Playwright against the running server using Chrome and ffprobe. Tests use isolated browser profiles.
- `npm.cmd run test:worker` checks daily generation, account validation and retry handling with simulated provider responses.
- `npm.cmd run build` builds the production app. Run `npm.cmd start` to serve it after stopping the development server.
- After building, `npm.cmd run test:publishing` runs an isolated production server on port 3397 and tests rendering, audio, review, resumable uploads, cancellation and responsive navigation. It uses a temporary database with integrations disabled.

The Next.js UI is in `app/`. Shared drawing and validation code lives in `lib/`. The server starts a background loop in `instrumentation.ts`. See `server/jobs.ts` for queue transitions, `server/publish.ts` for uploads and `server/store.ts` for SQLite persistence.

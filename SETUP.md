# Connect Dayframe to your accounts

Dayframe starts in Manual mode. A rehearsal works immediately. The server never needs a social media password.

## Before the first live post

1. Open `.env.local` in the project folder. If it is missing, run `npm.cmd run configure` in PowerShell. Keep `DAYFRAME_KEY` private and unchanged. A replacement key means you must reconnect your accounts. The sample file lists the available settings without credentials.
2. Set `DAYFRAME_URL` to the exact origin you use in the browser. The default is `http://127.0.0.1:3000`. Use a public HTTPS origin if required by the provider. Use this same host for sign-in and redirects.
3. Fill in the credentials for each integration you want. Restart the server. **Accounts** shows the redirect address for each provider and whether its server configuration is present.
4. After connecting, verify the Page name, Instagram handle and YouTube channel before authorizing live delivery. A change of account does not redirect already queued posts to the new identity.

### Instagram and Facebook

In the [Meta app dashboard](https://developers.facebook.com/apps/), configure Facebook Login for a web application. Register the address shown in **Accounts** ending in `/api/connect/meta`. Set `META_APP_ID` and `META_APP_SECRET`. Link the professional Instagram account to a Facebook Page you manage. The [Meta Instagram collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api) explains Facebook Login for Instagram. [Meta's Facebook collection](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api) explains Page tokens and Reel uploads.

The app requests `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic` and `instagram_content_publish`. Configure the access level required for your accounts. Click **Connect**, grant access and choose the Page in Dayframe. If the Instagram handle is missing, verify the link and permissions before reconnecting.

Dayframe uses the [Page Reels API](https://developers.facebook.com/docs/graph-api/reference/page/video_reels/) and Instagram container uploads. For a shared short video, use 9:16 H.264 MP4, 3–60 seconds. Those are the app's cross-platform limits. For photos, use JPEG files up to 8 MB. Instagram photo publishing requires public HTTPS because Meta retrieves the image from a signed link that expires in one hour. The Meta video path sends bytes directly.

### YouTube

In [Google Cloud](https://console.cloud.google.com/apis/credentials), enable YouTube Data API v3, configure the consent screen and create a Web application OAuth client. Register the address ending in `/api/connect/google`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Choose the intended channel and grant upload and read access. The server uses [offline authorization](https://developers.google.com/identity/protocols/oauth2/web-server) and [resumable upload sessions](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol).

Set the audience before publishing. Mark realistic altered or synthetic media when applicable. For longer videos, use the media library and select only YouTube. The library supports H.264 MP4 files up to 2 GB. The channel and provider must also allow the upload.

### Optional writing service

Set `OPENAI_API_KEY` and select AI writing under **Automation**. Dayframe requests three scene texts, a title and a caption using the [Responses API](https://developers.openai.com/api/docs/quickstart) and [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs). The configurable text model defaults to [gpt-5-mini](https://developers.openai.com/api/docs/models/gpt-5-mini). This sends the topic and edition to OpenAI and may incur API charges even when rehearsing. Offline mode only uses your supplied lines, local animation, original music and FFmpeg speech synthesis. Narration is English. Shorten a line or extend its scene if the speech does not fit.

## Pilot and recovery

- **Generate test video** always creates a rehearsal for review. This does not change the daily routine. Start with a complete local rehearsal, then select one connected destination for your first intentional public pilot.
- The scheduler runs inside the Node server. It prepares one daily edition up to one hour early, beginning on the scheduled calendar day in the chosen zone. Saving changes cancels pending daily editions. A missed daily run or significantly overdue live post can require approval. Uploads start at the due time. Large files and platform processing may delay publication.
- Review the queue after reconnecting or restarting. **Failed** lets you retry a single destination. **Check account** means the result is uncertain. Verify it directly on the platform before deciding whether to create another post. Disconnecting removes Dayframe's stored connection. To withdraw the provider grant, also revoke the app from that provider's settings.
- Reports and alerts appear inside Dayframe. No external notification service is configured.

## Always-on hosting

Use a single persistent Linux host with Docker Compose, a domain and an HTTPS reverse proxy. The supplied Compose configuration binds the app to the host's loopback interface. Set `DAYFRAME_URL` to the public HTTPS origin and set a strong unique `DAYFRAME_PASSWORD` in the host's private `.env.local`. Sign in with username `owner`. Keep the owner password separate from your encryption key. The local development server only binds loopback and needs no password unless one is configured.

Run `docker compose --env-file .env.local up -d --build`. Forward HTTPS traffic to `127.0.0.1:3000` with the original Host header, allow 4 MB upload chunks and allow enough response time for video exports. Keep query strings containing OAuth codes and signed URLs out of access logs. Use a single server instance, with the persistent volume mounted at `/data`. Verify **Scheduler online**, media playback and a rehearsal after deployment. Register the new callback URLs and reconnect before live posting.

Stop the server before backing up its data directory or Docker volume. Keep an encrypted backup of the corresponding environment file separately. The data directory contains private media, SQLite records and encrypted connections. Browser projects are separate, so export finished videos before changing browser profiles or hosts. Monitor free disk space and remove unneeded renders from post details. Do not run two schedulers against the same directory.

# Social media scheduler

## Implementation status

The [current app](README.md) includes daily rendering, review and automatic modes, hosted-server instructions, account connectors, file uploads and a persistent queue. [Account setup](SETUP.md), a live pilot and always-on deployment still require the owner's environment. The original proposal below records design options. The implemented version uses SQLite, a persistent disk and a single Next.js server. It submits uploads at the due time, so final visibility depends on platform processing. Explicit live mode and owner confirmation authorize a single post or recurring routine.

## Original publishing proposal

Build a private web app that lets one creator prepare a week of posts, close the browser, and see what went live on Instagram, Facebook and YouTube. The creator supplies the media and copy. Only an explicit **Schedule** action authorizes publication.

## First release

| Upload | Instagram Creator or Business | Facebook Page | YouTube channel |
| --- | --- | --- | --- |
| Single photo | Feed post | Photo post | — |
| Short vertical video | Reel | Reel | Video eligible for Shorts if it meets YouTube's criteria |
| Long video | — | — | Standard video |

Start with one account per platform. Use India Standard Time by default and allow the creator to change it. Keep AI writing, comment replies, analytics and team access for later.

## How scheduling works

1. **Connect accounts.** Sign in privately, authorize each service through its official sign-in flow and verify the displayed account, Page and channel names.
2. **Create a post.** Upload once, choose compatible destinations and preview each version. Start with a shared caption, allow separate Instagram and Facebook edits, and collect a YouTube title, description, audience setting and any required disclosures.
3. **Review and schedule.** Validate media and text for each destination. Explain any incompatibility before scheduling. Show the exact accounts, local time and intended public visibility. Save incomplete work as a draft.
4. **Manage the calendar.** Show upcoming posts in a weekly calendar and list. Allow edits, rescheduling and cancellation before publishing starts. If a platform already holds a schedule, confirm changes there before marking them complete.
5. **Check results.** Show each destination's status, live link when available and next action on failure. If two destinations succeed and one fails, retry only the failed destination.

## Build order

| Milestone | Work | Completion check |
| --- | --- | --- |
| 1. Verify access | Register Meta and Google apps, configure OAuth callbacks, confirm publishing permissions and check for any review requirements. | The owner can connect all three accounts and verify the correct destinations. Use test assets and keep public posting disabled during setup. |
| 2. Build the composer | Add owner sign-in, private media storage, upload progress, drafts, previews, validation and the calendar. | A photo offers Instagram and Facebook. A compatible short video offers all three. A long YouTube upload can resume after interruption. |
| 3. Run the scheduler | Store one job per destination. Run a hosted worker against simulated platform responses. | With the browser closed, due jobs run once in tests. Cancelled posts stay unpublished and changed times replace the original schedule. |
| 4. Connect publishing | Implement Instagram and Facebook photos first, then Reels, then YouTube short and long videos. | Confirm provider IDs and actual publication status for each format using authorized test destinations. |
| 5. Pilot and deploy | Add failure alerts, reconnect prompts, backup and recovery checks. Run a small owner-approved pilot. | One short video reaches all three destinations. A simulated failure on one platform leaves the other two untouched. |

## Technical approach

- **Web app** — Next.js and TypeScript for the dashboard and server endpoints. Use managed authentication restricted to the owner.
- **Data and media** — PostgreSQL for accounts, posts, media references, per-destination schedules and attempts. Store media in private object storage with resumable uploads and time-limited links for platform retrieval. Save times in UTC and retain the selected time zone.
- **Publishing** — Run a hosted background worker independently of the browser. Prepare Meta uploads before the due time, check processing and send the publish request when due. For YouTube, upload early as private, wait for processing and set the future release time using [YouTube's scheduling API](https://developers.google.com/youtube/data/reference/rest/v3/videos#status.publishAt). Flag delays if processing runs late.
- **Recovery** — Claim each due job atomically and save remote IDs. Retry temporary failures with increasing delays. If a publish request times out, check the remote result before retrying. Mark unresolved cases for manual review. Keep cancellation pending until a remote schedule is confirmed removed.
- **Privacy** — Encrypt platform tokens on the server, exclude secrets from logs, request only necessary permissions, and pause affected jobs when access is revoked. Never collect social account passwords.

## Integration references

- [Meta's Instagram API collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api) covers professional accounts, permissions and publishing.
- [Meta's Facebook API collection](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api) covers Page selection and Reels. [Page feed documentation](https://developers.facebook.com/docs/graph-api/reference/page/feed/) covers Page posts.
- [YouTube resumable uploads](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol) support recovery from interrupted video transfers.

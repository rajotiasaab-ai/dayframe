import { googleAccessToken, open, readCookie, type YouTubeConnection, type MetaPage } from "./session"
import type { DriveVideo, DrivePlan } from "../../lib/drive-types"

export type Folder = { id: string; name: string }
export type DriveSession = { driveRefresh: string; folder?: Folder }
export type Schedule = DrivePlan & {
  driveRefresh: string
  folder: Folder
  youtube: YouTubeConnection
  facebook: MetaPage
}
type Media = DriveVideo & { fingerprint: string }
export class DriveError extends Error {}
export const driveCookie = "dayframe_drive"
export const readDrive = (req: Request, env: Env) =>
  open<DriveSession>(env, readCookie(req, driveCookie))
const base = "https://www.googleapis.com/drive/v3/files"
const identifier = /^[A-Za-z0-9_-]{10,200}$/
export function folderId(value: string) {
  if (identifier.test(value)) return value
  try {
    const url = new URL(value)
    const id = url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([^/]+)\/?$/)?.[1]
    if (url.origin === "https://drive.google.com" && id && identifier.test(id)) return id
  } catch {}
  throw new DriveError("Paste a Google Drive folder link.")
}
export function nextTime(time: string, now = Date.now()) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new DriveError("Choose a daily time.")
  const [hour, min] = time.split(":").map(Number)
  const day = 86400000
  const offset = 330 * 60000
  const at = Math.floor((now + offset) / day) * day - offset + (hour * 60 + min) * 60000
  return at > now ? at : at + day
}
export async function access(env: Env, refresh: string) {
  try {
    return await googleAccessToken(env, refresh)
  } catch {
    throw new DriveError("Reconnect Google Drive.")
  }
}
async function get(
  token: string,
  id: string,
  query: Record<string, string>,
  extra: Record<string, string> = {},
) {
  const url =
    base +
    (id ? "/" + encodeURIComponent(id) : "") +
    "?" +
    new URLSearchParams({ supportsAllDrives: "true", ...query })
  const res = await fetch(url, { headers: { Authorization: "Bearer " + token, ...extra } })
  if (!res.ok)
    throw new DriveError(
      res.status === 403
        ? "Check folder permissions and enable the Google Drive API for your Google app."
        : "Cannot read this item. Check the Drive account and folder link.",
    )
  return res
}
export async function verifyFolder(token: string, id: string): Promise<Folder> {
  const f = await (
    await get(token, id, { fields: "id,name,mimeType,trashed,capabilities(canListChildren)" })
  ).json<any>()
  if (
    f.id !== id ||
    f.trashed ||
    f.mimeType !== "application/vnd.google-apps.folder" ||
    !f.capabilities?.canListChildren
  )
    throw new DriveError("Choose a readable Google Drive folder.")
  return { id, name: f.name }
}
const fields =
  "id,name,createdTime,size,md5Checksum,capabilities(canDownload),videoMediaMetadata(width,height,durationMillis)"
export async function catalog(db: D1Database, token: string, folder: Folder): Promise<Media[]> {
  const items: Media[] = []
  const history = await db
    .prepare(
      "SELECT file_id,fingerprint FROM drive_history WHERE file_id IS NOT NULL OR fingerprint IS NOT NULL",
    )
    .all<{ file_id: string | null; fingerprint: string | null }>()
  const used = new Set(
    history.results
      .flatMap((r) => [r.file_id, r.fingerprint])
      .filter((v): v is string => Boolean(v)),
  )
  let pageToken = ""
  do {
    const data = await (
      await get(token, "", {
        q: "'" + folder.id + "' in parents and trashed = false and mimeType = 'video/mp4'",
        fields: "nextPageToken,incompleteSearch,files(" + fields + ")",
        orderBy: "createdTime",
        pageSize: "100",
        includeItemsFromAllDrives: "true",
        ...(pageToken ? { pageToken } : {}),
      })
    ).json<any>()
    if (data.incompleteSearch)
      throw new DriveError("Google returned an incomplete folder listing. Try again.")
    for (const f of data.files ?? []) {
      const size = Number(f.size) || 0
      const meta = f.videoMediaMetadata
      const duration = Number(meta?.durationMillis) / 1000 || 0
      const fingerprint = f.md5Checksum || ""
      const reason =
        used.has(f.id) || used.has(fingerprint)
          ? "Already selected"
          : !f.capabilities?.canDownload
            ? "Download unavailable"
            : size > 90 * 1024 * 1024
              ? "Over 90 MB"
              : !size || !duration || !meta?.width || !meta?.height || !fingerprint
                ? "Processing in Drive"
                : Math.abs(meta.width / meta.height - 9 / 16) >= 0.01 || duration < 3 || duration > 60
                  ? "Needs 9:16 and 3–60 seconds"
                  : ""
      items.push({
        id: f.id,
        name: f.name,
        createdTime: f.createdTime,
        size,
        duration,
        reason,
        fingerprint,
      })
    }
    pageToken = data.nextPageToken
    if (pageToken && items.length >= 2000)
      throw new DriveError("Choose a folder with fewer than 2,000 MP4s.")
  } while (pageToken)
  items.sort(
    (a, b) => Date.parse(a.createdTime) - Date.parse(b.createdTime) || a.id.localeCompare(b.id),
  )
  const seen = new Set<string>()
  for (const item of items) {
    if (item.reason) continue
    if (seen.has(item.fingerprint)) item.reason = "Duplicate"
    seen.add(item.fingerprint)
  }
  return items
}
export async function download(
  token: string,
  folder: Folder,
  id: string,
  fingerprint?: string,
  range?: string,
) {
  if (!identifier.test(id)) throw new DriveError("Invalid video.")
  const meta = await get(token, id, {
    fields: "parents,mimeType,trashed,md5Checksum,size,capabilities(canDownload)",
  })
  const f = await meta.json<any>()
  if (
    f.trashed ||
    !f.parents?.includes(folder.id) ||
    f.mimeType !== "video/mp4" ||
    !f.capabilities?.canDownload ||
    (fingerprint && f.md5Checksum !== fingerprint)
  )
    throw new DriveError("Video changed or left the selected folder.")
  const headers: Record<string, string> = {}
  if (range && /^bytes=\d+-\d*$/.test(range)) headers.Range = range
  const etag = meta.headers.get("etag")
  if (etag) headers["If-Match"] = etag
  const res = await get(token, id, { alt: "media" }, headers)
  const length = res.headers.get("content-length")
  if (!res.body || (!range && length !== null && Number(length) !== Number(f.size)))
    throw new DriveError("Video download incomplete.")
  return res
}
export async function pauseDrive(env: Env) {
  await env.DRIVE_DB?.prepare("DELETE FROM drive_schedule WHERE id=1").run()
}

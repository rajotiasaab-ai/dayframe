import { open, setup } from "./session"
import { access, catalog, download, nextTime, type Schedule } from "./drive"
import { youtube, meta } from "../api/publish"

// A ticket is issued by the scheduled Worker only when a slot is due. Consuming
// it advances the schedule before any external upload, even on overlapping runs.
export async function driveTick(request: Request, env: Env) {
  const ticket = request.headers.get("X-Dayframe-Ticket")
  const db = env.DRIVE_DB
  const deny = () => new Response(null, { status: 403 })
  if (
    !db ||
    !env.DAYFRAME_PASSWORD ||
    !setup(env).key ||
    request.method !== "POST" ||
    !ticket ||
    ticket.length !== 36
  )
    return deny()
  const now = Date.now()
  const row = await db
    .prepare(
      "SELECT generation,payload,due FROM drive_schedule WHERE id=1 AND ticket=? AND expires>? AND due<=?",
    )
    .bind(ticket, now, now)
    .first<{ generation: string; payload: string; due: number }>()
  if (!row) return deny()
  const plan = await open<Schedule>(env, row.payload)
  if (!plan) return new Response(null, { status: 503 })
  const lock = await db
    .prepare(
      "UPDATE drive_schedule SET due=?,ticket=NULL,expires=0 WHERE generation=? AND ticket=? RETURNING id",
    )
    .bind(nextTime(plan.time, now), row.generation, ticket)
    .first()
  if (!lock) return deny()
  const day = new Date(row.due + 330 * 60000).toISOString().slice(0, 10)
  const done = () => new Response(null, { status: 204 })
  const note = async (title: string) => {
    await db.prepare("INSERT OR IGNORE INTO drive_history(day,title) VALUES(?,?)").bind(day, title).run()
    return done()
  }
  if (now - row.due > 15 * 60 * 1000) return note("Missed time • no late upload")
  const quantity =
    typeof plan.quantity === "number" && Number.isInteger(plan.quantity) && plan.quantity >= 1
      ? Math.min(plan.quantity, 25)
      : 1
  try {
    const token = await access(env, plan.driveRefresh)
    const list = await catalog(db, token, plan.folder)
    const candidates = list.filter((v) => !v.reason && Boolean(v.fingerprint))
    if (!candidates.length) return note("No unused eligible MP4")
    const seenIds = new Set<string>()
    const seenFingerprints = new Set<string>()
    let slotsUsed = 0
    for (const file of candidates) {
      if (slotsUsed >= quantity) break
      // Second in-memory guard in addition to D1 UNIQUE(file_id) and UNIQUE(fingerprint).
      if (seenIds.has(file.id) || seenFingerprints.has(file.fingerprint)) continue
      const stillActive = await db
        .prepare("SELECT id FROM drive_schedule WHERE generation=?")
        .bind(row.generation)
        .first()
      if (!stillActive) break
      const slotDay = slotsUsed === 0 ? day : day + " #" + String(slotsUsed + 1).padStart(2, "0")
      const existingSlot = await db
        .prepare("SELECT day FROM drive_history WHERE day=?")
        .bind(slotDay)
        .first()
      if (existingSlot) {
        slotsUsed += 1
        continue
      }
      const title =
        file.name
          .replace(/\.mp4$/i, "")
          .replace(/[<>_]+/g, " ")
          .trim()
          .slice(0, 100) || "Daily video"
      // Atomic reservation: UNIQUE day slot, UNIQUE Drive file_id, and UNIQUE MD5 fingerprint.
      // Never replay or remove an ambiguous submission — prevents duplicate uploads permanently.
      const claimed = await db
        .prepare(
          "INSERT OR IGNORE INTO drive_history(day,file_id,fingerprint,title,youtube,facebook) SELECT ?,?,?,?,'Unconfirmed','Unconfirmed' WHERE EXISTS (SELECT 1 FROM drive_schedule WHERE generation=?) RETURNING day",
        )
        .bind(slotDay, file.id, file.fingerprint, title, row.generation)
        .first()
      seenIds.add(file.id)
      seenFingerprints.add(file.fingerprint)
      if (!claimed) continue
      slotsUsed += 1
      for (const channel of ["youtube", "facebook"] as const) {
        let status = "Check account"
        try {
          const video = await download(token, plan.folder, file.id, file.fingerprint)
          const active = await db
            .prepare("SELECT id FROM drive_schedule WHERE generation=?")
            .bind(row.generation)
            .first()
          if (!active) {
            await video.body?.cancel()
            break
          }
          const params = new URLSearchParams({
            title,
            caption: plan.caption.replaceAll("{title}", () => title).slice(0, 2000),
            kids: plan.audience === "kids" ? "1" : "0",
            synthetic: plan.synthetic ? "1" : "0",
            account: plan[channel].id,
          })
          if (!video.body) throw new Error("Empty video")
          // Workers infers Content-Length from a fixed stream. Do not buffer a 90 MB video.
          const stream = new FixedLengthStream(file.size)
          const transfer = video.body.pipeTo(stream.writable).catch(() => undefined)
          const upload = new Request(request.url, {
            method: "POST",
            body: stream.readable,
            duplex: "half",
          } as RequestInit)
          const result =
            channel === "youtube"
              ? await youtube(upload, env, params, file.size, plan.youtube)
              : await meta(upload, env, plan.facebook, params, file.size)
          if (result.remote) await transfer
          status = result.remote ? "Submitted · " + result.remote : result.status
        } catch {
          status = "Check account"
        }
        await db
          .prepare("UPDATE drive_history SET " + channel + "=? WHERE day=?")
          .bind(status, slotDay)
          .run()
      }
    }
    return done()
  } catch {
    return note("Check Drive access and schedule")
  }
}

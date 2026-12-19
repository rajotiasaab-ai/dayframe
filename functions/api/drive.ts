import {
  cookie,
  jsonResponse,
  open,
  readYouTube,
  readMeta,
  seal,
  selectedPage,
  setup,
  SIXTY_DAYS,
} from "../_lib/session"
import {
  access,
  catalog,
  download,
  DriveError,
  driveCookie,
  folderId,
  nextTime,
  pauseDrive,
  readDrive,
  verifyFolder,
  type Schedule,
} from "../_lib/drive"
import type { DriveStatus } from "../../lib/drive-types"

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const db = env.DRIVE_DB
  const url = new URL(request.url)
  const bad = (error: string, status = 400) => jsonResponse({ error }, { status })
  if (!db || !env.DAYFRAME_PASSWORD || !setup(env).key || !setup(env).google)
    return bad("Google Drive requires the configured Dayframe production site.", 503)
  if (
    request.method !== "GET" &&
    (request.method !== "POST" ||
      request.headers.get("origin") !== url.origin ||
      !request.headers.get("content-type")?.startsWith("application/json"))
  )
    return bad("Invalid request.", 403)
  try {
    let session = await readDrive(request, env)
    let setCookie = ""
    const row = await db
      .prepare("SELECT payload,due FROM drive_schedule WHERE id=1")
      .first<{ payload: string; due: number }>()
    const body = request.method === "POST" ? await request.json<Record<string, unknown>>() : {}
    const action = request.method === "GET" ? "list" : body.action
    if (action === "pause" || action === "disconnect") {
      await pauseDrive(env)
      if (action === "disconnect") {
        session = undefined
        setCookie = cookie(driveCookie, "", 0)
      }
    } else if (action === "folder" || action === "enable") {
      if (row) throw new DriveError("Pause the current schedule first.")
      if (!session?.driveRefresh) throw new DriveError("Connect Google Drive first.")
      const token = await access(env, session.driveRefresh)
      if (action === "folder") {
        const folder = await verifyFolder(token, folderId(String(body.link ?? "").trim()))
        session = { ...session, folder }
        setCookie = cookie(driveCookie, await seal(env, session), SIXTY_DAYS)
      } else {
        const { time, caption, synthetic, audience, quantity: rawQuantity } = body
        const quantity = rawQuantity === undefined ? 1 : Number(rawQuantity)
        if (
          !session.folder ||
          session.folder.id !== body.folder ||
          typeof time !== "string" ||
          typeof caption !== "string" ||
          caption.length > 1500 ||
          typeof synthetic !== "boolean" ||
          (audience !== "kids" && audience !== "general") ||
          body.confirm !== true
        )
          throw new DriveError("Confirm the folder, audience and time.")
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 25)
          throw new DriveError("Choose a daily video quantity between 1 and 25.")
        const due = nextTime(time)
        const youtube = await readYouTube(request, env)
        const page = selectedPage(await readMeta(request, env))
        if (!youtube || !page || youtube.id !== body.youtube || page.id !== body.facebook)
          throw new DriveError("Check the connected YouTube channel and Facebook Page.")
        const folder = await verifyFolder(token, session.folder.id)
        const plan: Schedule = {
          time,
          quantity,
          caption,
          synthetic,
          audience: audience === "kids" ? "kids" : "general",
          folder,
          driveRefresh: session.driveRefresh,
          youtube,
          facebook: { name: page.name, id: page.id, token: page.token },
        }
        await db
          .prepare("INSERT INTO drive_schedule(id,generation,payload,due) VALUES(1,?,?,?)")
          .bind(crypto.randomUUID(), await seal(env, plan), due)
          .run()
      }
    } else if (action !== "list") throw new DriveError("Unknown operation.")

    const latest = await db
      .prepare("SELECT payload,due FROM drive_schedule WHERE id=1")
      .first<{ payload: string; due: number }>()
    const plan = latest ? await open<Schedule>(env, latest.payload) : undefined
    const state: DriveStatus = {
      connected: !!session?.driveRefresh,
      videos: [],
      history: [],
      folder: plan?.folder ?? session?.folder,
    }
    if (plan && latest)
      state.active = {
        time: plan.time,
        quantity:
          typeof plan.quantity === "number" && Number.isInteger(plan.quantity) && plan.quantity >= 1
            ? Math.min(plan.quantity, 25)
            : 1,
        caption: plan.caption,
        audience: plan.audience,
        synthetic: plan.synthetic,
        folder: plan.folder.name,
        youtube: plan.youtube.name,
        facebook: plan.facebook.name,
        due: latest.due,
      }
    if (latest && !plan) {
      if (action === "list") return bad("Cannot read schedule. Use Pause to clear it.", 503)
    }
    const drive = plan ?? session
    if (drive?.driveRefresh) {
      try {
        const token = await access(env, drive.driveRefresh)
        if (!state.folder && session && env.DAYFRAME_DRIVE_FOLDER?.trim()) {
          const id = folderId(env.DAYFRAME_DRIVE_FOLDER.trim())
          state.folder = await verifyFolder(token, id)
          session = { ...session, folder: state.folder }
          setCookie = cookie(driveCookie, await seal(env, session), SIXTY_DAYS)
        }
        const id = url.searchParams.get("preview")
        if (id && state.folder && request.method === "GET") {
          const file = await download(
            token,
            state.folder,
            id,
            undefined,
            request.headers.get("range") ?? undefined,
          )
          const headers = new Headers({
            "Content-Type": "video/mp4",
            "Cache-Control": "private, no-store",
            "Accept-Ranges": "bytes",
            "Cross-Origin-Resource-Policy": "same-origin",
          })
          for (const name of ["Content-Length", "Content-Range"])
            if (file.headers.has(name)) headers.set(name, file.headers.get(name)!)
          return new Response(file.body, { status: file.status, headers })
        }
        if (state.folder)
          state.videos = (await catalog(db, token, state.folder)).map(({ fingerprint, ...item }) => item)
      } catch (e) {
        if (url.searchParams.has("preview")) return bad("Cannot preview this video.")
        state.error =
          e instanceof DriveError ? e.message : "Cannot load the folder. Refresh or reconnect Drive."
      }
    }
    state.history = (
      await db
        .prepare("SELECT day,title,youtube,facebook FROM drive_history ORDER BY day DESC LIMIT 50")
        .all<DriveStatus["history"][number]>()
    ).results
    const res = jsonResponse(state)
    if (setCookie) res.headers.append("Set-Cookie", setCookie)
    return res
  } catch (e) {
    return bad(
      e instanceof DriveError
        ? e.message
        : "Could not update Drive. Refresh to check the current schedule.",
    )
  }
}

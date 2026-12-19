import { useEffect, useState, useRef } from "react"
import {
  LayoutDashboard,
  Clapperboard,
  FolderClosed,
  Images,
  CalendarDays,
  Workflow,
  ListVideo,
  FolderSync,
  HardDrive,
  UsersRound,
  ChartNoAxesCombined,
  ArrowRight,
  ChevronRight,
  Play,
  Clock3,
  CloudUpload,
  Trash2,
  ShieldCheck,
  Check,
  ExternalLink,
  CalendarClock,
  Send,
  FilePenLine,
} from "lucide-react"
import { Channel, Workspace, Job, channels, pending, when } from "../lib/workflow"
import { Project, total } from "../lib/project"
import { canRenderInBrowser, renderAndUploadJob, renderProjectToMp4 } from "../lib/browser-render"
import {
  browserDispatch,
  generateBrowserAiJob,
  isBrowserDeskMode,
  loadBrowserWorkspace,
  refreshBrowserAiStatus,
  resolveBrowserMediaUrl,
  runBrowserLiveJobs,
  saveBrowserRenderedJob,
  uploadBrowserAsset,
} from "../lib/browser-desk"
import { Picture, timestamp } from "./studio"

export function useMediaUrl(id?: string): string | undefined {
  const [src, setSrc] = useState<string | undefined>(() =>
    !id ? undefined : isBrowserDeskMode() ? undefined : "/api/media?id=" + id,
  )
  useEffect(() => {
    if (!id) {
      setSrc(undefined)
      return
    }
    if (!isBrowserDeskMode()) {
      setSrc("/api/media?id=" + id)
      return
    }
    let alive = true
    void resolveBrowserMediaUrl(id)
      .then((url) => {
        if (alive) setSrc(url)
      })
      .catch(() => {
        if (alive) setSrc(undefined)
      })
    return () => {
      alive = false
    }
  }, [id])
  return src
}

export function MediaPreview({
  id,
  photo,
  alt,
  preload = "metadata",
  playsInline = false,
}: {
  id: string
  photo?: boolean
  alt: string
  preload?: "metadata" | "none" | "auto"
  playsInline?: boolean
}) {
  const src = useMediaUrl(id)
  if (!src) return <p>Loading media…</p>
  return photo ? (
    <img alt={alt} src={src} />
  ) : (
    <video controls playsInline={playsInline} preload={preload} src={src} />
  )
}

export const menu = [
  ["Dashboard", LayoutDashboard],
  ["Studio", Clapperboard],
  ["Projects", FolderClosed],
  ["Media library", Images],
  ["Calendar", CalendarDays],
  ["Automation", Workflow],
  ["Gemini inbox", FolderSync],
  ["Google Drive", HardDrive],
  ["Post queue", ListVideo],
  ["Accounts", UsersRound],
  ["Reports", ChartNoAxesCombined],
] as const
export type Tab = (typeof menu)[number][0] | "Compose" | "Post details"
export type Go = (tab: Tab) => void
export type Run = (input: Record<string, unknown>) => Promise<Workspace | undefined>

export function useDesk() {
  const [data, setData] = useState<Workspace>()
  const [message, notice] = useState("")
  const [busy, setBusy] = useState(false)
  const [renderingId, setRenderingId] = useState<string>()
  const lock = useRef(false),
    seq = useRef(0),
    activeRender = useRef<string | null>(null),
    failedRenders = useRef<Set<string>>(new Set())
  async function refresh() {
    if (lock.current) return
    const id = ++seq.current
    if (isBrowserDeskMode()) {
      try {
        const next = loadBrowserWorkspace()
        if (id === seq.current) setData(next)
      } catch {
        notice("Browser storage is unavailable.")
      }
      return
    }
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" })
      if (!response.ok) throw Error()
      const next = await response.json()
      if (id === seq.current) setData(next)
    } catch {
      notice("Cannot reach Dayframe. Check that the server is running.")
    }
  }
  async function renderJob(j: Job) {
    if (!j.video || j.ready || j.state !== "Preparing" || activeRender.current) return
    if (!canRenderInBrowser()) {
      notice("Browser video rendering requires WebCodecs support.")
      return
    }
    activeRender.current = j.id
    setRenderingId(j.id)
    try {
      if (isBrowserDeskMode()) {
        const blob = await renderProjectToMp4(j.video, j.sound)
        const next = await saveBrowserRenderedJob(j.id, blob)
        failedRenders.current.delete(j.id)
        setData(next)
      } else {
        await renderAndUploadJob(j.id, j.video, j.sound)
        failedRenders.current.delete(j.id)
        await refresh()
      }
    } catch (e) {
      failedRenders.current.add(j.id)
      notice(e instanceof Error ? e.message : "Could not render video in browser.")
    } finally {
      activeRender.current = null
      setRenderingId(undefined)
    }
  }
  useEffect(() => {
    void refresh()
    if (isBrowserDeskMode()) {
      void refreshBrowserAiStatus().then(() => refresh())
    }
    const interval = setInterval(refresh, 5000)
    return () => clearInterval(interval)
  }, [])
  useEffect(() => {
    if (!data || data.setup.cloudRender || activeRender.current) return
    if (isBrowserDeskMode()) {
      if (data.jobs.some((j) => j.live && j.state === "Sending")) {
        void runBrowserLiveJobs().then((next) => next && setData(next))
      }
      const pendingAi = data.jobs.find(
        (j) =>
          j.state === "Preparing" &&
          j.ai &&
          !j.video &&
          !failedRenders.current.has(j.id),
      )
      if (pendingAi) {
        activeRender.current = pendingAi.id
        setRenderingId(pendingAi.id)
        void generateBrowserAiJob(pendingAi.id)
          .then((next) => setData(next))
          .catch(() => {
            failedRenders.current.add(pendingAi.id)
          })
          .finally(() => {
            activeRender.current = null
            setRenderingId(undefined)
          })
        return
      }
    }
    if (!canRenderInBrowser()) return
    const waiting = data.jobs.find(
      (j) =>
        j.state === "Preparing" &&
        j.video &&
        !j.ready &&
        !failedRenders.current.has(j.id),
    )
    if (waiting) void renderJob(waiting)
  }, [data])
  const run: Run = async (input) => {
    if (lock.current) return
    lock.current = true
    seq.current++
    setBusy(true)
    notice("")
    try {
      if (isBrowserDeskMode()) {
        const next = await browserDispatch(input)
        setData(next)
        return next
      }
      const res = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      })
      if (!res.ok) {
        notice((await res.text()).slice(0, 230))
        return
      }
      const next = await res.json()
      setData(next)
      return next
    } catch (e) {
      notice(
        isBrowserDeskMode() && e instanceof Error
          ? e.message
          : "No confirmation received. Check the queue before trying again.",
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { data, run, refresh, busy, message, notice, renderJob, renderingId }
}

export function Brand({ c }: { c: Channel }) {
  return (
    <span className={"brand " + c} aria-hidden>
      {c === "Instagram" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4.3" />
          <circle cx="17.6" cy="6.6" r=".45" />
        </svg>
      ) : c === "Facebook" ? (
        <svg viewBox="0 0 24 24" fill="white">
          <path d="M9 24v-9H6v-4h3V8c0-4 2-6 6-6h3v4h-2q-2 0-2 2v3h4l-1 4h-3v9Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="white">
          <path d="M8 5v14l12-7Z" />
        </svg>
      )}
    </span>
  )
}

export function Connections({ data, go, run }: { data: Workspace; go: Go; run?: Run }) {
  return (
    <section className="panel block connections">
      <div className="row">
        <h2>Social accounts</h2>
        {!run && (
          <button className="text-action" onClick={() => go("Accounts")}>
            Manage <ChevronRight size={15} />
          </button>
        )}
      </div>
      {channels.map((c) => {
        const a = data.accounts[c],
          provider = c === "YouTube" ? "google" : "meta"
        return (
          <div className="account" key={c}>
            <Brand c={c} />
            <div>
              <strong>{c}</strong>
              <p>{a ? a.name : "Not connected"}</p>
            </div>
            {!run ? (
              <button onClick={() => go("Accounts")} className="btn small">
                {a ? "Manage" : "Connect"}
              </button>
            ) : a ? (
              <button
                className="btn small"
                onClick={() => {
                  if (
                    confirm("Disconnect " + a.name + "? Live automation using this account will pause.")
                  )
                    void run({ action: "disconnect", channel: c })
                }}
              >
                Disconnect
              </button>
            ) : data.setup[provider] ? (
              <a className="btn small" href={"/api/connect/" + provider}>
                Connect
              </a>
            ) : (
              <button
                className="btn small"
                onClick={() => document.getElementById(provider)?.scrollIntoView({ behavior: "smooth" })}
              >
                Setup
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}
export function Accounts({ data, go, run }: { data: Workspace; go: Go; run: Run }) {
  return (
    <main className="flow">
      <Connections data={data} go={go} run={run} />
      {!!data.pages.length && (
        <section className="panel block stack">
          <h2>Select the Facebook Page to use</h2>
          {data.pages.map((p) => (
            <button key={p.id} className="btn" onClick={() => run({ action: "page", id: p.id })}>
              {p.name}
            </button>
          ))}
        </section>
      )}
      <section className="panel block stack">
        <h2>
          <ShieldCheck size={20} /> Connection setup
        </h2>
        {isBrowserDeskMode() ? (
          <p>
            This Cloudflare Pages deployment keeps your projects, media library and queue in this
            browser. Account sign-ins are handled by Pages Functions, which keep your tokens in
            encrypted cookies. Live posts are sent from this browser tab, so keep it open until a
            post finishes. Posting while the browser is closed needs an always-on server.
          </p>
        ) : (
          <p>
            Use the official sign-in pages to grant access. Add app credentials in Cloudflare
            secrets (or <code>.env.local</code> for local runs). Keep passwords and secret keys out
            of posts.
          </p>
        )}
        <p>
          Set a random <code>DAYFRAME_KEY</code> of at least 32 characters to encrypt account tokens.
          Keep it unchanged after connecting.
        </p>
        {(["meta", "google"] as const).map((provider) => (
          <div className="setup-row" id={provider} key={provider}>
            <div className="row">
              <strong>{provider === "meta" ? "Facebook & Instagram" : "YouTube"}</strong>
              <span className="tag">{data.setup[provider] ? "Ready to connect" : "Setup required"}</span>
            </div>
            {provider === "meta" ? (
              <p>
                Link your professional Instagram account to your Page. Configure Facebook Login with{" "}
                <code>META_APP_ID</code> and <code>META_APP_SECRET</code>.
              </p>
            ) : (
              <p>
                Enable YouTube Data API v3 and configure a web client with <code>GOOGLE_CLIENT_ID</code>{" "}
                and <code>GOOGLE_CLIENT_SECRET</code>.
              </p>
            )}
            <p>Register this redirect address</p>
            <code>
              {data.setup.origin}/api/connect/{provider}
            </code>
            <div>
              {data.setup[provider] ? (
                <a className="text-action" href={"/api/connect/" + provider}>
                  Authorize again <ExternalLink size={15} />
                </a>
              ) : (
                <a
                  className="text-action"
                  href={
                    provider === "meta"
                      ? "https://developers.facebook.com/apps/"
                      : "https://console.cloud.google.com/apis/credentials"
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Open developer console <ExternalLink size={15} />
                </a>
              )}
            </div>
          </div>
        ))}
      </section>
    </main>
  )
}

export function Dashboard({
  data,
  project,
  projects,
  go,
  show,
}: {
  data: Workspace
  project: Project
  projects: Project[]
  go: Go
  show: (j: Job) => void
}) {
  const items = data.jobs.filter(pending).sort((a, b) => a.at - b.at)
  const plans = projects.filter((p) => p.plan)
  const stats = [
    { label: "Projects", value: projects.length, icon: FilePenLine, tab: "Projects" },
    {
      label: "In review",
      value: items.filter((j) => j.state === "Review").length,
      icon: Clock3,
      tab: "Post queue",
    },
    {
      label: "Scheduled",
      value: items.filter((j) => j.state === "Scheduled").length,
      icon: CalendarClock,
      tab: "Post queue",
    },
    {
      label: "Published",
      value: data.jobs.filter((j) => Object.values(j.results).some((r) => r.status === "Published"))
        .length,
      icon: Send,
      tab: "Reports",
    },
  ] as const
  return (
    <main className="home-grid">
      <section className="hero">
        <div className="landscape">
          <Picture artOnly scene={project.scenes[0]} scale={1} ratio="16:9" />
        </div>
        <div className="copy">
          <span className="eyebrow">
            <span />
            {data.rule.mode === "Manual"
              ? "Manual mode"
              : data.rule.mode === "Review"
                ? "Review before posting"
                : "Automatic mode"}
            {data.rule.mode !== "Manual" && !data.rule.live ? " · Rehearsal" : ""}
          </span>
          <h2>{data.rule.mode === "Manual" ? "Create today’s video" : "Your daily video"}</h2>
          <p>
            {data.rule.mode === "Manual"
              ? "Edit your animation or set up a daily posting routine."
              : "Daily at " +
                data.rule.time +
                " (" +
                data.rule.zone +
                ") on " +
                data.rule.channels.join(", ") +
                "."}
          </p>
          <div className="actions">
            <button className="btn dark" onClick={() => go("Studio")}>
              <Clapperboard size={17} />
              Open studio
            </button>
            <button className="plain" onClick={() => go("Automation")}>
              {data.rule.mode === "Manual" ? "Set up automation" : "Manage automation"}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>
      <div className="stats">
        {stats.map(({ icon: Icon, tab, label, value }) => (
          <button className="panel" key={label} onClick={() => go(tab)}>
            <span>
              <Icon size={21} />
            </span>
            <div>
              <strong>{value}</strong>
              {label}
            </div>
          </button>
        ))}
      </div>
      <section className="panel block resume">
        <div className="row">
          <h2>Continue editing</h2>
          <button className="text-action" onClick={() => go("Projects")}>
            All projects <ChevronRight size={15} />
          </button>
        </div>
        <button className="current" onClick={() => go("Studio")}>
          <span className="story">
            {project.scenes.slice(0, 3).map((s) => (
              <span key={s.id}>
                <Picture scene={s} ratio="1:1" artOnly />
              </span>
            ))}
          </span>
          <span className="current-label">
            <span>
              <strong>{project.title}</strong>
              <small>
                {project.scenes.length} scenes · {timestamp(total(project.scenes))} · {project.ratio}
              </small>
            </span>
            <i>
              <Play size={15} fill="currentColor" />
            </i>
          </span>
        </button>
      </section>
      <Connections data={data} go={go} />
      <section className="panel block upcoming">
        <div className="row">
          <h2>Up next</h2>
          <button className="text-action" onClick={() => go("Post queue")}>
            View queue <ChevronRight size={15} />
          </button>
        </div>
        {items.slice(0, 3).map((j) => (
          <JobRow key={j.id} j={j} show={show} />
        ))}
        {!items.length && (
          <div className="empty-inline">
            <p>
              {plans.length
                ? plans.length + " local plans saved. Open Calendar to schedule a post."
                : "No posts in the queue. Prepare a post to get started."}
            </p>
            <button className="btn small" onClick={() => go(plans.length ? "Calendar" : "Compose")}>
              {plans.length ? "Calendar" : "Prepare post"}
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export function JobRow({ j, show }: { j: Job; show: (j: Job) => void }) {
  return (
    <button className="job-row" onClick={() => show(j)}>
      <span className="job-art">
        {j.video ? <Picture scene={j.video.scenes[0]} ratio="1:1" artOnly /> : <Images size={20} />}
      </span>
      <div>
        <strong>{j.title}</strong>
        <p>
          {when(j.at)} IST · {j.live ? "Live" : "Rehearsal"}
        </p>
      </div>
      <span className="logos">
        {j.channels.map((c) => (
          <Brand key={c} c={c} />
        ))}
      </span>
      <span className={"tag " + j.state}>{j.state}</span>
      <ChevronRight size={16} />
    </button>
  )
}

export function Queue({
  data,
  show,
  go,
  reports = false,
}: {
  data: Workspace
  show: (j: Job) => void
  go: Go
  reports?: boolean
}) {
  const [filter, setFilter] = useState("All")
  const rows = data.jobs.filter((j) =>
    reports
      ? !!j.live && !pending(j) && j.state !== "Cancelled"
      : filter === "All" || j.state === filter,
  )
  return (
    <main className="flow">
      {reports && (
        <section className="panel block stack">
          <h2>Live publishing by platform</h2>
          {channels.map((c) => {
            const published = rows.filter((j) => j.results[c]?.status === "Published")
            const likes = published.map((j) => j.results[c]?.likes).filter((x) => x !== undefined)
            const views = published.map((j) => j.results[c]?.views).filter((x) => x !== undefined)
            return (
              <div className="account" key={c}>
                <Brand c={c} />
                <div>
                  <strong>{c}</strong>
                  <p>
                    {published.length} published ·{" "}
                    {rows.filter((j) => j.results[c]?.status === "Failed").length} failed
                  </p>
                </div>
                <p>
                  {likes.length ? likes.reduce((a, b) => a + b, 0) + " likes" : "— likes"}{" "}
                  {c === "YouTube"
                    ? views.length
                      ? " · " + views.reduce((a, b) => a + b, 0) + " views"
                      : " · — views"
                    : ""}
                </p>
              </div>
            )
          })}
          <p>Open a published post to refresh available metrics. Rehearsals are excluded.</p>
        </section>
      )}
      <section className="panel block">
        <div className="row">
          <h2>{reports ? "Published & attempted" : "Posts & history"}</h2>
          {!reports && (
            <select
              className="filter"
              aria-label="Filter queue"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {[
                "All",
                "Preparing",
                "Scheduled",
                "Review",
                "Sending",
                "Finished",
                "Attention",
                "Cancelled",
              ].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          )}
        </div>
        {rows.map((j) => (
          <JobRow key={j.id} j={j} show={show} />
        ))}
        {!rows.length && (
          <div className="blank">
            <ListVideo size={30} />
            <h2>{reports ? "No live results yet" : "No matching posts"}</h2>
            <p>Choose a project or upload a file to get started.</p>
            <button className="btn" onClick={() => go("Compose")}>
              Prepare post
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export function Library({
  data,
  run,
  refresh,
  use,
}: {
  data: Workspace
  run: Run
  refresh: () => Promise<void>
  use: (id: string) => void
}) {
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")
  async function upload(f: File) {
    setError("")
    if (isBrowserDeskMode()) {
      try {
        setProgress("Saving in browser…")
        await uploadBrowserAsset(f)
        await refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save file in this browser.")
      } finally {
        setProgress("")
      }
      return
    }
    const key = "dayframe-upload:" + [f.name, f.size, f.lastModified].join("-")
    try {
      setProgress("Checking file…")
      const previous = localStorage.getItem(key)
      const id = previous && !data.assets.some((a) => a.id === previous) ? previous : crypto.randomUUID()
      localStorage.setItem(key, id)
      const params = new URLSearchParams({
        name: f.name,
        id,
        type: f.type === "image/jpeg" ? "photo" : "video",
        size: String(f.size),
      })
      async function chunk(offset: number, part: Blob) {
        const response = await fetch("/api/media?" + params + "&offset=" + offset, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: part,
        })
        if (!response.ok) throw Error((await response.text()).slice(0, 175))
        return (await response.json()).offset as number
      }
      let offset = await chunk(0, new Blob())
      while (offset < f.size) {
        setProgress("Uploading · " + Math.round((100 * offset) / f.size) + "%")
        offset = await chunk(offset, f.slice(offset, offset + 6 * 1024 ** 2))
      }
      localStorage.removeItem(key)
      await refresh()
    } catch (e) {
      setError((e as Error).message + " Select the same file to resume an interrupted upload.")
    } finally {
      setProgress("")
    }
  }
  return (
    <main className="flow">
      <section className="panel block uploader">
        <label>
          <CloudUpload size={30} />
          <strong>{progress || "Upload a photo or video"}</strong>
          <p>JPEG up to 8 MB · H.264 MP4 up to 2 GB</p>
          <input
            disabled={!!progress}
            type="file"
            accept="image/jpeg,video/mp4"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void upload(file)
              e.target.value = ""
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
      </section>
      <div className="projects">
        {data.assets.map((a) => (
          <article key={a.id} className="panel block stack">
            <MediaPreview id={a.id} photo={a.type === "photo"} alt={a.name} />
            <strong>{a.name}</strong>
            <div className="row">
              <button className="btn small" onClick={() => use(a.id)}>
                Prepare post
              </button>
              <button
                className="icon"
                aria-label={"Remove " + a.name}
                onClick={() => {
                  if (confirm("Remove this file from the library?"))
                    void run({ action: "removeFile", id: a.id })
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}

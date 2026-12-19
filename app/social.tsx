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
  Settings2,
  ArrowRight,
  ChevronRight,
  Play,
  Clock3,
  CloudUpload,
  Trash2,
  ShieldCheck,
  ExternalLink,
  CalendarClock,
  Send,
  FilePenLine,
  AlertTriangle,
  Layers,
  CheckCircle2,
  Lock,
} from "lucide-react"
import { Channel, Workspace, Job, visibleChannels as channels, pending, when } from "../lib/workflow"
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
  ["Google Drive", HardDrive],
  ["Post queue", ListVideo],
  ["Calendar", CalendarDays],
  ["Automation", Workflow],
  ["Accounts", UsersRound],
  ["Reports", ChartNoAxesCombined],
  ["Media library", Images],
  ["Studio", Clapperboard],
  ["Projects", FolderClosed],
  ["Gemini inbox", FolderSync],
  ["Settings", Settings2],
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
      notice("Cannot reach SocialFlow. Check that the server is running.")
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
      {c === "Facebook" ? (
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
        <div>
          <span className="section-kicker">Confirmed Platforms</span>
          <h2>Social accounts</h2>
        </div>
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
              <strong>{c === "Facebook" ? "Facebook Page" : "YouTube Channel"}</strong>
              <p className={"account-status " + (a ? "on" : "off")}>
                {a ? a.name : "Not connected"}
              </p>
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
          <div>
            <span className="section-kicker">Meta Page Selection</span>
            <h2>Select the Facebook Page to use</h2>
          </div>
          {data.pages.map((p) => (
            <button key={p.id} className="btn" onClick={() => run({ action: "page", id: p.id })}>
              {p.name}
            </button>
          ))}
        </section>
      )}
      <section className="panel block stack">
        <div>
          <span className="section-kicker">OAuth & Credentials</span>
          <h2>
            <ShieldCheck size={20} /> Connection setup
          </h2>
        </div>
        <div className="bp-summary-box">
          <strong>Existing API Settings & Logins Preserved</strong>
          All existing OAuth callbacks, environment secrets, encryption keys, and signed-in sessions remain unchanged by this layout update. Only Facebook Pages and YouTube Channels are active in scope.
        </div>
        {isBrowserDeskMode() ? (
          <p>
            This Cloudflare Pages deployment keeps your projects, media library and queue in this
            browser. Account sign-ins are handled by Pages Functions, which keep your tokens in
            encrypted cookies. Live posts are sent from this browser tab, so keep it open until a
            post finishes. Scheduled Drive publishing runs via the configured Cloudflare clock when enabled.
          </p>
        ) : (
          <p>
            Use the official sign-in pages to grant access. Add app credentials in Cloudflare
            secrets (or <code>.env.local</code> for local runs). Keep passwords and secret keys out
            of posts and frontend code.
          </p>
        )}
        <p>
          Keep <code>DAYFRAME_KEY</code> (at least 32 characters) unchanged after connecting so encrypted account tokens remain readable.
        </p>
        {(["meta", "google"] as const).map((provider) => (
          <div className="setup-row" id={provider} key={provider}>
            <div className="row">
              <strong>{provider === "meta" ? "Facebook Pages (Meta Graph API)" : "YouTube Channels (YouTube Data API v3)"}</strong>
              <span className={"tag " + (data.setup[provider] ? "Finished" : "Review")}>
                {data.setup[provider] ? "Ready to connect" : "Setup required"}
              </span>
            </div>
            {provider === "meta" ? (
              <p>
                Connect your Facebook Page. Configure Facebook Login with{" "}
                <code>META_APP_ID</code> and <code>META_APP_SECRET</code>.
              </p>
            ) : (
              <p>
                Enable YouTube Data API v3 and Google Drive API, and configure a web client with{" "}
                <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>.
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

const pipelineSteps = [
  ["01", "Video in Drive", "Upload MP4s to folder", "Google Drive"],
  ["02", "Folder Monitor", "Detect new or changed", "Google Drive"],
  ["03", "Dedupe Check", "File ID & checksum", "Settings"],
  ["04", "Video Queue", "Bulk batches (5+)", "Post queue"],
  ["05", "Scheduling", "Assigned IST slots", "Automation"],
  ["06", "Publishing", "Facebook & YouTube", "Accounts"],
  ["07", "Status & Logs", "Links & error retries", "Reports"],
] as const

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
  const failedCount = data.jobs.filter(
    (j) =>
      j.state === "Attention" ||
      Object.values(j.results).some((r) => r.status === "Failed"),
  ).length
  const stats = [
    {
      label: "In review",
      value: items.filter((j) => j.state === "Review" || j.state === "Preparing").length,
      icon: Clock3,
      tab: "Post queue",
    },
    {
      label: "Scheduled",
      value: items.filter((j) => j.state === "Scheduled" || j.state === "Sending").length,
      icon: CalendarClock,
      tab: "Post queue",
    },
    {
      label: "Published",
      value: data.jobs.filter((j) =>
        Object.values(j.results).some((r) => r.status === "Published"),
      ).length,
      icon: Send,
      tab: "Reports",
    },
    {
      label: "Failed / review",
      value: failedCount,
      icon: AlertTriangle,
      tab: "Post queue",
    },
    {
      label: "Projects",
      value: projects.length,
      icon: FilePenLine,
      tab: "Projects",
    },
  ] as const
  return (
    <main className="home-grid">
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-top">
            <div className="hero-copy">
              <div className="brand-eyebrow">
                <span>SOCIALFLOW</span>
                <span className="mode-pill">
                  {data.rule.mode === "Manual"
                    ? "Manual mode"
                    : data.rule.mode === "Review"
                      ? "Review before posting"
                      : "Automatic mode"}
                  {data.rule.mode !== "Manual" && !data.rule.live ? " · Rehearsal" : ""}
                </span>
              </div>
              <h2>Automated Video Publishing Platform</h2>
              <p>
                {data.rule.mode === "Manual"
                  ? "Monitor your Google Drive folder, queue videos in bulk (5 or more), and publish to connected Facebook Pages and YouTube Channels. No AI video-generation API required."
                  : "Active schedule at " +
                    data.rule.time +
                    " (" +
                    data.rule.zone +
                    ") publishing to " +
                    data.rule.channels.join(" & ") +
                    "."}
              </p>
              <div className="hero-actions">
                <button className="btn dark" onClick={() => go("Studio")}>
                  <Clapperboard size={16} />
                  Open studio
                </button>
                <button className="btn primary" onClick={() => go("Google Drive")}>
                  <HardDrive size={16} />
                  Google Drive
                </button>
                <button className="plain" onClick={() => go("Automation")}>
                  {data.rule.mode === "Manual" ? "Set up automation" : "Manage automation"}
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
          <div className="pillar-bar" aria-label="Platform pillars">
            <div className="pillar navy">
              Google Drive
              <span>Video Source</span>
            </div>
            <div className="pillar blue">
              Automated
              <span>Scheduling</span>
            </div>
            <div className="pillar teal">
              Facebook + YouTube
              <span>Publishing</span>
            </div>
          </div>
        </div>
      </section>

      <div className="stats">
        {stats.map(({ icon: Icon, tab, label, value }) => (
          <button className="panel" key={label} onClick={() => go(tab)}>
            <span>
              <Icon size={19} />
            </span>
            <div>
              <strong>{value}</strong>
              {label}
            </div>
          </button>
        ))}
      </div>

      <section className="panel pipeline-card">
        <div className="row">
          <div>
            <span className="section-kicker">End-to-end Operating Model</span>
            <h2>Automated publishing workflow</h2>
          </div>
          <button className="text-action" onClick={() => go("Settings")}>
            View scope <ChevronRight size={15} />
          </button>
        </div>
        <div className="pipeline-grid">
          {pipelineSteps.map(([num, title, desc, target]) => (
            <button
              key={num}
              className="pipeline-step"
              onClick={() => go(target)}
            >
              <b>{num}</b>
              <strong>{title}</strong>
              <small>{desc}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="panel block resume">
        <div className="row">
          <div>
            <span className="section-kicker">Local Studio Workspace</span>
            <h2>Continue editing</h2>
          </div>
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
          <div>
            <span className="section-kicker">Video Queue</span>
            <h2>Up next</h2>
          </div>
          <button className="text-action" onClick={() => go("Post queue")}>
            View queue <ChevronRight size={15} />
          </button>
        </div>
        {items.length ? (
          <div className="bp-table-wrap">
            <div className="bp-table-head compact-cols">
              <span />
              <span>Video & Schedule (IST)</span>
              <span>Platforms</span>
              <span>Status</span>
              <span />
            </div>
            {items.slice(0, 5).map((j) => (
              <JobRow key={j.id} j={j} show={show} />
            ))}
          </div>
        ) : (
          <div className="empty-inline">
            <p>
              {plans.length
                ? plans.length + " local plans saved. Open Calendar to schedule a post."
                : "No posts in the queue. Connect Google Drive or prepare a post to get started."}
            </p>
            <button className="btn small primary" onClick={() => go(plans.length ? "Calendar" : "Compose")}>
              {plans.length ? "Calendar" : "Prepare post"}
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export function JobRow({
  j,
  show,
  order,
}: {
  j: Job
  show: (j: Job) => void
  order?: number
}) {
  return (
    <button className="job-row" onClick={() => show(j)}>
      {order !== undefined ? (
        <span className="job-index">#{String(order).padStart(2, "0")}</span>
      ) : (
        <span className="job-art">
          {j.video ? <Picture scene={j.video.scenes[0]} ratio="1:1" artOnly /> : <Images size={19} />}
        </span>
      )}
      <div>
        <strong>{j.title}</strong>
        <p>
          {when(j.at)} IST · {j.live ? "Live" : "Rehearsal"}
          {j.geminiHash ? " · Folder import" : j.daily ? " · Daily schedule" : ""}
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
          <div>
            <span className="section-kicker">Publishing History Summary</span>
            <h2>Live publishing by platform</h2>
          </div>
          <table className="bp-data-table">
            <thead>
              <tr>
                <th>Platform</th>
                <th>Published</th>
                <th>Failed</th>
                <th>Metrics</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => {
                const published = rows.filter((j) => j.results[c]?.status === "Published")
                const failed = rows.filter((j) => j.results[c]?.status === "Failed").length
                const likes = published
                  .map((j) => j.results[c]?.likes)
                  .filter((x) => x !== undefined)
                const views = published
                  .map((j) => j.results[c]?.views)
                  .filter((x) => x !== undefined)
                return (
                  <tr key={c}>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <Brand c={c} />
                        {c === "Facebook" ? "Facebook Pages" : "YouTube Channels"}
                      </span>
                    </td>
                    <td>{published.length} published</td>
                    <td>{failed} failed</td>
                    <td>
                      {likes.length ? likes.reduce((a, b) => a + b, 0) + " likes" : "— likes"}
                      {c === "YouTube"
                        ? views.length
                          ? " · " + views.reduce((a, b) => a + b, 0) + " views"
                          : " · — views"
                        : ""}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p>Open a published post to refresh available metrics. Rehearsals are excluded.</p>
        </section>
      )}
      <section className="panel block stack">
        <div className="row">
          <div>
            <span className="section-kicker">
              {reports ? "Results & Error Tracking" : "Bulk Video Queue"}
            </span>
            <h2>{reports ? "Published & attempted" : "Posts & history"}</h2>
          </div>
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
        {!reports && (
          <div className="queue-note">
            <Layers size={16} />
            Supports bulk batches of 5 or more videos with no five-video maximum. Each video receives its own queue record, schedule slot, and publishing status.
          </div>
        )}
        {rows.length ? (
          <div className="bp-table-wrap">
            <div className="bp-table-head">
              <span>{reports ? "Item" : "Order"}</span>
              <span>Video & Schedule</span>
              <span>Destinations</span>
              <span>Status</span>
              <span />
            </div>
            {rows.map((j, idx) => (
              <JobRow key={j.id} j={j} show={show} order={idx + 1} />
            ))}
          </div>
        ) : (
          <div className="blank">
            <ListVideo size={30} />
            <h2>{reports ? "No live results yet" : "No matching posts"}</h2>
            <p>Choose a project, connect Google Drive, or upload a file to get started.</p>
            <button className="btn primary" onClick={() => go("Compose")}>
              Prepare post
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export function SettingsView({
  data,
  projects,
  go,
}: {
  data: Workspace
  projects: Project[]
  go: Go
}) {
  const browserMode = isBrowserDeskMode()
  return (
    <main className="flow">
      <div className="bp-summary-box">
        <strong>Project Model Summary</strong>
        Google Drive is the video source. SocialFlow monitors the selected folder, queues new videos in bulk (5 or more), schedules them, and publishes to connected Facebook Pages and YouTube Channels. No AI video-generation API is required.
      </div>
      <div className="settings-grid">
        <section className="panel block stack">
          <div>
            <span className="section-kicker">Operational Configuration</span>
            <h2>Automation & defaults</h2>
          </div>
          <table className="bp-data-table">
            <thead>
              <tr>
                <th>Setting</th>
                <th>Current State</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Platforms in scope</td>
                <td>Facebook Pages & YouTube Channels only</td>
              </tr>
              <tr>
                <td>Video source</td>
                <td>Google Drive API (read-only folder monitoring)</td>
              </tr>
              <tr>
                <td>Duplicate handling</td>
                <td>Unique Drive file ID & MD5 checksum reserved before upload</td>
              </tr>
              <tr>
                <td>Bulk queue capacity</td>
                <td>5 videos or more (no 5-video limit)</td>
              </tr>
              <tr>
                <td>Schedule mode</td>
                <td>
                  {data.rule.mode} ({data.rule.time} · {data.rule.zone})
                </td>
              </tr>
              <tr>
                <td>Default destinations</td>
                <td>{data.rule.channels.join(", ")}</td>
              </tr>
              <tr>
                <td>AI video generation</td>
                <td>Not required — user-supplied MP4s & manual metadata</td>
              </tr>
            </tbody>
          </table>
          <div className="quick-links">
            <button className="btn small primary" onClick={() => go("Google Drive")}>
              Configure Drive folder
            </button>
            <button className="btn small" onClick={() => go("Automation")}>
              Schedule manager
            </button>
            <button className="btn small" onClick={() => go("Accounts")}>
              Platform accounts
            </button>
          </div>
        </section>

        <section className="panel block stack">
          <div>
            <span className="section-kicker">Security & Storage</span>
            <h2>
              <Lock size={19} /> API & login status
            </h2>
          </div>
          <table className="bp-data-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Storage mode</td>
                <td>
                  {browserMode
                    ? "Cloudflare Pages (encrypted cookies + D1 for Drive)"
                    : "Local/hosted backend (SQLite + persistent disk)"}
                </td>
              </tr>
              <tr>
                <td>YouTube / Drive API</td>
                <td>
                  <span className={"tag " + (data.setup.google ? "Finished" : "Review")}>
                    {data.setup.google ? "Configured" : "Setup required"}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Facebook Page API</td>
                <td>
                  <span className={"tag " + (data.setup.meta ? "Finished" : "Review")}>
                    {data.setup.meta ? "Configured" : "Setup required"}
                  </span>
                </td>
              </tr>
              <tr>
                <td>Connected YouTube</td>
                <td>{data.accounts.YouTube?.name ?? "Not connected"}</td>
              </tr>
              <tr>
                <td>Connected Facebook</td>
                <td>{data.accounts.Facebook?.name ?? "Not connected"}</td>
              </tr>
              <tr>
                <td>Local Studio projects</td>
                <td>
                  {projects.length} {projects.length === 1 ? "project" : "projects"} saved in browser
                </td>
              </tr>
            </tbody>
          </table>
          <p className="hint">
            <CheckCircle2 size={15} /> All existing API keys, OAuth redirect URLs, encrypted session cookies, and owner login settings stay intact and are never modified from this page.
          </p>
        </section>
      </div>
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

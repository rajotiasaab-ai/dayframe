"use client"

import { useEffect, useRef, useState } from "react"
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Menu,
  Send,
  PanelLeft,
  Bell,
  CloudCheck,
  Copy,
  Download,
  HardDrive,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react"
import { formats, Plan, platforms, Project, sample, total, validVideo } from "../lib/project"
import { canRenderInBrowser, renderProjectToMp4 } from "../lib/browser-render"
import { isBrowserDeskMode } from "../lib/browser-desk"
import { Picture, Studio, timestamp } from "./studio"

import { menu, Tab, useDesk, Accounts, Dashboard, Library, Queue, SettingsView } from "./social"
import { Automation, Compose, Details, SoundPicker } from "./publishing"
import { Job, Sound, localTime } from "../lib/workflow"
import { GeminiInbox } from "./gemini"
import { DriveInbox } from "./drive"
const storage = "dayframe-workspace-v1"
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date())
const blankPlan = (date = today()): Plan => ({
  date,
  time: "09:00",
  channels: [...platforms],
  caption: "",
})

function Logo() {
  return (
    <span className="logo">
      <svg width="34" height="34" viewBox="0 0 40 40" fill="none" aria-hidden>
        <rect width="40" height="40" rx="10" fill="#1e293b" />
        <rect x="4" y="29" width="11" height="4" rx="2" fill="#475569" />
        <rect x="15" y="29" width="10" height="4" rx="2" fill="#2563eb" />
        <rect x="25" y="29" width="11" height="4" rx="2" fill="#14b8a6" />
        <path
          d="M14 9.5Q12 8.5 12 11v12.5Q12 26 14.5 24.7L27.2 18.4Q29.2 17.3 27.2 16.1Z"
          fill="#ffffff"
        />
        <path d="M21 12.7L27.2 16.1Q29.2 17.3 27.2 18.4L21 21.5Z" fill="#2dd4bf" />
      </svg>
      <span className="logo-text">
        <strong>SOCIALFLOW</strong>
        <small>YOUTUBE + FACEBOOK</small>
      </span>
    </span>
  )
}

function Avatar() {
  return (
    <span className="profile-badge" aria-hidden>
      SF
    </span>
  )
}

function Dialog({
  title,
  children,
  close,
}: {
  title: string
  children: React.ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article>
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}

function Calendar({
  projects,
  edit,
  plan,
  jobs,
  show,
}: {
  projects: Project[]
  edit: (p: Project) => void
  plan: (date: string, p?: Project) => void
  jobs: Job[]
  show: (j: Job) => void
}) {
  const [month, setMonth] = useState(() => new Date(today().slice(0, 7) + "-01T12:00:00"))
  const y = month.getFullYear(),
    m = month.getMonth()
  const monthName = month.toLocaleString("en-US", { month: "long", year: "numeric" })
  const first = (month.getDay() + 6) % 7
  const count = new Date(y, m + 1, 0).getDate()
  return (
    <main className="calendar panel">
      <div className="row">
        <h2>{monthName}</h2>
        <div className="actions">
          <button
            aria-label="Previous month"
            className="icon"
            onClick={() => setMonth(new Date(y, m - 1, 1))}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="btn"
            onClick={() => setMonth(new Date(today().slice(0, 7) + "-01T12:00:00"))}
          >
            Today
          </button>
          <button
            aria-label="Next month"
            className="icon"
            onClick={() => setMonth(new Date(y, m + 1, 1))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <p>
        All times in India Standard Time. Drafts are reminders. Select any queued post to see its
        delivery details.
      </p>
      <div className="month">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <strong key={d}>{d}</strong>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const date = [y, String(m + 1).padStart(2, "0"), String(i + 1).padStart(2, "0")].join("-")
          return (
            <div key={date} style={i === 0 ? { gridColumnStart: first + 1 } : {}}>
              <button
                className={"day" + (date === today() ? " today" : "")}
                aria-label={"Plan for " + date}
                onClick={() => plan(date)}
              >
                {i + 1}
              </button>
              {projects
                .filter((p) => p.plan?.date === date)
                .sort((a, b) => a.plan!.time.localeCompare(b.plan!.time))
                .map((p) => (
                  <button key={p.id} className="event" title={p.title} onClick={() => edit(p)}>
                    {p.plan!.time} · Draft · {p.title}
                  </button>
                ))}
              {jobs
                .filter((j) => j.state !== "Cancelled" && localTime(j.at).slice(0, 10) === date)
                .map((j) => (
                  <button key={j.id} className="event queued" onClick={() => show(j)}>
                    {localTime(j.at).slice(11)} · {j.live ? j.state : "Test"} · {j.title}
                  </button>
                ))}
            </div>
          )
        })}
      </div>
    </main>
  )
}

export default function Home() {
  const [projects, setProjects] = useState<Project[]>([sample])
  const [active, setActive] = useState(sample.id)
  const [ready, setReady] = useState(false)
  const [saved, setSaved] = useState(true)
  const [tab, setTab] = useState<Tab>("Dashboard")
  const [collapsed, collapse] = useState(false)
  const [drawer, expand] = useState(false)
  const [asset, chooseAsset] = useState<string>()
  const [job, chooseJob] = useState("")
  const [sound, setSound] = useState<Sound>("Silent")
  const { data, run, busy, message, notice, refresh, renderJob, renderingId } = useDesk()
  const current = data?.jobs.find((j) => j.id === job)
  const alerts = data?.jobs.filter((j) => j.state === "Review" || j.state === "Attention").length ?? 0
  function go(next: Tab) {
    setTab(next)
    if (next !== "Compose") chooseAsset(undefined)
    expand(false)
    notice("")
    window.scrollTo(0, 0)
  }
  function show(j: Job) {
    chooseJob(j.id)
    go("Post details")
  }
  const [modal, setModal] = useState<
    "new" | "rename" | "plan" | "delete" | "workspace" | "export" | null
  >(null)
  const [title, setTitle] = useState("")
  const [source, setSource] = useState<Project>()
  const [draft, setDraft] = useState<Plan>(blankPlan)
  const [target, setTarget] = useState(sample.id)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [error, setError] = useState("")
  const project = projects.find((p) => p.id === active) ?? projects[0]
  const close = () => setModal(null)
  useEffect(() => {
    const connection = new URLSearchParams(location.search).get("connection")
    if (connection) {
      setTab(connection.startsWith("drive") ? "Google Drive" : "Accounts")
      notice(
        connection === "drive" ? "Google Drive connected." :
        connection === "drive_failed" ? "Google Drive sign-in failed. Check the app permissions and try again." :
        connection === "select"
          ? "Choose a Page below to finish connecting."
          : connection === "youtube"
            ? "YouTube connected."
            : "Could not connect. Check your permission settings and redirect address.",
      )
      history.replaceState(null, "", "/")
    }
    try {
      const data = localStorage.getItem(storage)
      if (data) {
        const state = JSON.parse(data)
        if (!state.projects?.length || !state.projects.every(validVideo))
          throw Error("Unreadable project")
        setProjects(state.projects)
        setActive(state.active)
      }
      setReady(true)
    } catch {
      setSaved(false)
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    try {
      localStorage.setItem(storage, JSON.stringify({ projects, active }))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [active, projects, ready])
  function update(patch: Partial<Project>, id = active) {
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }
  function open(p: Project) {
    setActive(p.id)
    go("Studio")
    close()
  }
  function create(p?: Project) {
    setSource(p)
    setTitle(p ? p.title + " copy" : "Untitled video")
    setModal("new")
  }
  function plan(date: string, p = project) {
    setDraft({ ...(p.plan ?? blankPlan(date)), date })
    setTarget(p.id)
    setModal("plan")
  }
  async function download() {
    setExporting(true)
    setExportProgress(0)
    setError("")
    try {
      let blob: Blob
      if (!data?.setup.cloudRender && canRenderInBrowser()) {
        blob = await renderProjectToMp4(
          { ratio: project.ratio, scenes: project.scenes },
          sound,
          (pct) => setExportProgress(pct),
        )
      } else {
        const response = await fetch("/api/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ratio: project.ratio, scenes: project.scenes, sound }),
        })
        if (!response.ok)
          throw Error(
            response.status === 409 || response.status === 422
              ? await response.text()
              : "Export failed. Check the local server and FFmpeg installation.",
          )
        blob = await response.blob()
      }
      const link = document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = project.title.replace(/[^\p{L}\p{N} _-]/gu, "_") + ".mp4"
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export video.")
    } finally {
      setExporting(false)
      setExportProgress(0)
    }
  }
  return (
    <div
      className={
        "shell" +
        (collapsed ? " compact" : "") +
        (drawer ? " drawer" : "") +
        (tab === "Studio" ? " editing" : "")
      }
    >
      {drawer && (
        <button className="shade" aria-label="Close navigation" onClick={() => expand(false)} />
      )}
      <aside>
        <div className="side-heading">
          <button className="home-logo" aria-label="SocialFlow home" onClick={() => go("Dashboard")}>
            <Logo />
          </button>
          <button
            className="icon collapse"
            aria-label="Collapse sidebar"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft size={17} />
          </button>
        </div>
        <nav>
          {menu.map(([name, Icon], i) => (
            <div key={name}>
              {[0, 7, 11].includes(i) && (
                <div className="group-name">
                  {i === 0 ? "Publishing" : i === 7 ? "Studio & Tools" : "System"}
                </div>
              )}
              <button
                title={name}
                aria-label={name}
                aria-current={
                  tab === name || (tab === "Post details" && name === "Post queue") ? "page" : undefined
                }
                onClick={() => go(name)}
              >
                <Icon size={19} />
                <span>{name}</span>
                {name === "Post queue" && !!alerts && <b>{alerts}</b>}
              </button>
            </div>
          ))}
        </nav>
        <button
          className="profile"
          onClick={() => setModal("workspace")}
          aria-label="Workspace settings"
        >
          <Avatar />
          <span>
            My workspace
            <small>
              {isBrowserDeskMode()
                ? "Browser mode"
                : !data
                  ? "Connecting…"
                  : Date.now() - data.heartbeat < 90000
                    ? "Scheduler online"
                    : "Check scheduler"}
            </small>
          </span>
        </button>
      </aside>
      <div className="container">
        <div className="mobile-bar">
          <button className="icon" aria-label="Open navigation" onClick={() => expand(true)}>
            <Menu size={22} />
          </button>
          <Logo />
        </div>
        <div className="toolbar">
          {tab === "Studio" ? (
            <>
              <div className="title">
                <h1>{project.title}</h1>
                <button
                  className="icon"
                  aria-label="Rename video"
                  onClick={() => {
                    setTitle(project.title)
                    setModal("rename")
                  }}
                >
                  <Pencil size={17} />
                </button>
                {saved && (
                  <span className="saved" title="Saved in this browser">
                    <CloudCheck size={17} />
                    Saved
                  </span>
                )}
              </div>
              <div className="actions">
                <button className="btn" onClick={() => plan(project.plan?.date ?? today())}>
                  <CalendarPlus size={17} />
                  {project.plan ? "Edit plan" : "Plan post"}
                </button>
                <button className="btn" onClick={() => go("Compose")}>
                  <Send size={16} />
                  Post
                </button>
                <button
                  className="btn primary"
                  onClick={() => {
                    setError("")
                    setModal("export")
                  }}
                >
                  <Download size={18} />
                  Export video
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="page-title">
                <span className="page-eyebrow">SOCIALFLOW / PROJECT BLUEPRINT</span>
                <h1>{tab === "Compose" ? "Prepare post" : tab}</h1>
                {tab === "Dashboard" && (
                  <p>
                    {new Date(today() + "T12:00:00").toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </p>
                )}
              </div>
              <div className="actions">
                {tab === "Dashboard" && (
                  <button
                    className="icon bell"
                    aria-label="Posting alerts"
                    onClick={() => go("Post queue")}
                  >
                    <Bell size={19} />
                    {!!alerts && <b />}
                  </button>
                )}
                {tab === "Calendar" && (
                  <button className="btn primary" onClick={() => plan(project.plan?.date ?? today())}>
                    <CalendarPlus size={17} />
                    Plan post
                  </button>
                )}
                {["Dashboard", "Projects"].includes(tab) && (
                  <button className="btn primary" onClick={() => create()}>
                    <Plus size={17} />
                    New video
                  </button>
                )}
                {["Post queue", "Media library", "Reports"].includes(tab) && (
                  <button className="btn primary" onClick={() => go("Compose")}>
                    <Plus size={17} />
                    Prepare post
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        {!saved && (
          <p role="alert">Browser storage unavailable. Edits are only kept until you reload.</p>
        )}
        {message && (
          <div className="notice" role="alert">
            {message}
            <button className="icon" aria-label="Dismiss" onClick={() => notice("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {!data && !message && tab !== "Studio" && <p>Loading workspace…</p>}
        {data && tab === "Dashboard" && (
          <Dashboard data={data} go={go} projects={projects} project={project} show={show} />
        )}
        {data && tab === "Automation" && <Automation data={data} run={run} busy={busy} go={go} />}
        {data && <GeminiInbox visible={tab === "Gemini inbox"} data={data} run={run} go={go} show={show} />}
        {data && tab === "Google Drive" && <DriveInbox data={data} go={go} />}
        {data && tab === "Accounts" && <Accounts data={data} run={run} go={go} />}
        {data && tab === "Settings" && <SettingsView data={data} projects={projects} go={go} />}
        {data && tab === "Compose" && (
          <Compose
            project={project}
            projects={projects}
            asset={asset}
            data={data}
            run={run}
            refresh={refresh}
            busy={busy}
            go={go}
          />
        )}
        {data && tab === "Media library" && (
          <Library
            data={data}
            run={run}
            refresh={refresh}
            use={(id) => {
              chooseAsset(id)
              go("Compose")
            }}
          />
        )}
        {data && (tab === "Reports" || tab === "Post queue") && (
          <Queue key={tab} reports={tab === "Reports"} data={data} show={show} go={go} />
        )}
        {current && tab === "Post details" && (
          <Details
            key={current.id}
            j={current}
            cloudRender={data?.setup.cloudRender ?? false}
            rendering={renderingId === current.id}
            renderJob={renderJob}
            run={run}
            go={go}
            busy={busy}
            copy={() => {
              if (current.video) {
                const next = {
                  ...current.video,
                  id: crypto.randomUUID(),
                  title: current.title.slice(0, 70),
                }
                setProjects([next, ...projects])
                open(next)
              }
            }}
          />
        )}
        {tab === "Studio" && <Studio key={project.id} project={project} update={update} />}
        {tab === "Projects" && (
          <main className="projects">
            {projects.map((p) => (
              <article className="panel project" key={p.id}>
                <button onClick={() => open(p)}>
                  <div>
                    <Picture scene={p.scenes[0]} ratio={p.ratio} />
                  </div>
                  <strong>{p.title}</strong>
                </button>
                <div className="row">
                  <span>
                    {p.scenes.length} {p.scenes.length === 1 ? "scene" : "scenes"} ·{" "}
                    {timestamp(total(p.scenes))}
                  </span>
                  <button
                    className="icon"
                    title="Duplicate video"
                    aria-label={"Duplicate " + p.title}
                    onClick={() => create(p)}
                  >
                    <Copy size={17} />
                  </button>
                  <button
                    className="icon"
                    title="Delete video"
                    aria-label={"Delete " + p.title}
                    disabled={projects.length === 1}
                    onClick={() => {
                      setSource(p)
                      setModal("delete")
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                <button className="btn" onClick={() => plan(p.plan?.date ?? today(), p)}>
                  <CalendarDays size={16} />
                  {p.plan ? p.plan.date + " · " + p.plan.time : "Plan post"}
                </button>
              </article>
            ))}
          </main>
        )}
        {tab === "Calendar" && (
          <Calendar
            projects={projects}
            plan={plan}
            edit={(p) => plan(p.plan!.date, p)}
            jobs={data?.jobs ?? []}
            show={show}
          />
        )}
      </div>
      {(modal === "new" || modal === "rename") && (
        <Dialog
          title={modal === "rename" ? "Rename video" : source ? "Duplicate video" : "New video"}
          close={close}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!title.trim()) return
              if (modal === "rename") {
                update({ title: title.trim() })
                close()
                return
              }
              const next: Project = {
                title: title.trim(),
                id: crypto.randomUUID(),
                ratio: source?.ratio ?? "9:16",
                scenes: source?.scenes.map((s) => ({ ...s, id: crypto.randomUUID() })) ?? [
                  { ...sample.scenes[0], text: "" },
                ],
              }
              setProjects([next, ...projects])
              open(next)
            }}
          >
            <label>
              Video name
              <input
                required
                autoFocus
                onFocus={(e) => e.target.select()}
                maxLength={70}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {modal === "new" && (
              <label>
                Start with
                <select
                  value={source?.id ?? ""}
                  onChange={(e) => setSource(projects.find((p) => p.id === e.target.value))}
                >
                  <option value="">Blank video</option>
                  {projects.map((p) => (
                    <option value={p.id} key={p.id}>
                      Copy of {p.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="btn primary" disabled={!title.trim()}>
              {modal === "rename" ? "Save name" : "Create video"}
            </button>
          </form>
        </Dialog>
      )}
      {modal === "plan" && (
        <Dialog title="Plan post" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              update({ plan: draft }, target)
              close()
            }}
          >
            <p>
              Save a draft reminder here, or continue to publishing to choose rehearsal or live delivery.
            </p>
            <label>
              Video
              <select
                value={target}
                onChange={(e) => {
                  const p = projects.find((x) => x.id === e.target.value)!
                  setTarget(p.id)
                  setDraft({ ...(p.plan ?? blankPlan(draft.date)), date: draft.date })
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="row dates">
              <label>
                Date
                <input
                  type="date"
                  required
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <label>
                Time (IST)
                <input
                  type="time"
                  required
                  value={draft.time}
                  onChange={(e) => setDraft({ ...draft, time: e.target.value })}
                />
              </label>
            </div>
            <div className="channels">
              {platforms.map((name) => (
                <label key={name}>
                  <input
                    type="checkbox"
                    checked={draft.channels.includes(name)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        channels: e.target.checked
                          ? [...draft.channels, name]
                          : draft.channels.filter((c) => c !== name),
                      })
                    }
                  />
                  {name}
                </label>
              ))}
            </div>
            <label>
              Caption
              <textarea
                placeholder="Add a caption…"
                value={draft.caption}
                onChange={(e) => setDraft({ ...draft, caption: e.target.value })}
              />
            </label>
            {projects.find((p) => p.id === target)?.plan && (
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  update({ plan: undefined }, target)
                  close()
                }}
              >
                Remove existing plan
              </button>
            )}
            <button className="btn primary" disabled={!draft.channels.length}>
              Save plan
            </button>
            <button
              className="btn"
              type="button"
              disabled={!draft.channels.length}
              onClick={() => {
                update({ plan: draft }, target)
                setActive(target)
                close()
                go("Compose")
              }}
            >
              Continue to publishing
            </button>
          </form>
        </Dialog>
      )}
      {modal === "delete" && source && (
        <Dialog title="Delete video?" close={close}>
          <p>This permanently removes “{source.title}” and its posting plan from this browser.</p>
          <button
            className="btn primary"
            onClick={() => {
              const remaining = projects.filter((p) => p.id !== source.id)
              if (source.id === active) setActive(remaining[0].id)
              setProjects(remaining)
              close()
            }}
          >
            Delete video
          </button>
        </Dialog>
      )}
      {modal === "workspace" && (
        <Dialog title="My workspace" close={close}>
          <p>
            <HardDrive size={17} /> Your {projects.length === 1 ? "project is" : "projects are"} saved in
            this browser on this device. Clearing site data removes your work.
          </p>
          <p>
            {isBrowserDeskMode()
              ? "This Cloudflare Pages deployment uses browser-local storage for Studio items and encrypted cookies + D1 for Drive automation. The calendar uses India Standard Time."
              : "Media, connections and the queue are stored on the backend. Scheduled posts run automatically even when this browser is closed. The calendar uses India Standard Time."}
          </p>
          <button
            className="btn primary"
            onClick={() => {
              close()
              go("Settings")
            }}
          >
            Open Settings
          </button>
        </Dialog>
      )}
      {modal === "export" && (
        <Dialog
          title="Export video"
          close={() => {
            if (!exporting) close()
          }}
        >
          <strong>{project.title}</strong>
          <p>
            MP4 · {formats[project.ratio].join(" × ")} · 24 fps · {timestamp(total(project.scenes))}
          </p>
          <SoundPicker value={sound} change={setSound} />
          {!data?.setup.cloudRender && (sound === "Narration" || sound === "Both") && (
            <p className="hint">
              Browser export renders video and music locally. Voice narration requires an optional
              FFmpeg renderer.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={exporting} className="btn primary" onClick={download}>
            {exporting ? (
              <>
                <LoaderCircle className="spin" size={17} />
                {exportProgress > 0 ? `Rendering video… ${exportProgress}%` : "Rendering video…"}
              </>
            ) : (
              <>
                <Download size={17} />
                Download MP4
              </>
            )}
          </button>
        </Dialog>
      )}
    </div>
  )
}

import { useState } from "react"
import {
  CalendarClock,
  Check,
  CheckCheck,
  Clapperboard,
  Download,
  ExternalLink,
  FlaskConical,
  HardDrive,
  Play,
  Send,
  Settings2,
  Sparkles,
} from "lucide-react"
import { Project } from "../lib/project"
import {
  Workspace,
  Job,
  Post,
  Rule,
  Sound,
  visibleChannels as channels,
  when,
  localTime,
  timeValue,
  incoming,
  pending,
} from "../lib/workflow"
import { Brand, Go, MediaPreview, Run, useMediaUrl } from "./social"
import { DriveInbox } from "./drive"
import { Picture } from "./studio"
import { canRenderInBrowser, renderAndUploadJob, renderProjectToMp4 } from "../lib/browser-render"
import { isBrowserDeskMode, saveBrowserRenderedJob } from "../lib/browser-desk"

export function SoundPicker({ value, change }: { value: Sound; change: (s: Sound) => void }) {
  return (
    <label>
      Soundtrack
      <select value={value} onChange={(e) => change(e.target.value as Sound)}>
        <option>Silent</option>
        <option value="Music">Original music</option>
        <option value="Narration">English narration</option>
        <option value="Both">Music and narration</option>
      </select>
    </label>
  )
}

function Targets({
  data,
  value,
  change,
  go,
  photo = false,
}: {
  data: Workspace
  value: Rule | Post
  change: (patch: Partial<Rule & Post>) => void
  go: Go
  photo?: boolean
}) {
  return (
    <>
      <div className="stack">
        <strong>Destinations</strong>
        {channels.map((c) => {
          const account = data.accounts[c]
          const on = value.channels.includes(c)
          return (
            <label className={"destination" + (on ? " chosen" : "")} key={c}>
              <input
                type="checkbox"
                checked={on}
                disabled={photo && c === "YouTube"}
                onChange={() =>
                  change({
                    channels: on ? value.channels.filter((x) => x !== c) : [...value.channels, c],
                  })
                }
              />
              <Brand c={c} />
              <span>{c}</span>
              <small>
                {photo && c === "YouTube" ? "Video only" : (account?.name ?? "Not connected")}
              </small>
            </label>
          )
        })}
      </div>
      <label>
        Delivery
        <select
          value={value.live ? "live" : "test"}
          onChange={(e) => change({ live: e.target.value === "live" })}
        >
          <option value="test">Rehearsal · keep it local</option>
          <option value="live">Live · post publicly</option>
        </select>
      </label>
      {value.live && value.channels.some((c) => !data.accounts[c]) && (
        <div className="hint">
          Connect each selected destination to post publicly.{" "}
          <button type="button" className="text-action" onClick={() => go("Accounts")}>
            Manage accounts
          </button>
        </div>
      )}
      {value.live && value.channels.includes("YouTube") && (
        <label>
          YouTube audience
          <select
            required
            value={value.audience}
            onChange={(e) => change({ audience: e.target.value as Post["audience"] })}
          >
            <option value="unset">Choose an audience</option>
            <option value="general">Not made for kids</option>
            <option value="kids">Made for kids</option>
          </select>
        </label>
      )}
      {value.live && value.channels.includes("YouTube") && "title" in value && (
        <label className="destination">
          <input
            type="checkbox"
            checked={!!value.synthetic}
            onChange={(e) => change({ synthetic: e.target.checked })}
          />
          Contains realistic altered or synthetic media
        </label>
      )}
      {!value.live && (
        <p className="hint">
          <FlaskConical size={16} /> Rehearsals prepare the media locally. Nothing is sent to social
          accounts.
        </p>
      )}
    </>
  )
}
function accountIds(data: Workspace) {
  return Object.fromEntries(channels.map((c) => [c, data.accounts[c]?.id ?? ""]))
}
function names(data: Workspace, v: Rule | Post) {
  return v.channels.map((c) => c + " (" + (data.accounts[c]?.name ?? "not connected") + ")").join(", ")
}
export function Automation({
  data,
  run,
  go,
  busy,
}: {
  data: Workspace
  run: Run
  go: Go
  busy: boolean
}) {
  const [source, setSource] = useState<"drive" | "studio">(
    isBrowserDeskMode() ? "drive" : "studio",
  )
  const [value, set] = useState<Rule>(data.rule)
  const [saved, setSaved] = useState(false)
  function change(patch: Partial<Rule>) {
    set({ ...value, ...patch })
    setSaved(false)
  }
  const active = value.mode !== "Manual"
  const next = incoming(value)
  async function apply() {
    const count = data.jobs.filter(
      (j) => j.daily && ["Preparing", "Review", "Scheduled"].includes(j.state),
    ).length
    const warnings = [
      count ? "Saving cancels " + count + " pending daily edition(s)." : "",
      active && value.ai ? "The daily run will use your paid OpenAI API key." : "",
      active && value.live
        ? (value.mode === "Automatic"
            ? "Publish publicly every day without further review to "
            : "Allow posting after approval to ") +
          names(data, value) +
          "?"
        : "",
    ].filter(Boolean)
    if (warnings.length && !confirm(warnings.join("\n"))) return
    if (await run({ action: "rule", rule: { ...value, accounts: accountIds(data) } })) setSaved(true)
  }
  return (
    <main className="flow">
      <section className="panel block">
        <div className="row">
          <div>
            <span className="section-kicker">Video Source</span>
            <h2>Automation source</h2>
          </div>
          <span className={"tag " + (source === "drive" ? "Finished" : "")}>
            {source === "drive" ? "Google Drive" : "Studio generator"}
          </span>
        </div>
        <div className="mode-grid source-grid">
          <button
            type="button"
            className={source === "drive" ? "picked" : ""}
            aria-pressed={source === "drive"}
            onClick={() => setSource("drive")}
          >
            <HardDrive size={22} />
            <strong>
              Google Drive folder <span className="source-pill">Recommended</span>
            </strong>
            <p>
              Automatically pull MP4 videos from your Google Drive folder and upload daily to
              Facebook Pages and YouTube Channels even when this browser is closed.
            </p>
            {source === "drive" && <Check size={17} />}
          </button>
          <button
            type="button"
            className={source === "studio" ? "picked" : ""}
            aria-pressed={source === "studio"}
            onClick={() => setSource("studio")}
          >
            <Clapperboard size={22} />
            <strong>Studio generator</strong>
            <p>
              Create a daily animated video locally from your own lines or an optional AI script
              and queue rehearsals or scheduled posts.
            </p>
            {source === "studio" && <Check size={17} />}
          </button>
        </div>
      </section>
      {source === "drive" ? (
        <DriveInbox data={data} go={go} embedded />
      ) : (
        <>
          <section className="panel block">
            <div className="row">
              <div>
                <span className="section-kicker">Schedule Manager</span>
                <h2>Posting mode</h2>
              </div>
              <span className="tag">Current · {data.rule.mode}</span>
            </div>
        <div className="mode-grid">
          {(
            [
              ["Manual", Play, "Choose each video and posting time yourself."],
              ["Review", CheckCheck, "Prepare a video daily and wait for your approval."],
              ["Automatic", Sparkles, "Prepare and run a post every day at your chosen time."],
            ] as const
          ).map(([name, Icon, description]) => (
            <button
              key={name}
              className={value.mode === name ? "picked" : ""}
              aria-pressed={value.mode === name}
              onClick={() => change({ mode: name })}
            >
              <Icon size={22} />
              <strong>{name}</strong>
              <p>{description}</p>
              {value.mode === name && <Check size={17} />}
            </button>
          ))}
        </div>
      </section>
      <form
        className="social-form"
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        <section className="panel block stack">
          <h2>
            <Settings2 size={19} />
            Daily video
          </h2>
          <label>
            Script source
            <select
              value={value.ai ? "ai" : "local"}
              onChange={(e) => change({ ai: e.target.value === "ai" })}
            >
              <option value="local">My own lines · offline</option>
              <option disabled={!data.setup.ai} value="ai">
                AI script and caption{" "}
                {data.setup.ai
                  ? ""
                  : data.setup.aiNeedsPassword
                    ? "· set DAYFRAME_PASSWORD to protect key"
                    : "· requires an API key"}
              </option>
            </select>
          </label>
          {data.setup.aiNeedsPassword && (
            <p className="hint" role="status">
              OPENAI_API_KEY is configured. Add <code>DAYFRAME_PASSWORD</code> in Cloudflare Pages
              Settings to protect your API key before generating AI scripts.
            </p>
          )}
          <label>
            {value.ai ? "Topics" : "Daily lines"}
            <textarea
              maxLength={1800}
              required
              rows={5}
              value={value.topics}
              onChange={(e) => change({ topics: e.target.value })}
            />
          </label>
          <p>
            {value.ai
              ? "Each prompt goes to OpenAI to write three scenes and a caption. API usage may incur charges."
              : "Enter one line per day. SocialFlow cycles through them, adding opening and closing scenes. Set OPENAI_API_KEY to enable AI writing."}
          </p>
          <label>
            Hashtags
            <input
              maxLength={250}
              value={value.tags}
              onChange={(e) => change({ tags: e.target.value })}
            />
          </label>
          <SoundPicker value={value.sound} change={(sound) => change({ sound })} />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async () => {
              if (value.ai && !confirm("Send the next topic to OpenAI to generate a paid test script?"))
                return
              if (await run({ action: "trial", rule: value })) go("Post queue")
            }}
          >
            <FlaskConical size={17} />
            Generate test video
          </button>
        </section>
        <section className="panel block stack">
          <h2>
            <CalendarClock size={19} />
            Daily schedule
          </h2>
          <div className="row dates">
            <label>
              Time
              <input
                type="time"
                required
                value={value.time}
                onChange={(e) => change({ time: e.target.value })}
              />
            </label>
            <label>
              Time zone
              <select value={value.zone} onChange={(e) => change({ zone: e.target.value })}>
                {[...new Set(["Asia/Kolkata", "UTC", ...Intl.supportedValuesOf("timeZone")])].map(
                  (t) => (
                    <option key={t}>{t}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          <Targets data={data} value={value} change={change} go={go} />
          <p>
            {active && value.time
              ? "Next time · " +
                when(next, value.zone) +
                ". " +
                (isBrowserDeskMode()
                  ? "Browser mode runs daily rehearsals while this tab is open, with no database or storage required."
                  : data.setup.cloudRender
                    ? "The server prepares one edition per day, up to an hour early."
                    : "The backend generates each daily edition up to an hour early; open SocialFlow in your browser to render the MP4.")
              : "Manual mode keeps the daily routine off. You can still run a test."}
          </p>
          <button className="btn primary" disabled={busy || !value.channels.length}>
            {active ? "Save daily routine" : "Save manual mode"}
          </button>
          {saved && (
            <span role="status" className="success">
              Saved · {value.mode}
              {active && (value.live ? " · Live" : " · Rehearsal")}
            </span>
          )}
        </section>
      </form>
        </>
      )}
    </main>
  )
}

export function Compose({
  data,
  run,
  refresh,
  go,
  busy,
  project,
  projects,
  asset,
}: {
  data: Workspace
  run: Run
  refresh: () => Promise<void>
  go: Go
  busy: boolean
  project: Project
  projects: Project[]
  asset?: string
}) {
  const [selected, select] = useState(asset ?? project.id)
  const [timing, setTiming] = useState(project.plan && !asset ? "Schedule" : "Now")
  const [time, setTime] = useState(
    project.plan && !asset
      ? project.plan.date + "T" + project.plan.time
      : localTime(Date.now() + 3600000),
  )
  const [renderPct, setRenderPct] = useState<number | null>(null)
  const [renderError, setRenderError] = useState("")
  const source = data.assets.find((a) => a.id === selected)
  const video = projects.find((p) => p.id === selected)
  const [v, set] = useState<Post>({
    title: source?.name.slice(0, 100) ?? project.title,
    caption: source ? "" : (project.plan?.caption ?? ""),
    at: 0,
    live: false,
    accounts: {},
    audience: "unset",
    review: false,
    sound: "Silent",
    channels: channels.filter((c) =>
      source?.type === "photo"
        ? c !== "YouTube"
        : source || !project.plan || project.plan.channels.includes(c),
    ),
  })
  function change(patch: Partial<Post>) {
    set((prev) => ({ ...prev, ...patch }))
  }
  async function send() {
    setRenderError("")
    const at = timing === "Now" ? Date.now() : timeValue(time)
    if (timing === "Schedule" && !(at > Date.now())) {
      alert("Choose a future time.")
      return
    }
    if (
      v.live &&
      !confirm(
        "Publish “" +
          v.title +
          "” publicly to " +
          names(data, v) +
          (timing === "Now" ? " now?" : " on " + when(at) + " IST?"),
      )
    )
      return
    const next = await run({
      action: "submit",
      post: {
        ...v,
        at,
        accounts: accountIds(data),
        asset: source?.id,
        video: video && { scenes: video.scenes, ratio: video.ratio },
      },
    })
    if (!next) return
    if (!data.setup.cloudRender && video && canRenderInBrowser()) {
      const created = next.jobs.find((j) => j.state === "Preparing" && !j.ready && j.video)
      if (created?.video) {
        try {
          setRenderPct(0)
          if (isBrowserDeskMode()) {
            const blob = await renderProjectToMp4(created.video, created.sound, (pct) =>
              setRenderPct(pct),
            )
            await saveBrowserRenderedJob(created.id, blob)
          } else {
            await renderAndUploadJob(created.id, created.video, created.sound, (pct) =>
              setRenderPct(pct),
            )
          }
          await refresh()
        } catch (e) {
          setRenderError(
            e instanceof Error ? e.message : "Could not render in browser. Retry from Post queue.",
          )
        } finally {
          setRenderPct(null)
        }
      }
    }
    go("Post queue")
  }
  return (
    <form
      className="social-form"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <section className="panel block stack">
        <h2>Post content</h2>
        <label>
          Video or photo
          <select
            value={selected}
            onChange={(e) => {
              const id = e.target.value
              select(id)
              const p = projects.find((p) => p.id === id),
                a = data.assets.find((a) => a.id === id)
              change({
                title: p?.title ?? a!.name.slice(0, 100),
                caption: p?.plan?.caption ?? "",
                overrides: {},
                channels: channels.filter((c) => !(a?.type === "photo" && c === "YouTube")),
                live: false,
              })
            }}
          >
            <optgroup label="Studio projects">
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </optgroup>
            <optgroup label="Media library">
              {data.assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {video ? (
          <>
            <div className="mini-story">
              {video.scenes.map((s) => (
                <Picture key={s.id} scene={s} />
              ))}
            </div>
            <SoundPicker value={v.sound} change={(sound) => change({ sound })} />
          </>
        ) : source ? (
          <MediaPreview id={selected} photo={source.type === "photo"} alt={source.name} />
        ) : null}
        <label>
          Post title
          <input
            value={v.title}
            required
            maxLength={100}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <label>
          Caption
          <textarea
            maxLength={2000}
            value={v.caption}
            onChange={(e) => change({ caption: e.target.value })}
            placeholder="Write a caption and hashtags…"
          />
        </label>
        <details>
          <summary>Customize by platform</summary>
          {v.channels.map((c) => (
            <label key={c}>
              {c} {c === "YouTube" ? "description" : "caption"}
              <textarea
                placeholder="Use shared caption"
                maxLength={2000}
                value={v.overrides?.[c] ?? ""}
                onChange={(e) => change({ overrides: { ...v.overrides, [c]: e.target.value } })}
              />
            </label>
          ))}
        </details>
      </section>
      <section className="panel block stack">
        <h2>Delivery settings</h2>
        <Targets data={data} value={v} change={change} go={go} photo={source?.type === "photo"} />
        <label>
          When
          <select value={timing} onChange={(e) => setTiming(e.target.value)}>
            <option>Now</option>
            <option>Schedule</option>
          </select>
        </label>
        {timing === "Schedule" && (
          <label>
            Date and time (IST)
            <input
              required
              type="datetime-local"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        )}
        <p>
          Posts use a snapshot of these settings.{" "}
          {isBrowserDeskMode()
            ? "In browser mode, rehearsals and media stay in this browser."
            : data.setup.cloudRender
              ? "The server must be running at the scheduled time."
              : "Scheduled posts run automatically once media is uploaded."}
        </p>
        {renderError && <p role="alert">{renderError}</p>}
        <button
          className="btn primary"
          disabled={busy || renderPct !== null || !v.channels.length || (!source && !video)}
        >
          <Send size={16} />
          {renderPct !== null
            ? `Rendering video… ${renderPct}%`
            : v.live
              ? timing === "Now"
                ? "Publish now"
                : "Schedule post"
              : timing === "Now"
                ? "Run rehearsal"
                : "Schedule rehearsal"}
        </button>
      </section>
    </form>
  )
}

export function Details({
  j,
  cloudRender,
  rendering,
  renderJob,
  run,
  go,
  busy,
  copy,
}: {
  j: Job
  cloudRender: boolean
  rendering: boolean
  renderJob: (j: Job) => Promise<void>
  run: Run
  go: Go
  busy: boolean
  copy: () => void
}) {
  const [time, setTime] = useState(localTime(j.at))
  const downloadHref = useMediaUrl(j.ready ? j.id : undefined)
  const href = isBrowserDeskMode() ? downloadHref : "/api/media?id=" + j.id + "&download"
  return (
    <main className="flow">
      <button className="text-action" onClick={() => go("Post queue")}>
        ← Back to queue
      </button>
      <div className="social-form">
        <section className="panel block stack">
          <h2>{j.title}</h2>
          <p>{j.caption}</p>
          {j.ready ? (
            <MediaPreview id={j.id} photo={j.photo} alt={j.title} playsInline />
          ) : (
            <>
              <p>
                {j.state === "Preparing"
                  ? j.ai && !j.video
                    ? "Generating AI script…"
                    : rendering
                      ? "Rendering video in browser…"
                      : cloudRender
                        ? "Preparing media…"
                        : "Waiting for browser render…"
                  : "Media unavailable"}
              </p>
              {j.state === "Preparing" && j.video && !cloudRender && (
                <button
                  className="btn"
                  disabled={rendering}
                  onClick={() => void renderJob(j)}
                >
                  {rendering ? "Rendering…" : "Render video in browser"}
                </button>
              )}
            </>
          )}
          {j.ready && href && (
            <a
              className="btn"
              download={"dayframe-" + j.id.slice(0, 8) + (j.photo ? ".jpg" : ".mp4")}
              href={href}
            >
              <Download size={15} />
              Download {j.photo ? "JPEG" : "MP4"}
            </a>
          )}
          {j.video && (
            <button className="btn" onClick={copy}>
              Edit a copy in Studio
            </button>
          )}
        </section>
        <section className="panel block stack">
          <div className="row">
            <h2>{j.live ? "Public post" : "Rehearsal"}</h2>
            <span className={"tag " + j.state}>{j.state}</span>
          </div>
          <p>
            {when(j.at)} IST · {j.daily ? "Daily automation" : "One-time post"}
          </p>
          {j.error && <p role="alert">{j.error}</p>}
          {j.channels.map((c) => {
            const r = j.results[c]!
            return (
              <div key={c} className="stack split">
                <div className="row">
                  <strong>
                    <Brand c={c} /> {c}
                  </strong>
                  {r.status}
                </div>
                {j.live && <p>Account ID · {j.accounts[c]}</p>}
                {j.overrides?.[c] && <p>{j.overrides[c]}</p>}
                {r.message && <p>{r.message}</p>}
                {r.link && (
                  <a className="text-action" href={r.link} target="_blank" rel="noreferrer">
                    Open post <ExternalLink size={14} />
                  </a>
                )}
                {r.likes !== undefined && (
                  <p>
                    {r.likes} likes {r.views !== undefined ? "· " + r.views + " views" : ""}
                  </p>
                )}
                {j.state === "Attention" && r.status === "Failed" && (
                  <button
                    className="btn"
                    onClick={() => {
                      if (confirm("Retry publishing only to " + c + " now?"))
                        void run({ action: "retry", id: j.id, channel: c })
                    }}
                  >
                    Retry {c}
                  </button>
                )}
              </div>
            )
          })}
          {j.state === "Attention" && !j.ready && !j.asset && j.error !== "Render removed" && (
            <button className="btn" onClick={() => run({ action: "retry", id: j.id })}>
              Prepare again for review
            </button>
          )}
          {["Review", "Scheduled"].includes(j.state) && (
            <>
              <label>
                Change time (IST)
                <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
              <button
                className="btn"
                disabled={busy || timeValue(time) <= Date.now()}
                onClick={() => run({ action: "move", id: j.id, at: timeValue(time) })}
              >
                Reschedule
              </button>
            </>
          )}
          {j.state === "Review" && (
            <button
              disabled={busy}
              className="btn primary"
              onClick={() => {
                if (
                  !j.live ||
                  confirm(
                    "Approve public posting on " +
                      j.channels.join(", ") +
                      " " +
                      (j.at <= Date.now() ? "now" : when(j.at) + " IST") +
                      "?",
                  )
                )
                  void run({ action: "approve", id: j.id })
              }}
            >
              Approve {j.live ? "public post" : "rehearsal"}
            </button>
          )}
          {["Review", "Scheduled", "Preparing"].includes(j.state) && (
            <button
              disabled={busy}
              className="btn danger"
              onClick={() => run({ action: "cancel", id: j.id })}
            >
              Cancel post
            </button>
          )}
          {!pending(j) && j.live && j.state !== "Cancelled" && (
            <button className="btn" onClick={() => run({ action: "metrics", id: j.id })}>
              Refresh metrics
            </button>
          )}
          {!pending(j) && j.ready && !j.asset && (
            <button
              className="btn danger"
              onClick={() => {
                if (confirm("Delete this rendered file and keep its history?"))
                  void run({ action: "discard", id: j.id })
              }}
            >
              Delete render
            </button>
          )}
        </section>
      </div>
    </main>
  )
}

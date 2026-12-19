import { useEffect, useRef, useState } from "react"
import { FolderOpen, FolderSync, ArrowRight, Pause, Play, Upload } from "lucide-react"
import { type Workspace, type Job } from "../lib/workflow"
import {
  accountSnapshot,
  destinations,
  directoryPicker,
  filesIn,
  FolderScan,
  queueGemini,
  type Folder,
  type InboxSettings,
} from "../lib/gemini-inbox"
import { Brand, JobRow, type Go, type Run } from "./social"
import "./gemini.css"

type Watch = {
  folder: Folder
  scan: FolderScan
  accounts: Record<string, string>
  settings: InboxSettings
  controller: AbortController
}
type Props = { data: Workspace; go: Go; run: Run; visible: boolean; show: (job: Job) => void }
const defaults: InboxSettings = {
  delivery: "test",
  channels: [...destinations],
  time: "",
  audience: "unset",
  synthetic: true,
  caption: "{title}",
}

export function GeminiInbox({ data, go, run, visible, show }: Props) {
  const [supported, setSupported] = useState(false)
  const [folder, setFolder] = useState<Folder>()
  const [watch, setWatch] = useState<Watch>()
  const [working, setWorking] = useState(false)
  const [settings, set] = useState<InboxSettings>(defaults)
  const [status, report] = useState("")
  const [error, warn] = useState("")
  const current = useRef({ data, run })
  const input = useRef<HTMLInputElement>(null)
  const [events, setEvents] = useState<string[]>([])
  const live = settings.delivery !== "test"
  const youtube = settings.channels.includes("YouTube")
  const imports = data.jobs.filter((j) => j.geminiHash)
  const change = (patch: Partial<InboxSettings>) => set({ ...settings, ...patch })
  useEffect(() => {
    current.current = { data, run }
  }, [data, run])
  useEffect(() => {
    setSupported(!!directoryPicker())
  }, [])
  function log(message: string) {
    setEvents((previous) => [message, ...previous].slice(0, 5))
  }
  function failure(e: unknown) {
    warn(e instanceof Error ? e.message : "Unable to import video.")
  }
  async function choose() {
    const pick = directoryPicker()
    if (!pick) return
    try {
      const next = await pick({ mode: "read", id: "dayframe-gemini" })
      setFolder(next)
      warn("")
      report("Ready. Start watching before saving your next MP4.")
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) failure(e)
    }
  }
  function confirmDelivery(source: string) {
    const accounts = accountSnapshot(data, settings)
    if (!live) return accounts
    const target = settings.channels.map((c) => c + " (" + data.accounts[c]?.name + ")").join(" and ")
    const when = settings.time ? "at the next " + settings.time + " IST" : "as soon as imported"
    const action =
      settings.delivery === "auto"
        ? "Publish " + source + " publicly on " + target + " " + when + " without further approval?"
        : "Queue " + source + " for your approval before public posting on " + target + "?"
    if (confirm(action)) return accounts
  }
  async function start() {
    if (!folder) return
    setWorking(true)
    warn("")
    try {
      const accounts = confirmDelivery("every new MP4 in “" + folder.name + "”")
      if (!accounts) return
      const existing = await filesIn(folder)
      setWatch({
        folder,
        settings,
        accounts,
        controller: new AbortController(),
        scan: new FolderScan(existing),
      })
      report("Watching for new MP4 files. Skipped " + existing.length + " existing.")
    } catch (e) {
      failure(e)
    } finally {
      setWorking(false)
    }
  }
  function stop() {
    watch?.controller.abort()
    setWatch(undefined)
    report("Stopped. Existing posts remain in the queue.")
  }
  useEffect(() => {
    if (!watch) return
    const signal = watch.controller.signal
    let timer: number
    async function poll(w: Watch) {
      try {
        const files = await filesIn(w.folder)
        for (const f of w.scan.ready(files)) {
          if (signal.aborted) return
          report("Checking " + f.name + "…")
          try {
            const result = await queueGemini(
              f,
              w.settings,
              w.accounts,
              signal,
              () => current.current.data,
              current.current.run,
            )
            log(result + " · " + f.name)
          } catch (e) {
            if (signal.aborted) return
            log(f.name + " · " + (e instanceof Error ? e.message : "Check the file and retry."))
          }
          w.scan.handled(f)
        }
        if (!signal.aborted) {
          report("Last checked at " + new Date().toLocaleTimeString())
          timer = window.setTimeout(() => void poll(w), 5000)
        }
      } catch {
        if (!signal.aborted) {
          warn("Folder access lost. Choose the folder again to resume.")
          report("")
          setWatch(undefined)
          setFolder(undefined)
        }
      }
    }
    void poll(watch)
    return () => {
      window.clearTimeout(timer)
      watch.controller.abort()
    }
  }, [watch])
  async function single(f: File) {
    setWorking(true)
    warn("")
    try {
      const accounts = confirmDelivery("“" + f.name + "”")
      if (!accounts) return
      report("Importing " + f.name)
      const result = await queueGemini(
        f,
        settings,
        accounts,
        new AbortController().signal,
        () => current.current.data,
        current.current.run,
      )
      log(result + " · " + f.name)
    } catch (e) {
      failure(e)
    } finally {
      setWorking(false)
      report("")
    }
  }

  if (!visible) return null
  return (
    <main className="flow inbox">
      <section className="panel block intro-inbox">
        <span>
          <FolderSync size={26} />
        </span>
        <div>
          <h2>From Gemini to your post queue</h2>
          <p>
            Save videos from Gemini chat to one dedicated folder. Keep SocialFlow open to pick up new files
            automatically. No access to your Gemini chats is needed.
          </p>
        </div>
      </section>
      <div className="social-form">
        <section className="panel block stack">
          <div className="row">
            <h2>Video folder</h2>
            <span className={"tag" + (watch ? " Scheduled" : "")}>{watch ? "Watching" : "Off"}</span>
          </div>
          {supported ? (
            <button className="pick-folder" onClick={choose} disabled={!!watch || working}>
              <FolderOpen size={28} />
              <strong>{folder?.name || "Choose folder"}</strong>
              <small>
                {folder
                  ? "Read only · Click to change"
                  : "Use a separate folder just for Gemini videos."}
              </small>
            </button>
          ) : (
            <p className="hint">
              For folder access, open SocialFlow in desktop Chrome or Edge. You can still import individual
              videos below.
            </p>
          )}
          <p>
            Only new MP4s saved after watching starts are picked up. Files in subfolders are ignored.
            After a refresh, choose the folder and start watching again.
          </p>
          <div className="hint">
            H.264 MP4 · up to 90 MB. For Facebook Reels, use a vertical 9:16 video lasting 3–60 seconds.
          </div>
          {watch ? (
            <button className="btn danger" onClick={stop}>
              <Pause size={16} />
              Stop watching
            </button>
          ) : (
            <>
              {supported && (
                <button
                  className="btn primary"
                  disabled={working || !folder || !settings.channels.length}
                  onClick={start}
                >
                  <Play size={16} />
                  Start watching
                </button>
              )}
              <input
                ref={input}
                hidden
                type="file"
                accept="video/mp4,.mp4"
                aria-label="Gemini video file"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ""
                  if (f) void single(f)
                }}
              />
              <button
                className="btn"
                disabled={working || !settings.channels.length}
                onClick={() => input.current?.click()}
              >
                <Upload size={16} />
                Import existing MP4
              </button>
            </>
          )}
          {status && <p role="status">{status}</p>}
          {error && <p role="alert">{error}</p>}
          {events.map((message, i) => (
            <p key={i} className="inbox-log">
              {message}
            </p>
          ))}
        </section>
        <section className="panel block stack">
          <div className="row">
            <h2>Posting settings</h2>
            <button className="text-action" onClick={() => go("Accounts")}>
              Accounts <ArrowRight size={14} />
            </button>
          </div>
          <fieldset className="stack" disabled={working || !!watch}>
            {destinations.map((c) => {
              const on = settings.channels.includes(c)
              return (
                <label key={c} className={"destination" + (on ? " chosen" : "")}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      change({
                        channels: on
                          ? settings.channels.filter((x) => x !== c)
                          : [...settings.channels, c],
                      })
                    }
                  />
                  <Brand c={c} />
                  {c === "Facebook" ? "Facebook Page" : c}
                  <small>{data.accounts[c]?.name ?? "Not connected"}</small>
                </label>
              )
            })}
            <label>
              Delivery
              <select
                value={settings.delivery}
                onChange={(e) => change({ delivery: e.target.value as InboxSettings["delivery"] })}
              >
                <option value="test">Rehearsal · no public posts</option>
                <option value="review">Live · approve each video first</option>
                <option value="auto">Live · publish automatically</option>
              </select>
            </label>
            {live && youtube && (
              <>
                <label>
                  YouTube audience
                  <select
                    value={settings.audience}
                    onChange={(e) => change({ audience: e.target.value as InboxSettings["audience"] })}
                  >
                    <option value="unset">Choose an audience</option>
                    <option value="general">Not made for kids</option>
                    <option value="kids">Made for kids</option>
                  </select>
                </label>
                <label className="destination">
                  <input
                    type="checkbox"
                    checked={settings.synthetic}
                    onChange={(e) => change({ synthetic: e.target.checked })}
                  />
                  Contains realistic altered or synthetic media
                </label>
              </>
            )}
            <label>
              Post time (IST)
              <select
                value={settings.time ? "schedule" : "now"}
                onChange={(e) => change({ time: e.target.value === "schedule" ? "09:00" : "" })}
              >
                <option value="now">On arrival</option>
                <option value="schedule">Next chosen time</option>
              </select>
            </label>
            {settings.time && (
              <label>
                Time
                <input
                  type="time"
                  value={settings.time}
                  onChange={(e) => change({ time: e.target.value || settings.time })}
                />
              </label>
            )}
            <label>
              Caption template
              <textarea
                maxLength={1700}
                value={settings.caption}
                onChange={(e) => change({ caption: e.target.value })}
              />
            </label>
            <p>
              The filename becomes the post title. Use <code>{"{title}"}</code> in the caption and add
              your usual hashtags.
            </p>
          </fieldset>
        </section>
      </div>
      <section className="panel block">
        <div className="row">
          <h2>Recent imports</h2>
          <button className="text-action" onClick={() => go("Post queue")}>
            Post queue <ArrowRight size={14} />
          </button>
        </div>
        {imports.length ? (
          imports.slice(0, 5).map((j) => <JobRow key={j.id} j={j} show={show} />)
        ) : (
          <p className="inbox-log">Your first imported video will appear here.</p>
        )}
      </section>
    </main>
  )
}

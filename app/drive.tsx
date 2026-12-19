import { useState, useEffect } from "react"
import { Clock3, Cloud, FolderOpen, PlayCircle, RefreshCw } from "lucide-react"
import type { DriveStatus } from "../lib/drive-types"
import { isBrowserDeskMode } from "../lib/browser-desk"
import type { Workspace } from "../lib/workflow"
import { Brand, type Go } from "./social"
import "./drive.css"

export function DriveInbox({
  data,
  go,
  embedded = false,
}: {
  data: Workspace
  go: Go
  embedded?: boolean
}) {
  const [state, setState] = useState<DriveStatus>()
  const [link, setLink] = useState("")
  const [preview, show] = useState("")
  const [error, warn] = useState("")
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useState("09:00")
  const [quantity, setQuantity] = useState(1)
  const [audience, select] = useState("")
  const [synthetic, disclose] = useState(true)
  const [caption, write] = useState("{title}")
  const active = state?.active
  const availableCount = state ? state.videos.filter((v) => !v.reason).length : 0
  const usedCount = state ? state.videos.filter((v) => v.reason === "Already selected").length : 0
  const duplicateCount = state ? state.videos.filter((v) => v.reason === "Duplicate").length : 0
  const skippedCount = state ? state.videos.length - availableCount - usedCount - duplicateCount : 0
  const validQuantity = Number.isInteger(quantity) && quantity >= 1 && quantity <= 25
  const next = state?.videos.find((v) => !v.reason)
  const { YouTube: yt, Facebook: fb } = data.accounts
  async function load(action?: string, settings = {}) {
    setBusy(true)
    warn("")
    try {
      const res = await fetch(
        "/api/drive",
        action
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action, ...settings }),
            }
          : { cache: "no-store" },
      )
      const result = (await res.json()) as DriveStatus
      if (!res.ok) throw new Error(result.error || "Refresh to check the schedule.")
      setState(result)
      if (action === "folder") setLink("")
      if (action) show("")
      if (result.active) {
        setTime(result.active.time)
        setQuantity(result.active.quantity ?? 1)
        select(result.active.audience)
        disclose(result.active.synthetic)
        write(result.active.caption)
      }
    } catch (e) {
      warn(e instanceof Error ? e.message : "Unable to reach SocialFlow.")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (isBrowserDeskMode()) void load()
  }, [])
  if (!isBrowserDeskMode()) {
    const notice = (
      <div className="panel block stack">
        <div>
          <span className="section-kicker">Google Drive Automation</span>
          <h2>Cloudflare Pages required for Drive scheduling</h2>
        </div>
        <p>
          Open the Cloudflare Pages deployment to connect Google Drive, pick a folder, and schedule automatic daily uploads to YouTube and Facebook.
        </p>
        <div className="folder-tree" aria-label="Recommended Google Drive folder structure">
          {`Google Drive/\n└── SocialFlow/\n    └── Videos/\n        ├── video-01.mp4\n        ├── video-02.mp4\n        └── video-05.mp4`}
        </div>
      </div>
    )
    return embedded ? notice : <main className="flow drive inbox">{notice}</main>
  }
  function enable() {
    if (!state?.folder || !yt || !fb || !audience || !time || !validQuantity) return
    const qtyLabel = quantity === 1 ? "1 unique eligible video" : "up to " + quantity + " unique eligible videos"
    if (
      !confirm(
        "Publish " +
          qtyLabel +
          " from “" +
          state.folder.name +
          "” publicly every day at " +
          time +
          " IST to YouTube (" +
          yt.name +
          ") and Facebook (" +
          fb.name +
          ")? Duplicate file IDs and matching video content are permanently blocked. Existing and future MP4s are included. SocialFlow will store encrypted connections and run even when this tab is closed.",
      )
    )
      return
    void load("enable", {
      time,
      quantity,
      audience,
      synthetic,
      caption,
      folder: state.folder.id,
      youtube: yt.id,
      facebook: fb.id,
      confirm: true,
    })
  }
  const Root = embedded ? "div" : "main"
  return (
    <Root className="flow drive inbox">
      <section className="panel block intro-inbox">
        <span>
          <Cloud size={26} />
        </span>
        <div>
          <h2>Automated video uploads, straight from Drive</h2>
          <p>
            Choose how many unique MP4s to upload per day. SocialFlow picks the oldest eligible files and permanently locks every Drive file ID and content fingerprint (MD5) so no video is ever uploaded twice.
          </p>
        </div>
      </section>
      {(error || state?.error) && (
        <div className="panel block row">
          <p role="alert">{error || state?.error}</p>
          {error.includes("Cannot read schedule") && (
            <button className="btn" disabled={busy} onClick={() => void load("pause")}>
              Pause daily posting
            </button>
          )}
          <button className="btn" disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
        </div>
      )}
      <div className="social-form">
        <section className="panel block stack">
          <div className="row">
            <h2>{state?.folder?.name || "Video folder"}</h2>
            <button disabled={busy} className="text-action" onClick={() => void load()}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
          {!state && !error && <p>Checking your connection…</p>}
          {state && !state.connected && !active && (
            <>
              <p>
                Sign in with the Google account that can read your video folder. Google grants read-only
                access to all Drive files. SocialFlow uses the folder you choose.
              </p>
              <a className="btn primary" href="/api/connect/google?drive=1">
                <FolderOpen size={16} /> Connect Google Drive
              </a>
            </>
          )}
          {state?.connected && !active && (
            <>
              <label>
                Google Drive folder link
                <input
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/…"
                />
              </label>
              <button
                className="btn"
                disabled={busy || !link.trim()}
                onClick={() => void load("folder", { link })}
              >
                <FolderOpen size={16} />
                {state.folder ? "Change folder" : "Load folder"}
              </button>
            </>
          )}
          <div className="hint">
            Upload H.264 MP4s (up to 90 MB, vertical 9:16, 3–60 seconds) into this Google Drive folder and click Refresh. SocialFlow uses read-only Drive access to upload them automatically to YouTube and Facebook. Subfolders are skipped.
          </div>
          {!state?.folder && (
            <div className="folder-tree" aria-label="Recommended Google Drive folder structure">
              {`Google Drive/\n└── SocialFlow/\n    └── Videos/\n        ├── video-01.mp4\n        ├── video-02.mp4\n        └── video-05.mp4`}
            </div>
          )}
          {state?.folder && (
            <>
              <h3>
                {state.videos.length} MP4s · {availableCount} available
              </h3>
              <div className="drive-counts" aria-label="Folder video counts">
                <span className="count-chip ready">{availableCount} ready</span>
                <span className="count-chip used">{usedCount} uploaded</span>
                <span className="count-chip dup">
                  {duplicateCount} {duplicateCount === 1 ? "duplicate" : "duplicates"} blocked
                </span>
                {skippedCount > 0 && <span className="count-chip skip">{skippedCount} skipped</span>}
              </div>
              {!next && (
                <p>
                  No eligible videos yet. Save a new video to this folder and refresh. Empty days are
                  skipped.
                </p>
              )}
              {preview && (
                <video
                  key={preview}
                  controls
                  playsInline
                  src={"/api/drive?preview=" + encodeURIComponent(preview)}
                  onError={() =>
                    warn("Could not preview the video. Check Drive permissions and the video format.")
                  }
                />
              )}
              <div className="drive-files">
                <div className="drive-table-head">
                  <span />
                  <span>Video & Details</span>
                  <span>Status</span>
                </div>
                {state.videos.map((v) => (
                  <button
                    key={v.id}
                    className="drive-file"
                    aria-pressed={preview === v.id}
                    onClick={() => show(preview === v.id ? "" : v.id)}
                  >
                    <PlayCircle size={20} />
                    <span>
                      <strong>{v.name}</strong>
                      <small>
                        {new Date(v.createdTime).toLocaleDateString("en-IN")} · {Math.round(v.duration)}s
                        · {(v.size / 1048576).toFixed(1)} MB
                      </small>
                    </span>
                    <small
                      className={
                        v.reason ? "status-warn" : v === next ? "status-next" : "status-ready"
                      }
                    >
                      {v.reason || (v === next ? "Next up" : "Ready")}
                    </small>
                  </button>
                ))}
              </div>
            </>
          )}
          {state?.connected && !active && (
            <button className="text-action" disabled={busy} onClick={() => void load("disconnect")}>
              Disconnect Drive
            </button>
          )}
        </section>
        <section className="panel block stack">
          <div className="row">
            <h2>Daily publishing</h2>
            <span className={"tag" + (active ? " Scheduled" : "")}>
              {active ? "Live" : state ? "Off" : "Checking"}
            </span>
          </div>
          <div className="destination">
            <Brand c="YouTube" /> YouTube <small>{active?.youtube || yt?.name || "Not connected"}</small>
          </div>
          <div className="destination">
            <Brand c="Facebook" /> Facebook Page{" "}
            <small>{active?.facebook || fb?.name || "Not connected"}</small>
          </div>
          {!active && (
            <button className="text-action" onClick={() => go("Accounts")}>
              Manage accounts
            </button>
          )}
          <fieldset className="stack" disabled={!!active || busy}>
            <div className="row dates">
              <label>
                Every day (IST)
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
              <label>
                Videos per day
                <input
                  type="number"
                  min={1}
                  max={25}
                  step={1}
                  required
                  value={Number.isNaN(quantity) ? "" : quantity}
                  onChange={(e) => {
                    const n = e.target.value === "" ? NaN : Number(e.target.value)
                    setQuantity(n)
                  }}
                />
              </label>
            </div>
            <p className="hint">
              {validQuantity
                ? `Uploads up to ${quantity} unique eligible ${quantity === 1 ? "video" : "videos"} per daily run (1–25). Every uploaded file ID and MD5 fingerprint is permanently locked so duplicates can never be re-uploaded.`
                : "Enter a whole number from 1 to 25 videos per day."}
            </p>
            <label>
              YouTube audience
              <select value={audience} onChange={(e) => select(e.target.value)}>
                <option value="">Select audience</option>
                <option value="general">Not made for kids</option>
                <option value="kids">Made for kids</option>
              </select>
            </label>
            <label className="destination">
              <input type="checkbox" checked={synthetic} onChange={(e) => disclose(e.target.checked)} />{" "}
              Contains realistic altered or synthetic media
            </label>
            <label>
              Caption template
              <textarea maxLength={1500} value={caption} onChange={(e) => write(e.target.value)} />
            </label>
            <p>
              Use <code>{"{title}"}</code> for the filename without its extension. Both destinations use
              this caption.
            </p>
          </fieldset>
          {active ? (
            <>
              <p>
                Daily quantity · <strong>{active.quantity ?? 1}</strong>{" "}
                {(active.quantity ?? 1) === 1 ? "video" : "videos"} per day
              </p>
              <p>
                Next check · {new Date(active.due).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{" "}
                IST
              </p>
              <p>
                Pausing stops future runs but keeps all uploaded file IDs and fingerprints in history so duplicates stay blocked. An upload already in progress may finish.
              </p>
              <button className="btn danger" disabled={busy} onClick={() => void load("pause")}>
                Pause daily posting
              </button>
            </>
          ) : (
            <>
              <p>
                Connect both accounts, load the folder, set the daily video quantity and choose an audience. Enabling the schedule makes posts public without further approval.
              </p>
              <button
                className="btn primary"
                disabled={
                  busy || !yt || !fb || !state?.folder || !audience || !time || !validQuantity || !!state.error || !!error
                }
                onClick={enable}
              >
                <Clock3 size={16} />
                Enable daily posting
              </button>
            </>
          )}
        </section>
      </div>
      <section className="panel block stack">
        <div className="row">
          <div>
            <span className="section-kicker">Results & History</span>
            <h2>Drive posting history</h2>
          </div>
          {!!state?.history.length && (
            <span className="tag Finished">
              {state.history.length} recorded · duplicates locked
            </span>
          )}
        </div>
        {!state?.history.length ? (
          <p>
            Daily results will appear here. Submitted videos may still be processing on the platform.
          </p>
        ) : (
          <div className="drive-files">
            <div className="drive-table-head history-head">
              <span>Date · Video</span>
              <span>YouTube</span>
              <span>Facebook</span>
            </div>
            {state.history.map((item) => (
              <div className="drive-result" key={item.day}>
                <strong>
                  {item.day} · {item.title}
                </strong>
                <p>{item.youtube ? "YouTube · " + item.youtube : "—"}</p>
                <p>{item.facebook ? "Facebook · " + item.facebook : "—"}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </Root>
  )
}

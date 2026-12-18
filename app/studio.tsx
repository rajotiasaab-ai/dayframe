import { useEffect, useRef, useState } from "react"
import {
  Plus,
  Minus,
  Clock3,
  ChevronDown,
  Expand,
  Shrink,
  Repeat,
  Play,
  Pause,
  GripVertical,
  Ellipsis,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Check,
  WandSparkles,
  Settings2,
  Ratio as RatioIcon,
} from "lucide-react"
import {
  Project,
  Scene,
  Ratio,
  artNames,
  formats,
  locate,
  maxScenes,
  maxText,
  motions,
  total,
} from "../lib/project"
import { draw } from "../lib/render"

export const timestamp = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(Math.floor(n % 60)).padStart(2, "0")

export function Picture({
  scene,
  time = 0,
  still = true,
  ratio = "9:16",
  artOnly = false,
  scale = 0.25,
}: {
  scene: Scene
  time?: number
  still?: boolean
  ratio?: Ratio
  artOnly?: boolean
  scale?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [w, h] = formats[ratio]
  useEffect(() => {
    const canvas = ref.current!
    const context = canvas.getContext("2d")!
    context.setTransform(scale, 0, 0, scale, 0, 0)
    const paint = () => draw(context, w, h, scene, time, still, artOnly)
    paint()
    let current = true
    if (!document.fonts.check("600 60px Fredoka"))
      document.fonts.load("600 60px Fredoka").then(() => {
        if (current) paint()
      })
    return () => {
      current = false
    }
  }, [w, h, scale, scene.art, scene.text, scene.duration, scene.motion, time, still, artOnly])
  return (
    <canvas
      aria-label={scene.art + " " + (artOnly ? "" : scene.text)}
      width={w * scale}
      height={h * scale}
      ref={ref}
    />
  )
}

function SceneList({
  scenes,
  active,
  select,
  replace,
}: {
  scenes: Scene[]
  active: number
  select: (index: number) => void
  replace: (next: Scene[], index: number) => void
}) {
  const [menu, setMenu] = useState<number>()
  const [above, setAbove] = useState(false)
  const drag = useRef<number | null>(null)
  const full = scenes.length >= maxScenes
  function move(from: number, to: number) {
    const items = [...scenes]
    items.splice(to, 0, ...items.splice(from, 1))
    replace(items, to)
  }
  function insert(i: number, duplicate: boolean) {
    const items = [...scenes]
    const scene = duplicate
      ? scenes[i]
      : { ...scenes[active], text: "", art: artNames[items.length % 3] }
    items.splice(i + 1, 0, { ...scene, id: crypto.randomUUID() })
    replace(items, i + 1)
  }
  useEffect(() => {
    if (menu === undefined) return
    const close = () => setMenu(undefined)
    window.addEventListener("click", close)
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    window.addEventListener("keydown", escape)
    return () => {
      window.removeEventListener("click", close)
      window.removeEventListener("keydown", escape)
    }
  }, [menu])
  useEffect(() => {
    const list = document.querySelector(".scene-list")!
    const item = list.children[active] as HTMLElement
    if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight + 6
    else if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
    if (item.offsetLeft + item.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = item.offsetLeft + item.offsetWidth - list.clientWidth + 8
    else if (item.offsetLeft < list.scrollLeft) list.scrollLeft = item.offsetLeft - 8
  }, [active, scenes.length])
  return (
    <section className="panel scenes">
      <h2>
        Scenes <span className="badge">{scenes.length}</span>
      </h2>
      <div className="scene-list">
        {scenes.map((s, i) => (
          <div
            key={s.id}
            className={"scene" + (i === active ? " selected" : "")}
            draggable
            onDragStart={() => {
              drag.current = i
            }}
            onDragEnd={() => {
              drag.current = null
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (drag.current !== null) move(drag.current, i)
            }}
          >
            <button className="scene-body" onClick={() => select(i)} aria-pressed={i === active}>
              <GripVertical className="drag" size={17} />
              <span className="thumbnail">
                <Picture scene={s} />
              </span>
              <span className="summary">
                <strong>Scene {i + 1}</strong>
                <span>{s.text || "No text"}</span>
                <small>
                  <Clock3 size={13} />
                  {s.duration}s
                </small>
              </span>
            </button>
            <button
              aria-label={"Options for scene " + (i + 1)}
              className="icon more"
              onClick={(e) => {
                e.stopPropagation()
                setMenu(menu === i ? undefined : i)
                const row = e.currentTarget.parentElement!
                const list = row.parentElement!
                setAbove(row.offsetTop + 200 > list.scrollTop + list.clientHeight)
              }}
            >
              <Ellipsis size={19} />
            </button>
            {menu === i && (
              <div className={"menu " + (above ? "above" : "")}>
                <button disabled={full} onClick={() => insert(i, true)}>
                  <Copy /> Duplicate
                </button>
                <button disabled={!i} onClick={() => move(i, i - 1)}>
                  <ArrowUp /> Move up
                </button>
                <button disabled={i === scenes.length - 1} onClick={() => move(i, i + 1)}>
                  <ArrowDown /> Move down
                </button>
                <button
                  className="danger"
                  disabled={scenes.length === 1}
                  onClick={() =>
                    replace(
                      scenes.filter((_, j) => j !== i),
                      Math.min(i, scenes.length - 2),
                    )
                  }
                >
                  <Trash2 /> Delete
                </button>
              </div>
            )}
          </div>
        ))}
        <button className="btn add" disabled={full} onClick={() => insert(scenes.length - 1, false)}>
          <Plus size={17} />
          {full ? "Scene limit reached" : "Add scene"}
        </button>
      </div>
      <div className="runtime">
        <Clock3 size={16} />
        Total duration<strong>{timestamp(total(scenes))}</strong>
      </div>
    </section>
  )
}

function Settings({ scene, change }: { scene: Scene; change: (patch: Partial<Scene>) => void }) {
  return (
    <section className="panel settings">
      <h2>
        <Settings2 size={20} />
        Scene settings
      </h2>
      <div className="fields">
        <label>
          Scene text
          <span className="text-field">
            <textarea
              maxLength={maxText}
              placeholder="Write your scene text…"
              value={scene.text}
              onChange={(e) => change({ text: e.target.value })}
            />
            <small>
              {scene.text.length}/{maxText}
            </small>
          </span>
        </label>
        <div>
          Illustration
          <div className="art-options">
            {artNames.map((art) => (
              <button
                key={art}
                aria-label={art}
                title={art}
                aria-pressed={art === scene.art}
                onClick={() => change({ art })}
              >
                <Picture artOnly ratio="1:1" scene={{ ...scene, art }} />
                {art === scene.art && (
                  <span>
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <label>
          Text animation
          <span className="dropdown">
            <WandSparkles size={17} />
            <select
              value={scene.motion}
              onChange={(e) => change({ motion: e.target.value as Scene["motion"] })}
            >
              {motions.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        <div>
          Duration
          <div className="stepper">
            <button
              aria-label="Shorten scene"
              disabled={scene.duration <= 1}
              onClick={() => change({ duration: scene.duration - 1 })}
            >
              <Minus size={17} />
            </button>
            <span>
              {scene.duration} {scene.duration === 1 ? "second" : "seconds"}
            </span>
            <button
              aria-label="Extend scene"
              disabled={scene.duration >= 10}
              onClick={() => change({ duration: scene.duration + 1 })}
            >
              <Plus size={17} />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Studio({
  project,
  update,
}: {
  project: Project
  update: (patch: Partial<Project>) => void
}) {
  const { scenes, ratio } = project
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(true)
  const [large, setLarge] = useState(false)
  const [time, setTime] = useState(0)
  const [poster, setPoster] = useState(true)
  const { scene, index, elapsed } = locate(scenes, time)
  const length = total(scenes)
  const [w, h] = formats[ratio]
  const startTime = useRef(0)
  const toggle = () => {
    if (!playing) {
      startTime.current = performance.now() - (time >= length ? 0 : time) * 1000
      setPoster(false)
    }
    setPlaying(!playing)
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLarge(false)
      if (e.code === "Space" && e.target === document.body) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener("keydown", handle)
    return () => window.removeEventListener("keydown", handle)
  })
  useEffect(() => {
    if (!playing) return
    let id: number
    function tick(now: number) {
      const t = Math.max(0, (now - startTime.current) / 1000)
      if (t >= length && !loop) {
        setTime(length)
        setPlaying(false)
        return
      }
      setTime(t % length)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, length, loop])
  function seek(t: number, showPoster: boolean) {
    setPlaying(false)
    setPoster(showPoster)
    setTime(t)
  }
  function replace(next: Scene[], i: number) {
    update({ scenes: next })
    seek(total(next.slice(0, i)), true)
  }
  return (
    <main className="workspace">
      <SceneList
        scenes={scenes}
        active={index}
        select={(i) => seek(total(scenes.slice(0, i)), true)}
        replace={replace}
      />
      <section className={"panel preview" + (large ? " expanded" : "")}>
        <div className="stage">
          <div className="stage-bar">
            <span className="dropdown format">
              <RatioIcon size={17} />
              <select
                aria-label="Aspect ratio"
                value={ratio}
                onChange={(e) => update({ ratio: e.target.value as Ratio })}
              >
                {Object.keys(formats).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </span>
            <button
              className="icon expand"
              aria-label={large ? "Close preview" : "Expand preview"}
              onClick={() => setLarge(!large)}
            >
              {large ? <Shrink size={17} /> : <Expand size={17} />}
            </button>
          </div>
          <div className={"screen" + (ratio !== "9:16" ? " wide" : "")}>
            <div style={{ width: "min(100cqw, " + (100 * w) / h + "cqh)" }}>
              <Picture scene={scene} time={elapsed} still={poster} ratio={ratio} scale={1} />
            </div>
          </div>
        </div>
        <div className="transport">
          <button className="play" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <span>
            {timestamp(time)} <em>/</em> <span>{timestamp(length)}</span>
          </span>
          <input
            aria-label="Playback position"
            type="range"
            min="0"
            max={length}
            step=".01"
            value={time}
            style={{
              background:
                "linear-gradient(to right,var(--accent) " + (100 * time) / length + "%,#e6e6e9 0)",
            }}
            onChange={(e) => seek(Number(e.target.value), false)}
          />
          <button
            className={"icon loop" + (loop ? " on" : "")}
            aria-label="Loop playback"
            aria-pressed={loop}
            onClick={() => setLoop(!loop)}
          >
            <Repeat size={19} />
          </button>
        </div>
      </section>
      <Settings
        scene={scene}
        change={(patch) =>
          replace(
            scenes.map((s, i) => (i === index ? { ...s, ...patch } : s)),
            index,
          )
        }
      />
    </main>
  )
}

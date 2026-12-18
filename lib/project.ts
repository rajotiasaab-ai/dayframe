export const formats = {
  "9:16": [720, 1280],
  "1:1": [960, 960],
  "16:9": [1280, 720],
} as const
export type Ratio = keyof typeof formats
export const artNames = ["Sunrise", "Balloon", "Moonlight"] as const
export const motions = ["Pop in", "Fade in", "Slide up", "Typewriter", "None"] as const
export type Scene = {
  id: string
  text: string
  art: (typeof artNames)[number]
  motion: (typeof motions)[number]
  duration: number
}
export const platforms = ["Instagram", "Facebook", "YouTube"]
export type Plan = { date: string; time: string; channels: string[]; caption: string }
export type Project = { id: string; title: string; ratio: Ratio; scenes: Scene[]; plan?: Plan }
export const maxScenes = 12
export const maxText = 100
export const sample: Project = {
  id: "morning",
  title: "Morning motivation",
  ratio: "9:16",
  scenes: [
    { id: "sun", text: "Good morning!", art: "Sunrise", duration: 4, motion: "Pop in" },
    { id: "sky", text: "Take a deep breath.", art: "Balloon", duration: 4, motion: "Slide up" },
    { id: "moon", text: "Make today yours!", art: "Moonlight", duration: 4, motion: "Fade in" },
  ],
}
export const total = (scenes: Scene[]) => scenes.reduce((sum, scene) => sum + scene.duration, 0)
export function locate(scenes: Scene[], time: number) {
  let start = 0
  for (const [index, scene] of scenes.entries()) {
    if (time < start + scene.duration || index === scenes.length - 1)
      return { scene, index, start, elapsed: time - start }
    start += scene.duration
  }
  throw Error("A video needs at least one scene")
}

export function validVideo(value: unknown): value is Pick<Project, "scenes" | "ratio"> {
  const video = value as Project
  return (
    !!video &&
    typeof video.ratio === "string" &&
    Object.hasOwn(formats, video.ratio) &&
    Array.isArray(video.scenes) &&
    video.scenes.length > 0 &&
    video.scenes.length <= maxScenes &&
    video.scenes.every(
      (s) =>
        s &&
        typeof s.text === "string" &&
        s.text.length <= maxText &&
        artNames.includes(s.art) &&
        motions.includes(s.motion) &&
        Number.isInteger(s.duration) &&
        s.duration >= 1 &&
        s.duration <= 10,
    )
  )
}

import { DateTime } from "luxon"
import { z } from "zod"
import { artNames, motions, maxScenes, maxText } from "./project"

export const channels = ["Instagram", "Facebook", "YouTube"] as const
// Channels offered in the UI. Instagram is supported by the server code but switched off here.
export const visibleChannels = ["Facebook", "YouTube"] as const satisfies readonly (typeof channels)[number][]
export type Channel = (typeof channels)[number]
export const audience = z.enum(["general", "kids", "unset"])
export const assetSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(160),
  type: z.enum(["photo", "video"]),
  size: z
    .int()
    .positive()
    .max(2 * 1024 ** 3),
  duration: z.number().optional(),
  vertical: z.boolean().optional(),
})
export type Asset = z.infer<typeof assetSchema>
export const movie = z.object({
  ratio: z.enum(["9:16", "16:9", "1:1"]),
  scenes: z
    .array(
      z.object({
        id: z.string().max(100),
        art: z.enum(artNames),
        motion: z.enum(motions),
        duration: z.int().min(1).max(10),
        text: z.string().max(maxText),
      }),
    )
    .min(1)
    .max(maxScenes),
})
export const soundtrack = z.enum(["Silent", "Music", "Narration", "Both"])
export type Sound = z.infer<typeof soundtrack>
export const zone = "Asia/Kolkata"
export const delivery = z.object({
  channels: z
    .array(z.enum(channels))
    .min(1)
    .max(3)
    .refine((a) => new Set(a).size === a.length),
  live: z.boolean(),
  audience,
  synthetic: z.boolean().optional(),
  accounts: z.record(z.string(), z.string()).default({}),
  sound: soundtrack,
})
export const rule = delivery.extend({
  mode: z.enum(["Manual", "Review", "Automatic"]),
  topics: z.string().trim().min(1).max(1800),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  zone: z
    .string()
    .min(1)
    .max(80)
    .refine((v) => DateTime.now().setZone(v).isValid),
  ai: z.boolean(),
  tags: z.string().max(250),
})
export type Rule = z.infer<typeof rule>
export const defaults: Rule = {
  mode: "Manual",
  topics: "Start with one small step\nMake time for a walk\nCelebrate a little win",
  time: "09:00",
  zone,
  channels: [...visibleChannels],
  ai: false,
  live: false,
  accounts: {},
  sound: "Music",
  audience: "unset",
  tags: "#DailyMotivation #SmallSteps",
}
export const post = delivery
  .extend({
    title: z.string().trim().min(1).max(100),
    caption: z.string().max(2000),
    overrides: z.record(z.string(), z.string().max(2000)).optional(),
    video: movie.optional(),
    asset: z.uuid().optional(),
    geminiHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    at: z.int().nonnegative(),
    review: z.boolean(),
  })
  .refine((v) => !!v.video !== !!v.asset)
export type Post = z.infer<typeof post>
export type Result = {
  status: "Waiting" | "Sending" | "Processing" | "Published" | "Failed" | "Check account" | "Rehearsed"
  remote?: string
  link?: string
  message?: string
  views?: number
  likes?: number
}
export type Job = Post & {
  id: string
  created: number
  updated: number
  daily?: string
  prompt?: string
  tags?: string
  ai?: boolean
  state: "Preparing" | "Review" | "Scheduled" | "Sending" | "Finished" | "Cancelled" | "Attention"
  error?: string
  results: Partial<Record<Channel, Result>>
  ready: boolean
  photo?: boolean
}
export type Account = { id: string; name: string }
export type SetupInfo = {
  meta: boolean
  google: boolean
  ai: boolean
  aiNeedsPassword?: boolean
  origin: string
  photo: boolean
  cloudRender: boolean
}
export type Workspace = {
  jobs: Job[]
  rule: Rule
  accounts: Partial<Record<Channel, Account>>
  pages: Account[]
  assets: Asset[]
  setup: SetupInfo
  heartbeat: number
}
export function when(at: number, tz = zone) {
  return DateTime.fromMillis(at, { zone: tz }).toFormat("dd LLL, h:mm a")
}
export function incoming(r: Rule, now = Date.now()) {
  const d = DateTime.fromMillis(now, { zone: r.zone })
  const [hour, minute] = r.time.split(":").map(Number)
  const next = d.set({ hour, minute, second: 0, millisecond: 0 })
  return (next.toMillis() > now ? next : next.plus({ days: 1 })).toMillis()
}
export function localTime(at: number) {
  return DateTime.fromMillis(at, { zone }).toFormat("yyyy-MM-dd'T'HH:mm")
}
export function timeValue(v: string) {
  return DateTime.fromISO(v, { zone }).toMillis()
}
export function pending(job: Job) {
  return ["Preparing", "Review", "Scheduled", "Sending"].includes(job.state)
}

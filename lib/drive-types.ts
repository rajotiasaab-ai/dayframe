export type DriveVideo = {
  id: string
  name: string
  createdTime: string
  size: number
  duration: number
  reason: string
}
export type DrivePlan = {
  time: string
  quantity?: number
  caption: string
  audience: "kids" | "general"
  synthetic: boolean
}
export type DriveStatus = {
  connected: boolean
  folder?: { id: string; name: string }
  videos: DriveVideo[]
  error?: string
  active?: DrivePlan & { folder: string; youtube: string; facebook: string; due: number }
  history: { day: string; title: string; youtube: string; facebook: string }[]
}

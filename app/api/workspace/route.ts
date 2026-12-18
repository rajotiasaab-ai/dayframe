import { z } from "zod"
import {
  check,
  get,
  put,
  snapshot,
  Connection,
  remove,
  transaction,
  database,
  UserError,
  file,
  all,
  readRule,
  save,
} from "../../../server/store"
import { submit, setRule, change, refresh, daily } from "../../../server/jobs"
import { Job, channels, rule, pending } from "../../../lib/workflow"
import { rmSync } from "node:fs"

export function GET() {
  return Response.json(snapshot(), { headers: { "Cache-Control": "no-store" } })
}
export async function POST(request: Request) {
  try {
    check(request.headers.get("content-type")?.startsWith("application/json"), "Send JSON.")
    const input = await request.json()
    const { action, id, channel, at } = z
      .object({
        action: z.string(),
        id: z.string().max(100).optional(),
        channel: z.enum(channels).optional(),
        at: z.int().optional(),
      })
      .parse(input)
    switch (action) {
      case "rule":
        setRule(input.rule)
        break
      case "trial":
        daily(Date.now(), rule.parse(input.rule))
        break
      case "submit":
        submit(input.post)
        break
      case "page": {
        const page = id && get<Connection>("page", id)
        check(page, "Choose a Page.")
        transaction(() => {
          put("connection", { id: page.id, name: page.name, token: page.token }, "Facebook")
          remove("connection", "Instagram")
          if (page.instagram)
            put(
              "connection",
              {
                id: page.instagram.id,
                name: "@" + (page.instagram.username || page.instagram.id),
                token: page.token,
              },
              "Instagram",
            )
          database().prepare("DELETE FROM records WHERE bucket='page'").run()
        })
        break
      }
      case "disconnect": {
        check(channel, "Select an account.")
        remove("connection", channel)
        const r = readRule()
        if (r.live && r.channels.includes(channel)) setRule({ ...r, mode: "Manual", live: false })
        break
      }
      case "metrics": {
        const j = get<Job>("job", z.uuid().parse(id))
        check(j && j.live && !pending(j), "Select a completed post.")
        await refresh(j)
        break
      }
      case "removeFile": {
        const key = z.uuid().parse(id)
        check(
          get("asset", key) && !all<Job>("job").some((j) => j.asset === key && pending(j)),
          "Cancel pending posts that use this file first.",
        )
        rmSync(file(key), { force: true })
        remove("asset", key)
        for (const j of all<Job>("job"))
          if (j.asset === key) {
            j.ready = false
            save(j)
          }
        break
      }
      default:
        change(z.uuid().parse(id), action, at, channel)
    }
    return GET()
  } catch (e) {
    return new Response(e instanceof UserError ? e.message : "Check the fields and try again.", {
      status: 400,
    })
  }
}

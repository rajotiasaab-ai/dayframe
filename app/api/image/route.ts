import { z } from "zod"
import { readFileSync } from "node:fs"
import { Asset } from "../../../lib/workflow"
import { get, photoSignature, setup, file } from "../../../server/store"
export function GET(request: Request) {
  const { id, expires, sig } = Object.fromEntries(new URL(request.url).searchParams)
  if (
    !setup().photo ||
    !z.uuid().safeParse(id).success ||
    !(Number(expires) > Date.now()) ||
    sig !== photoSignature(id, expires) ||
    get<Asset>("asset", id)?.type !== "photo"
  )
    return new Response(null, { status: 404 })
  return new Response(readFileSync(file(id)), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
  })
}

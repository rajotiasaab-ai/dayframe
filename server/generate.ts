import { z } from "zod"
import { sample } from "../lib/project"
import { Job } from "../lib/workflow"
import { json, bearer } from "./network"
import { check } from "./store"
const script = z.object({
  title: z.string().trim().min(1).max(80),
  caption: z.string().max(1400),
  lines: z.array(z.string().trim().min(1).max(90)).length(3),
})
export async function generate(j: Job) {
  const prompt = j.prompt!
  let copy = {
    title: prompt.slice(0, 80),
    lines: ["A thought for today", prompt, "Try it today!"],
    caption: prompt,
  }
  if (j.ai) {
    check(process.env.OPENAI_API_KEY, "Set OPENAI_API_KEY to enable AI writing.")
    const answer = await json("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { ...bearer(process.env.OPENAI_API_KEY), "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_TEXT_MODEL || "gpt-5-mini",
        store: false,
        instructions:
          "Write an original English three-scene animated social video for the supplied topic. Use one short hook, one specific idea and one closing line. Maximum 7 words per line. Include a short title and a caption with relevant hashtags.",
        input: prompt + "\nEdition: " + j.daily,
        text: {
          format: {
            type: "json_schema",
            name: "daily_video",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                lines: { type: "array", items: { type: "string" } },
                caption: { type: "string" },
              },
              required: ["title", "lines", "caption"],
              additionalProperties: false,
            },
          },
        },
      }),
    })
    const block = answer.output
      ?.find((o: { type: string }) => o.type === "message")
      ?.content?.find((b: { type: string }) => b.type === "output_text")
    check(block?.text, "The writing service returned no script.")
    copy = script.parse(JSON.parse(block.text))
  }
  j.title = copy.title
  j.video = {
    ratio: "9:16",
    scenes: sample.scenes.map((s, i) => ({
      ...s,
      text: copy.lines[i],
      duration: Math.min(10, Math.max(4, Math.ceil(copy.lines[i].length / 10))),
    })),
  }
  j.caption = [copy.caption, j.tags].filter(Boolean).join("\n\n")
}

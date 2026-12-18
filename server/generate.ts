import { sample } from "../lib/project"
import { Job } from "../lib/workflow"
import { buildOpenAiRequestBody, parseOpenAiScriptResponse } from "../lib/ai-script"
import { json, bearer } from "./network"
import { check } from "./store"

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
      body: JSON.stringify(
        buildOpenAiRequestBody(prompt, j.daily, process.env.OPENAI_TEXT_MODEL || "gpt-5-mini"),
      ),
    })
    try {
      copy = parseOpenAiScriptResponse(answer)
    } catch {
      check(false, "The writing service returned no script.")
    }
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

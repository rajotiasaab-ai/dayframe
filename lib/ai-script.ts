import { z } from "zod"

export const aiScriptSchema = z.object({
  title: z.string().trim().min(1).max(80),
  caption: z.string().max(1400),
  lines: z.array(z.string().trim().min(1).max(90)).length(3),
})

export type AiScript = z.infer<typeof aiScriptSchema>

export const aiGenerateRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(350),
  edition: z.string().trim().max(40).optional(),
})

export const OPENAI_INSTRUCTIONS =
  "Write an original English three-scene animated social video for the supplied topic. Use one short hook, one specific idea and one closing line. Maximum 7 words per line. Include a short title and a caption with relevant hashtags."

export function buildOpenAiRequestBody(
  prompt: string,
  edition: string | undefined,
  model: string,
) {
  return {
    model,
    store: false,
    instructions: OPENAI_INSTRUCTIONS,
    input: prompt + (edition ? "\nEdition: " + edition : ""),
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
  }
}

export function parseOpenAiScriptResponse(answer: unknown): AiScript {
  const payload = answer as {
    output?: Array<{
      type?: string
      content?: Array<{ type?: string; text?: string }>
    }>
  }
  const block = payload?.output
    ?.find((o) => o.type === "message")
    ?.content?.find((b) => b.type === "output_text")
  if (!block?.text) throw new Error("The writing service returned no script.")
  return aiScriptSchema.parse(JSON.parse(block.text))
}

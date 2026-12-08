import {
  buildScriptMessages,
  parseScript,
  ScriptParseError,
  type LlmProvider,
} from '@loopsmith/shared'
import { z } from 'zod'

import { callApi } from '../http'

export interface OpenAiLlmOptions {
  baseUrl: string
  model: string
  /** Optional: local OpenAI-compatible servers such as Ollama run without a key. */
  apiKey?: string
}

const MAX_ATTEMPTS = 2

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })),
})

/** Script writer for any OpenAI-compatible chat completions endpoint. */
export function createOpenAiLlm({ baseUrl, model, apiKey }: OpenAiLlmOptions): LlmProvider {
  async function complete(messages: { system: string; user: string }): Promise<string> {
    const body = await callApi(
      {
        service: 'LLM',
        url: `${baseUrl}/chat/completions`,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          // No `response_format`: not every compatible server supports it, and `parseScript`
          // copes with prose or code fences around the JSON anyway.
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: messages.system },
              { role: 'user', content: messages.user },
            ],
            temperature: 0.8,
          }),
        },
        secret: apiKey,
      },
      (response) => response.json() as Promise<unknown>,
    )
    const completion = completionSchema.safeParse(body)
    return completion.success ? (completion.data.choices[0]?.message.content ?? '') : ''
  }

  return {
    name: 'openai',
    async generateScript(input) {
      const messages = buildScriptMessages(input)
      let problem = ''
      // Models occasionally answer with something unusable; a second sample usually fixes it.
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const content = await complete(messages)
        try {
          return parseScript(content, { fallbackTitle: input.topic })
        } catch (error) {
          if (!(error instanceof ScriptParseError)) throw error
          problem = error.message
        }
      }
      throw new Error(
        `The LLM did not return a usable script after ${MAX_ATTEMPTS} attempts: ${problem}`,
      )
    },
  }
}

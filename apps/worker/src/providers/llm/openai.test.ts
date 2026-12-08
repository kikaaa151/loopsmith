import { inspect } from 'node:util'

import type { Script } from '@loopsmith/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createOpenAiLlm } from './openai'

const API_KEY = 'sk-test-secret'
const input = { topic: 'Black holes', style: 'educational', language: 'en' } as const
const script: Script = {
  title: 'Black holes in 30 seconds',
  hook: 'A black hole is not a hole at all.',
  points: ['It is a huge mass in a tiny space.', 'Nothing escapes it.', 'Time slows down nearby.'],
  cta: 'Follow for more space facts.',
  keywords: ['black hole', 'galaxy'],
}

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { role: 'assistant', content } }] })
}

/** Makes `fetch` answer with the given responses (or fail with the given errors), in order. */
function stubFetch(...outcomes: (Response | Error)[]) {
  const fetchMock = vi.fn<typeof fetch>()
  for (const outcome of outcomes) {
    if (outcome instanceof Error) fetchMock.mockRejectedValueOnce(outcome)
    else fetchMock.mockResolvedValueOnce(outcome)
  }
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function firstRequest(fetchMock: ReturnType<typeof stubFetch>) {
  const [url, init] = fetchMock.mock.calls[0] ?? []
  return {
    url: String(url),
    init,
    headers: new Headers(init?.headers),
    body: JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] },
  }
}

async function failureOf(promise: Promise<unknown>): Promise<Error> {
  const reason: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (!(reason instanceof Error)) throw new Error('Expected the call to fail with an Error')
  return reason
}

const llm = createOpenAiLlm({
  baseUrl: 'https://llm.example/v1',
  model: 'test-model',
  apiKey: API_KEY,
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('OpenAI-compatible LLM', () => {
  it('asks the chat completions endpoint and returns the parsed script', async () => {
    const fetchMock = stubFetch(completion(JSON.stringify(script)))

    await expect(llm.generateScript(input)).resolves.toEqual(script)

    const { url, init, headers, body } = firstRequest(fetchMock)
    expect(url).toBe('https://llm.example/v1/chat/completions')
    expect(init?.method).toBe('POST')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(headers.get('authorization')).toBe(`Bearer ${API_KEY}`)
    expect(body).toMatchObject({
      model: 'test-model',
      temperature: 0.8,
      messages: [{ role: 'system' }, { role: 'user' }],
    })
    expect(body.messages[1]?.content).toContain('Black holes')
    expect(body).not.toHaveProperty('response_format')
  })

  it('reads fenced JSON and falls back to the topic for a missing title', async () => {
    const { title: _title, ...untitled } = script
    stubFetch(completion(`Here you go:\n\`\`\`json\n${JSON.stringify(untitled, null, 2)}\n\`\`\``))

    await expect(llm.generateScript(input)).resolves.toEqual({ ...script, title: 'Black holes' })
  })

  it('asks once more when the reply is unparseable', async () => {
    const fetchMock = stubFetch(
      completion('Sorry, I cannot help with that.'),
      completion(JSON.stringify(script)),
    )

    await expect(llm.generateScript(input)).resolves.toEqual(script)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after a second unusable reply', async () => {
    const fetchMock = stubFetch(Response.json({ choices: [] }), completion('Still no script.'))

    await expect(llm.generateScript(input)).rejects.toThrow(
      'The LLM did not return a usable script after 2 attempts',
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('reports an HTTP error without retrying and without the API key', async () => {
    // The key straddles the point where the error detail is cut off.
    const fetchMock = stubFetch(
      new Response(`{"error":"${'x'.repeat(156)} Incorrect API key provided: ${API_KEY}"}`, {
        status: 401,
      }),
    )

    const error = await failureOf(llm.generateScript(input))

    expect(error.message).toMatch(/^LLM request failed: HTTP 401: \{"error":"x+ Incorrect API/)
    expect(inspect(error)).not.toContain(API_KEY.slice(0, 4))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the API key out of errors that quote the request headers', async () => {
    stubFetch(new TypeError(`Headers.append: "Bearer ${API_KEY}" is an invalid header value.`))

    const error = await failureOf(llm.generateScript(input))

    expect(error.message).toBe(
      'LLM request failed: Headers.append: "Bearer ***" is an invalid header value.',
    )
    expect(inspect(error)).not.toContain(API_KEY)
  })

  it('explains why the server could not be reached', async () => {
    stubFetch(
      new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:11434') }),
    )

    await expect(llm.generateScript(input)).rejects.toThrow(
      'LLM request failed: fetch failed (connect ECONNREFUSED 127.0.0.1:11434)',
    )
  })

  it('reports a timeout clearly', async () => {
    stubFetch(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))

    await expect(llm.generateScript(input)).rejects.toThrow(
      'LLM request failed: no response within 60 s',
    )
  })

  it('sends no Authorization header to a key-less server', async () => {
    const fetchMock = stubFetch(completion(JSON.stringify(script)))
    const local = createOpenAiLlm({ baseUrl: 'http://localhost:11434/v1', model: 'llama3' })

    await local.generateScript(input)

    const { url, headers } = firstRequest(fetchMock)
    expect(url).toBe('http://localhost:11434/v1/chat/completions')
    expect(headers.has('authorization')).toBe(false)
  })
})

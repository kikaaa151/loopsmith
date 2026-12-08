import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { inspect } from 'node:util'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createScratchDir } from '../../test-helpers'
import { createPexelsImages } from './pexels'

const API_KEY = 'pexels-test-secret'
const JPEG = [0xff, 0xd8, 0xff, 0xe0]

const photos = [1, 2, 3].map((id) => ({
  id,
  photographer: `Photographer ${id}`,
  src: {
    portrait: `https://images.pexels.com/photos/${id}/portrait.jpeg`,
    large2x: `https://images.pexels.com/photos/${id}/large2x.jpeg`,
  },
}))

/** Answers the search with `searchResponse` and every other request with a tiny JPEG. */
function stubFetch(searchResponse: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(async (url) =>
    String(url).startsWith('https://api.pexels.com/')
      ? searchResponse()
      : new Response(new Uint8Array(JPEG)),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function createRequest(index: number) {
  const dir = await createScratchDir()
  return {
    query: 'volcano eruption',
    index,
    seed: 'job-1',
    outputBasePath: path.join(dir, `image-${index}`),
    width: 1080,
    height: 1920,
  }
}

const pexels = createPexelsImages({ apiKey: API_KEY })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Pexels images', () => {
  it('searches portrait photos and downloads the one for the scene index', async () => {
    const fetchMock = stubFetch(() => Response.json({ photos }))
    const request = await createRequest(4)

    const result = await pexels.fetchImage(request)

    expect(result).toEqual({
      filePath: `${request.outputBasePath}.jpg`,
      source: 'pexels',
      attribution: 'Photo by Photographer 2 on Pexels',
    })
    expect([...(await readFile(result.filePath))]).toEqual(JPEG)

    const [searchCall, downloadCall] = fetchMock.mock.calls
    const searchUrl = new URL(String(searchCall?.[0]))
    expect(searchUrl.origin + searchUrl.pathname).toBe('https://api.pexels.com/v1/search')
    expect(Object.fromEntries(searchUrl.searchParams)).toEqual({
      query: 'volcano eruption',
      orientation: 'portrait',
      per_page: '15',
    })
    expect(new Headers(searchCall?.[1]?.headers).get('authorization')).toBe(API_KEY)
    // 4 % 3 results = the second photo; the key is not sent to the image host.
    expect(String(downloadCall?.[0])).toBe('https://images.pexels.com/photos/2/portrait.jpeg')
    expect(new Headers(downloadCall?.[1]?.headers).has('authorization')).toBe(false)
  })

  it('falls back to the large2x rendition', async () => {
    const [first] = photos
    const fetchMock = stubFetch(() =>
      Response.json({ photos: [{ ...first, src: { large2x: first?.src.large2x } }] }),
    )

    await pexels.fetchImage(await createRequest(0))

    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(first?.src.large2x)
  })

  it('fails when the search finds nothing', async () => {
    const fetchMock = stubFetch(() => Response.json({ photos: [] }))

    await expect(pexels.fetchImage(await createRequest(0))).rejects.toThrow(
      'Pexels found no photo for "volcano eruption"',
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports an API error without the key', async () => {
    stubFetch(() => new Response(`Invalid key ${API_KEY}`, { status: 401 }))

    const error: unknown = await pexels
      .fetchImage(await createRequest(0))
      .catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(Error)
    expect(inspect(error)).toContain('Pexels request failed: HTTP 401: Invalid key ***')
    expect(inspect(error)).not.toContain(API_KEY)
  })
})

import { writeFile } from 'node:fs/promises'

import type { ImageProvider } from '@loopsmith/shared'
import { z } from 'zod'

import { callApi } from '../http'

const SEARCH_URL = 'https://api.pexels.com/v1/search'
const RESULTS_PER_SEARCH = 15

const searchSchema = z.object({
  photos: z.array(
    z.object({
      photographer: z.string(),
      src: z.object({ portrait: z.string().optional(), large2x: z.string().optional() }),
    }),
  ),
})

/** Stock photos from the Pexels search API. */
export function createPexelsImages({ apiKey }: { apiKey: string }): ImageProvider {
  return {
    name: 'pexels',
    async fetchImage({ query, index, outputBasePath }) {
      const url = new URL(SEARCH_URL)
      url.searchParams.set('query', query)
      url.searchParams.set('orientation', 'portrait')
      url.searchParams.set('per_page', String(RESULTS_PER_SEARCH))
      const body = await callApi(
        { service: 'Pexels', url, init: { headers: { Authorization: apiKey } }, secret: apiKey },
        (response) => response.json() as Promise<unknown>,
      )
      const search = searchSchema.safeParse(body)
      if (!search.success) throw new Error('Pexels returned an unexpected search response')

      // Scenes often share a query; walking through the results keeps their pictures different.
      const { photos } = search.data
      const photo = photos[index % photos.length]
      const imageUrl = photo?.src.portrait ?? photo?.src.large2x
      if (!photo || !imageUrl) throw new Error(`Pexels found no photo for "${query}"`)

      const image = await callApi({ service: 'Pexels', url: imageUrl }, async (response) =>
        Buffer.from(await response.arrayBuffer()),
      )
      if (image.length === 0) throw new Error('Pexels returned an empty image')
      const filePath = `${outputBasePath}.jpg`
      await writeFile(filePath, image)
      return {
        filePath,
        source: 'pexels',
        attribution: `Photo by ${photo.photographer} on Pexels`,
      }
    },
  }
}

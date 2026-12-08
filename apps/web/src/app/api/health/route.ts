import { failureResponse, json } from '@/lib/server/http'
import { pingDatabase } from '@/lib/server/jobs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await pingDatabase()
    return json({ status: 'ok' })
  } catch (error) {
    return failureResponse(error)
  }
}

import { errorResponse, failureResponse, json } from '@/lib/server/http'
import { findJob } from '@/lib/server/jobs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const job = await findJob(id)
    return job ? json(job) : errorResponse(404, 'Job not found')
  } catch (error) {
    return failureResponse(error)
  }
}

import { createJobInputSchema } from '@loopsmith/shared'

import { errorMessage, errorResponse, failureResponse, json } from '@/lib/server/http'
import { createJob, listRecentJobs, markJobFailed } from '@/lib/server/jobs'
import { enqueueRenderJob } from '@/lib/server/queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return json(await listRecentJobs())
  } catch (error) {
    return failureResponse(error)
  }
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return errorResponse(400, 'Request body must be valid JSON')
  }

  const input = createJobInputSchema.safeParse(body)
  if (!input.success) {
    const issues = input.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }))
    return errorResponse(400, 'Invalid input', issues)
  }

  try {
    const job = await createJob(input.data)
    try {
      await enqueueRenderJob(job.id)
    } catch (error) {
      console.error(`[api] Could not enqueue job ${job.id}:`, errorMessage(error))
      await markJobFailed(job.id, 'Queue unavailable')
      return errorResponse(503, 'Queue unavailable')
    }
    return json(job, 201)
  } catch (error) {
    return failureResponse(error)
  }
}

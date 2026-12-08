import { z } from 'zod'

/** Body of every JSON error response produced by the API routes. */
export const apiErrorSchema = z.object({
  error: z.string(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
})

export type ApiErrorBody = z.infer<typeof apiErrorSchema>
export type ApiIssue = NonNullable<ApiErrorBody['issues']>[number]

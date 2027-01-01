import type { z } from 'zod'
import { HttpError } from './errors'

/** Parses a request body against a schema; wrong input is a 400 with a JSON error. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body)
  if (!result.success) {
    throw new HttpError(400, 'Invalid request body')
  }
  return result.data
}

/** Parses query parameters against a schema; wrong input is a 400 with a JSON error. */
export function parseQuery<S extends z.ZodType>(schema: S, query: Record<string, string | undefined>): z.infer<S> {
  const result = schema.safeParse(query)
  if (!result.success) {
    throw new HttpError(400, 'Invalid query parameters')
  }
  return result.data
}

/** Reads a JSON request body, or fails with 400 when it is not valid JSON. */
export async function jsonBody(c: { req: { text(): Promise<string> } }): Promise<unknown> {
  const text = await c.req.text()
  if (text === '') return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Invalid JSON body')
  }
}
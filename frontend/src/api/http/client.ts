// Thin fetch wrapper for the backend in backend/ (FastAPI, /api/v1).
import { getAccessToken, refreshAccessToken } from '../../lib/auth'

const BASE = '/api/v1'

/** fetch with the player's token; on 401 gets a new token once (Supabase) and tries again. */
async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(`${BASE}${path}`, { ...init, headers })
  }
  const response = await send(await getAccessToken())
  if (response.status !== 401) return response
  const fresh = await refreshAccessToken()
  return fresh ? send(fresh) : response
}

/** Error body of the backend: {"error": {"code", "message", "details", "request_id"}}. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')

  const response = await authedFetch(path, { ...init, headers })
  if (response.status === 204) return undefined as T

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error
    throw new ApiError(response.status, error?.code ?? 'HTTP_ERROR', error?.message ?? response.statusText, error?.details)
  }
  return body as T
}

export const items = async <T>(path: string) => (await request<{ items: T[] }>(path)).items

/** A file behind auth (a business's photo still under review), as an object URL for <img>. */
export async function requestBlobUrl(path: string): Promise<string> {
  const response = await authedFetch(path)
  if (!response.ok) throw new ApiError(response.status, 'HTTP_ERROR', response.statusText)
  return URL.createObjectURL(await response.blob())
}

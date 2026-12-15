// Who the player is, for the backend (backend/FRONTEND.md, "Вход через Google").
//
// Two modes, chosen at build time:
// - Supabase (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY set): on first open the player is signed in
//   anonymously and can play at once. "Sign in with Google" links Google to the SAME account, so the
//   progress stays. If that Google already belongs to another account, we sign in to that one and move
//   the anonymous progress into it (POST /me/merge).
// - Dev (no Supabase settings): the backend runs with AUTH_MODE=dev and takes "Bearer dev:<name>".
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { captchaToken } from './captcha'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Supabase sign-in is configured for this build. */
export const supabaseAuth = Boolean(SUPABASE_URL && SUPABASE_KEY)

// The anonymous session's token, saved before going to Google, and a flag that the merge is due.
const ANON_TOKEN_KEY = 'anon-token'
const MERGE_DUE_KEY = 'merge-due'

/**
 * Until sign-in with Google lands on a server, the backend runs in dev auth (`Bearer dev:<name>`).
 * VITE_DEV_TOKEN=device gives every phone its own test player, kept on the device, so testers on a
 * shared server don't all play as one person. Any other value is used as is (dev:alice locally).
 */
function devToken(): string {
  const configured = import.meta.env.VITE_DEV_TOKEN || 'dev:demo'
  if (configured !== 'device') return configured
  const KEY = 'dev-token'
  let token = localStorage.getItem(KEY)
  if (!token) {
    token = `dev:player-${crypto.randomUUID().slice(0, 8)}`
    localStorage.setItem(KEY, token)
  }
  return token
}

let client: SupabaseClient | null = null
function supabase(): SupabaseClient {
  // PKCE: Google sends the player back with ?code=…, which the client trades for a session itself.
  client ??= createClient(SUPABASE_URL!, SUPABASE_KEY!, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true } })
  return client
}

/** Error codes Supabase puts in the address after a failed Google round trip. */
function urlErrorCode(): string | null {
  const params = new URLSearchParams(location.search)
  const hash = new URLSearchParams(location.hash.slice(1))
  return params.get('error_code') ?? hash.get('error_code')
}

function cleanUrl() {
  const url = new URL(location.href)
  for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key)
  history.replaceState(history.state, '', url.pathname + url.search + (url.hash.includes('error') ? '' : url.hash))
}

let ready: Promise<void> | null = null

/** Run once on start: finish a Google round trip, make sure there is a session (anonymous if new). */
function start(): Promise<void> {
  if (ready) return ready
  ready = (async () => {
    const auth = supabase().auth
    const errorCode = urlErrorCode()
    await auth.initialize()
    if (errorCode) cleanUrl()

    if (errorCode === 'identity_already_exists' && localStorage.getItem(ANON_TOKEN_KEY)) {
      // This Google is another account's. Sign in to it; the anonymous progress follows after the redirect.
      localStorage.setItem(MERGE_DUE_KEY, '1')
      await auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })
      await new Promise(() => {}) // the page is leaving for Google
    }

    const { data } = await auth.getSession()
    // Google linked to the same account: the saved anonymous token is no longer needed.
    if (data.session && !data.session.user.is_anonymous && !localStorage.getItem(MERGE_DUE_KEY)) localStorage.removeItem(ANON_TOKEN_KEY)
    if (!data.session) {
      const captcha = await captchaToken()
      const { error } = await auth.signInAnonymously(captcha ? { options: { captchaToken: captcha } } : undefined)
      if (error) throw error
    } else if (!data.session.user.is_anonymous && localStorage.getItem(MERGE_DUE_KEY)) {
      await mergeAnonymous(data.session.access_token)
    }
  })()
  // A failed start (no network on first open) must not stick: the next request tries again.
  ready.catch(() => {
    ready = null
  })
  return ready
}

/** Back from Google into an existing account: move the anonymous progress into it (once). */
async function mergeAnonymous(token: string) {
  const anonToken = localStorage.getItem(ANON_TOKEN_KEY)
  const done = () => {
    localStorage.removeItem(MERGE_DUE_KEY)
    localStorage.removeItem(ANON_TOKEN_KEY)
  }
  if (!anonToken) return done()
  try {
    const response = await fetch('/api/v1/me/merge', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ anon_token: anonToken }),
    })
    // 404: already merged; 422: the anonymous token ran out (Google took over an hour). Nothing to retry.
    if (response.ok || response.status === 404 || response.status === 422) return done()
    console.warn('Could not move the guest progress, will retry on next start', response.status)
  } catch (error) {
    // No network: keep the guest token, the next app start tries again. The app works meanwhile.
    console.warn('Could not move the guest progress, will retry on next start', error)
  }
}

export async function getAccessToken(): Promise<string> {
  if (!supabaseAuth) return devToken()
  await start()
  const { data } = await supabase().auth.getSession() // refreshes the token when it is about to expire
  if (!data.session) throw new Error('No session')
  return data.session.access_token
}

/** After a 401: get a new token once (the saved one may have expired while the phone slept). */
export async function refreshAccessToken(): Promise<string | null> {
  if (!supabaseAuth) return null
  const { data } = await supabase().auth.refreshSession()
  return data.session?.access_token ?? null
}

/** Go to Google. An anonymous player keeps their progress: Google is linked to the same account. */
export async function signInWithGoogle(): Promise<void> {
  const auth = supabase().auth
  await start()
  const redirectTo = location.origin + location.pathname
  const { data } = await auth.refreshSession() // a fresh anonymous token: it must still be valid after Google
  if (data.session?.user.is_anonymous) {
    localStorage.setItem(ANON_TOKEN_KEY, data.session.access_token)
    const { error } = await auth.linkIdentity({ provider: 'google', options: { redirectTo } })
    if (error) throw error
  } else {
    const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
    if (error) throw error
  }
}

/** Leave the account on this phone. The app starts over as a new guest. */
export async function signOut(): Promise<void> {
  if (!supabaseAuth) {
    localStorage.removeItem('dev-token')
    return
  }
  await supabase().auth.signOut({ scope: 'local' })
  for (const key of [ANON_TOKEN_KEY, MERGE_DUE_KEY]) localStorage.removeItem(key)
}

/**
 * Invisible Cloudflare Turnstile for the anonymous sign-in. Supabase can require a captcha token on
 * signInAnonymously (Authentication, Attack Protection), which makes it safe to raise the IP rate limit
 * for tourists who share one hotel Wi-Fi. Without VITE_TURNSTILE_SITE_KEY nothing happens: no script, no token.
 */
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface Turnstile {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
}

let script: Promise<Turnstile> | undefined
function loadScript(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = SCRIPT
    tag.async = true
    tag.onload = () => {
      const api = (window as unknown as { turnstile?: Turnstile }).turnstile
      if (api) resolve(api)
      else reject(new Error('turnstile missing'))
    }
    tag.onerror = () => {
      script = undefined
      reject(new Error('turnstile failed to load'))
    }
    document.head.append(tag)
  })
  return script
}

/** A fresh captcha token, or undefined when the captcha is not configured. */
export async function captchaToken(): Promise<string | undefined> {
  if (!SITE_KEY) return undefined
  const api = await loadScript()
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;inset-inline-start:0;bottom:0;'
  document.body.append(holder)
  try {
    return await new Promise<string>((resolve, reject) => {
      api.render(holder, {
        sitekey: SITE_KEY,
        size: 'invisible',
        callback: (token: string) => resolve(token),
        'error-callback': () => reject(new Error('captcha failed')),
        'timeout-callback': () => reject(new Error('captcha timed out')),
      })
    })
  } finally {
    holder.remove()
  }
}

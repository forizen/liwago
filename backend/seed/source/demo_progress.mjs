// Gives the demo player Alice two stamps (and the XP that comes with them) on real places, the way a visitor
// would get them: consent, a GPS check-in at the place, a moderator approves it.
//   ADMIN_TOKEN=dev:adm-… node seed/source/demo_progress.mjs [http://localhost:8000]
const base = `${process.argv[2] ?? 'http://localhost:8000'}/api/v1`
const admin = process.env.ADMIN_TOKEN
if (!admin) throw new Error('Set ADMIN_TOKEN to an admin token (scripts.admin add-dev)')
const places = ['mezairaa-fort', 'liwa-mezairaa']

const call = async (token, path, body) => {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(data)}`)
  return data
}

const me = await call('dev:alice', '/me')
await call('dev:alice', '/me/consent', { policy_version: me.policy_version, age_confirmed: true })
const all = (await call('dev:alice', '/places')).items
for (const slug of places) {
  const place = all.find((p) => p.slug === slug)
  const checkin = await call('dev:alice', '/checkins', { place_id: place.id, lat: place.location.lat, lng: place.location.lng, accuracy_m: 10 })
  if (checkin.status === 'pending_review') await call(admin, `/mod/checkins/${checkin.checkin_id}/review`, { approve: true })
}
const passport = await call('dev:alice', '/me/passport')
console.log(`Alice: ${passport.xp} XP, level ${passport.level.current}, ${passport.stamps.filter((s) => s.earned_at).length} stamps`)

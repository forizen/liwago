/**
 * A person: their approved photo, or the first letter of their name on a colour picked from their id
 * (the same person always gets the same colour).
 */
const colors = ['bg-olive', 'bg-signal-ink', 'bg-pin-secret', 'bg-pin-camp']

function avatarColor(id?: string) {
  let hash = 0
  for (const char of id ?? '') hash = (hash * 31 + char.charCodeAt(0)) | 0
  return colors[Math.abs(hash) % colors.length]
}

export function Avatar({ id, name, url, className = 'size-9 text-sm' }: { id?: string; name?: string; url?: string; className?: string }) {
  const letter = name ? Array.from(name.trim())[0]?.toLocaleUpperCase() : ''
  if (url) return <img src={url} alt="" loading="lazy" className={`shrink-0 rounded-full bg-dune object-cover ${className}`} />
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-display font-bold text-snow ${id ? avatarColor(id) : 'bg-dune'} ${className}`}>
      {letter}
    </span>
  )
}

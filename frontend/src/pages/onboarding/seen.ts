const SEEN_KEY = 'film-seen'

/** The film plays on first launch; `?film` in the URL replays it. */
export function shouldShowFilm(): boolean {
  if (new URLSearchParams(window.location.search).has('film')) return true
  return !localStorage.getItem(SEEN_KEY)
}

export function markFilmSeen() {
  localStorage.setItem(SEEN_KEY, '1')
}

/** Fired by Settings; the layout opens the film. */
export const REPLAY_FILM_EVENT = 'liwago:replay-film'

export function replayFilm() {
  window.dispatchEvent(new Event(REPLAY_FILM_EVENT))
}

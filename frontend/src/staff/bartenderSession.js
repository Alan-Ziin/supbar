export const BARTENDER_SESSION_KEY = 'supbar.bartender.session.v1'

export function clearBartenderSession(storage = globalThis.sessionStorage) {
  storage.removeItem(BARTENDER_SESSION_KEY)
}

export function readBartenderSession(
  storage = globalThis.sessionStorage,
  now = Date.now()
) {
  let session
  try {
    session = JSON.parse(storage.getItem(BARTENDER_SESSION_KEY))
  } catch {
    clearBartenderSession(storage)
    return null
  }
  if (!session) return null
  if (
    typeof session.access_token !== 'string' ||
    !session.access_token ||
    !Number.isFinite(session.expires_at) ||
    session.expires_at <= now
  ) {
    clearBartenderSession(storage)
    return null
  }
  return { access_token: session.access_token, expires_at: session.expires_at }
}

export function saveBartenderSession(
  data,
  storage = globalThis.sessionStorage,
  now = Date.now()
) {
  if (
    typeof data.access_token !== 'string' ||
    !data.access_token ||
    data.token_type?.toLowerCase() !== 'bearer' ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0
  ) {
    throw new Error('O servidor não retornou uma sessão válida.')
  }
  // Whitelist explícita: nem senha, nem senha_inicial, nem conta ficam no storage.
  const session = {
    access_token: data.access_token,
    expires_at: now + data.expires_in * 1000,
  }
  storage.setItem(BARTENDER_SESSION_KEY, JSON.stringify(session))
  return session
}

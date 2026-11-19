import { authStorage, readSession, saveSession } from './sessionStore.js'

export const BARTENDER_SESSION_KEY = 'supbar.bartender.session.v1'

export function clearBartenderSession(storage = authStorage) {
  storage.removeItem(BARTENDER_SESSION_KEY)
}

export function readBartenderSession(storage = authStorage, now = Date.now()) {
  return readSession(BARTENDER_SESSION_KEY, storage, now)
}

export function saveBartenderSession(
  data,
  storage = authStorage,
  now = Date.now()
) {
  return saveSession(BARTENDER_SESSION_KEY, data, storage, now)
}

// Apenas tokens e validade passam por este armazenamento. Senhas e a chave do
// dono são usadas na entrada e nunca são persistidas.
const memory = new Map()

function readArea(name, key) {
  try {
    return globalThis[name]?.getItem(key) ?? null
  } catch {
    return null
  }
}

export const authStorage = {
  getItem(key) {
    return (
      readArea('localStorage', key) ??
      readArea('sessionStorage', key) ??
      memory.get(key) ??
      null
    )
  },
  setItem(key, value) {
    try {
      if (!globalThis.localStorage)
        throw new Error('Armazenamento indisponível')
      if (globalThis.localStorage.getItem(key) !== value)
        globalThis.localStorage.setItem(key, value)
      try {
        globalThis.sessionStorage?.removeItem(key)
      } catch {
        /* Sem acesso ao armazenamento antigo. */
      }
      memory.delete(key)
      return
    } catch {
      /* Navegadores podem bloquear o armazenamento persistente. */
    }
    // Uma gravação recusada (por exemplo, quota cheia) não pode deixar um
    // token antigo com prioridade sobre a nova sessão guardada na aba.
    try {
      globalThis.localStorage?.removeItem(key)
    } catch {
      /* Armazenamento bloqueado. */
    }
    try {
      if (!globalThis.sessionStorage)
        throw new Error('Armazenamento indisponível')
      globalThis.sessionStorage.setItem(key, value)
      memory.delete(key)
    } catch {
      memory.set(key, value)
    }
  },
  removeItem(key) {
    for (const name of ['localStorage', 'sessionStorage']) {
      try {
        globalThis[name]?.removeItem(key)
      } catch {
        /* Já indisponível neste navegador. */
      }
    }
    memory.delete(key)
  },
}

export function readSession(key, storage = authStorage, now = Date.now()) {
  let value
  try {
    value = JSON.parse(storage.getItem(key))
  } catch {
    storage.removeItem(key)
    return null
  }
  if (!value) return null
  if (
    typeof value.access_token !== 'string' ||
    !value.access_token ||
    !Number.isFinite(value.expires_at) ||
    value.expires_at <= now
  ) {
    storage.removeItem(key)
    return null
  }
  const session = {
    access_token: value.access_token,
    expires_at: value.expires_at,
  }
  // Migra sessões antigas por aba preservando a validade original e somente
  // os campos permitidos. Isso não renova as oito horas.
  if (storage === authStorage) storage.setItem(key, JSON.stringify(session))
  return session
}

export function saveSession(
  key,
  data,
  storage = authStorage,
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
  const session = {
    access_token: data.access_token,
    expires_at: now + Math.min(data.expires_in, 28800) * 1000,
  }
  storage.setItem(key, JSON.stringify(session))
  return session
}

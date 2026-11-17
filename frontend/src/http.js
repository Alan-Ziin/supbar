// Usa apenas AbortController e timers, compatíveis com navegadores que ainda
// não oferecem AbortSignal.any() ou AbortSignal.timeout().
export async function fetchJson(
  url,
  { method = 'GET', body, signal, headers = {}, cache, timeoutMs = 45000 } = {}
) {
  if (signal?.aborted) {
    throw (
      signal.reason || new DOMException('Requisição cancelada.', 'AbortError')
    )
  }

  const controller = new AbortController()
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData
  const abortFromCaller = () => controller.abort(signal.reason)
  signal?.addEventListener('abort', abortFromCaller, { once: true })
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException('Tempo limite da requisição.', 'TimeoutError')
    )
  }, timeoutMs)

  try {
    let response, data
    try {
      response = await fetch(url, {
        method,
        ...(body !== undefined || Object.keys(headers).length
          ? {
              headers: {
                ...(body !== undefined &&
                  !multipart && {
                    'Content-Type': 'application/json',
                  }),
                ...headers,
              },
            }
          : {}),
        ...(body !== undefined && {
          body: multipart ? body : JSON.stringify(body),
        }),
        ...(cache && { cache }),
        signal: controller.signal,
      })
      data = await response.json().catch((error) => {
        if (controller.signal.aborted) throw error
        return null
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new Error(
        'A conexão foi interrompida. Tente novamente em instantes.',
        { cause: error }
      )
    }

    if (!response.ok) {
      const error = new Error(
        typeof data?.detail === 'string'
          ? data.detail
          : 'Não foi possível concluir. Tente novamente.'
      )
      error.status = response.status
      throw error
    }
    if (data === null)
      throw new Error('Não conseguimos ler a resposta. Tente novamente.')
    return data
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abortFromCaller)
  }
}

const configuredUrl = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? '/api' : 'https://supbar.onrender.com')
).replace(/\/+$/, '')
// Em desenvolvimento, /api usa o proxy existente do Vite, que remove o prefixo.
// Em produção, as chamadas vão diretamente às rotas da API configurada.
export const API_URL = configuredUrl
export const EVENT_NAME = import.meta.env.VITE_EVENT_NAME || 'Cardápio da festa'

export async function request(path, { method = 'GET', body, signal } = {}) {
  const timeout = AbortSignal.timeout(45000)
  let response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(
      'A conexão foi interrompida. Tente novamente em instantes.',
      { cause: error }
    )
  }
  const data = await response.json().catch(() => null)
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
}

let identificacaoEmAndamento = null
export function identificarCliente() {
  const existente = localStorage.getItem('uuid_cliente')
  if (existente) return Promise.resolve(existente)
  if (!identificacaoEmAndamento) {
    identificacaoEmAndamento = request('/clientes', { method: 'POST' })
      .then((dados) => {
        if (!dados.uuid) throw new Error('Não foi possível iniciar sua sessão.')
        localStorage.setItem('uuid_cliente', dados.uuid)
        return dados.uuid
      })
      .finally(() => {
        identificacaoEmAndamento = null
      })
  }
  return identificacaoEmAndamento
}

import { fetchJson } from './http'

const configuredUrl = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? '/api' : 'https://supbar.onrender.com')
).replace(/\/+$/, '')
// Em desenvolvimento, /api usa o proxy existente do Vite, que remove o prefixo.
// Em produção, as chamadas vão diretamente às rotas da API configurada.
export const API_URL = configuredUrl
export const EVENT_NAME = import.meta.env.VITE_EVENT_NAME || 'Cardápio da festa'

export function request(path, options) {
  return fetchJson(`${API_URL}${path}`, options)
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

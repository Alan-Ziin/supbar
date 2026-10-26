import { useEffect, useMemo, useState } from 'react'
import Bar from '../Bar'
import BrandLogo from '../BrandLogo'
import Icon from '../Icon'
import { API_URL } from '../api'
import { navigate, usePathname } from '../navigation'
import { createBartenderApi } from './bartenderApi'
import BartenderLogin from './BartenderLogin'
import './staff.css'

export default function BartenderArea() {
  const path = usePathname()
  const [account, setAccount] = useState(null)
  const [checking, setChecking] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [message, setMessage] = useState('')
  const [retry, setRetry] = useState(false)
  const api = useMemo(
    () =>
      createBartenderApi({
        baseUrl: API_URL,
        onUnauthorized: () => {
          setAccount(null)
          setMessage('Sua sessão terminou. Entre novamente.')
          navigate('/bartender/login')
        },
      }),
    []
  )

  useEffect(() => {
    const controller = new AbortController()
    async function restore() {
      try {
        if (api.hasSession()) {
          const current = await api.me({ signal: controller.signal })
          if (!controller.signal.aborted) {
            setAccount(current)
            setMessage('')
            setRetry(false)
          }
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setMessage(failure.message)
          setRetry(failure.status !== 401)
        }
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }
    restore()
    return () => controller.abort()
  }, [api, attempt])

  useEffect(() => {
    if (checking) return
    const destination = account ? '/bartender/bar' : '/bartender/login'
    if (path !== destination) navigate(destination)
  }, [account, checking, path])

  function verifySession() {
    setChecking(true)
    setRetry(false)
    setMessage('')
    setAttempt((value) => value + 1)
  }

  async function logout() {
    setAccount(null)
    setMessage('')
    navigate('/bartender/login')
    try {
      await api.logout()
    } catch {
      setMessage(
        'Você saiu deste navegador. Não foi possível confirmar o encerramento no servidor; a sessão remota permanece válida até expirar ou ser revogada.'
      )
    }
  }

  return (
    <div className="supbar-app staff-app">
      <a className="skip-link" href="#staff-content">
        Pular para o conteúdo
      </a>
      <div className="staff-topline">
        <span>SUPBAR / EQUIPE</span>
        <span>ACESSOS INDIVIDUAIS. O MESMO RITMO.</span>
      </div>
      <header className="staff-header">
        <div className="staff-header-inner">
          <a
            className="brand staff-brand"
            href="/"
            aria-label="SupBar, abrir cardápio"
          >
            <BrandLogo />
          </a>
          <span>
            {account
              ? `${account.nome} ${account.sobrenome}`
              : 'Login do bartender'}
          </span>
          <a className="staff-return" href="/bar">
            Acesso por chave <Icon name="arrow" size={15} />
          </a>
        </div>
      </header>
      <main className="staff-page" id="staff-content">
        {message && (
          <p className="staff-error" role="alert">
            {message}
          </p>
        )}
        {checking ? (
          <p role="status">Verificando sessão…</p>
        ) : account ? (
          <div className="staff-workspace">
            <p className="staff-muted">
              Conectado como <strong>{account.login}</strong>
            </p>
            <Bar api={api} onLogout={logout} />
          </div>
        ) : (
          <>
            {retry && (
              <button
                className="staff-button staff-button-secondary"
                onClick={verifySession}
              >
                Tentar recuperar sessão
              </button>
            )}
            <BartenderLogin service={api} onAuthenticated={verifySession} />
          </>
        )}
      </main>
      <footer className="staff-footer">
        <span>SUPBAR · Equipe no mesmo ritmo.</span>
        <a href="/">
          Voltar ao cardápio <Icon name="arrow" size={14} />
        </a>
      </footer>
    </div>
  )
}

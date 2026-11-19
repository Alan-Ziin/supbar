import { useEffect, useMemo, useState } from 'react'
import Bar from '../Bar'
import { API_URL } from '../api'
import { navigate, usePathname } from '../navigation'
import { createBartenderApi } from './bartenderApi'
import BartenderLogin from './BartenderLogin'
import OperationsLayout from '../operations/OperationsLayout'
import OperationNotice from '../operations/OperationNotice'
import {
  BARTENDER_SESSION_KEY,
  clearBartenderSession,
} from './bartenderSession'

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
    function changed(event) {
      if (event.key !== BARTENDER_SESSION_KEY && event.key !== null) return
      if (event.newValue === null) clearBartenderSession()
      setAccount(null)
      setChecking(true)
      setRetry(false)
      setMessage('')
      setAttempt((value) => value + 1)
    }
    window.addEventListener('storage', changed)
    const current = api.session()
    const timer = current
      ? setTimeout(
          () => {
            if (!api.hasSession()) {
              setAccount(null)
              setMessage('Sua sessão terminou. Entre novamente.')
              navigate('/bartender/login')
            }
          },
          Math.max(0, current.expires_at - Date.now())
        )
      : null
    return () => {
      window.removeEventListener('storage', changed)
      clearTimeout(timer)
    }
  }, [api, account, attempt])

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
    <OperationsLayout
      identity={
        account
          ? {
              role: 'BARTENDER',
              name: `${account.nome} ${account.sobrenome}`,
              detail: account.login,
            }
          : null
      }
      onLogout={logout}
    >
      {message && <OperationNotice variant="error" title={message} />}
      {checking ? (
        <OperationNotice variant="loading" title="Verificando sessão…">
          Estamos preparando seu acesso ao balcão.
        </OperationNotice>
      ) : account ? (
        <Bar api={api} onLogout={logout} />
      ) : retry ? (
        <OperationNotice title="Sua sessão está guardada neste navegador.">
          <p>Não foi possível conferir o acesso agora. Tente reconectar.</p>
          <button
            className="ops-button ops-button-primary"
            onClick={verifySession}
          >
            Tentar recuperar sessão
          </button>
          <button className="ops-button ops-button-outline" onClick={logout}>
            Sair deste acesso
          </button>
        </OperationNotice>
      ) : (
        <>
          <BartenderLogin service={api} onAuthenticated={verifySession} />
        </>
      )}
    </OperationsLayout>
  )
}

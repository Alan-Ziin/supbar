import { useRef, useState } from 'react'
import Icon from '../Icon'

export default function BartenderLogin({ service, onAuthenticated }) {
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await service.login({ login, senha })
      setSenha('')
      onAuthenticated?.()
    } catch (failure) {
      setError(failure.message || 'Não foi possível entrar. Tente novamente.')
      setSenha('')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <section
      className="staff-login-page"
      aria-labelledby="bartender-login-title"
    >
      <div className="staff-login-layout">
        <div className="staff-login-intro">
          <span className="staff-eyebrow">EQUIPE SUPBAR</span>
          <h1>
            Quem faz
            <br /> a festa fluir.
          </h1>
          <p>Seu acesso individual para trabalhar no ritmo do bar.</p>
        </div>
        <div className="staff-login-card">
          <form onSubmit={submit} aria-busy={busy}>
            <span className="staff-eyebrow">BEM-VINDO À EQUIPE</span>
            <h2 id="bartender-login-title">Entrar como bartender.</h2>
            <p className="staff-muted">
              Use o identificador de login e a senha que você recebeu.
            </p>
            <label htmlFor="bartender-login">
              Identificador de login
              <input
                id="bartender-login"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Seu identificador de login"
                value={login}
                onChange={(event) => setLogin(event.target.value)}
                disabled={busy}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'bartender-login-error' : undefined}
              />
            </label>
            <label htmlFor="bartender-senha">
              Senha
              <input
                id="bartender-senha"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Digite sua senha"
                value={senha}
                onChange={(event) => setSenha(event.target.value)}
                disabled={busy}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'bartender-login-error' : undefined}
              />
            </label>
            {error && (
              <p
                id="bartender-login-error"
                className="staff-error"
                role="alert"
              >
                {error}
              </p>
            )}
            <button
              className="staff-button staff-button-primary staff-wide"
              disabled={busy || !login.trim() || !senha}
            >
              {busy ? 'Verificando…' : 'Entrar'}
              <Icon name="arrow" size={17} />
            </button>
            {busy && (
              <p className="staff-muted" role="status">
                Conferindo seu acesso. Aguarde um instante.
              </p>
            )}
            <p className="staff-login-help">
              Seu acesso será lembrado neste navegador por até 8 horas. Use
              “Sair” ao terminar.
            </p>
            <p className="staff-login-help">
              Esqueceu a senha? Peça uma redefinição à pessoa responsável pelo
              bar.
            </p>
          </form>
        </div>
      </div>
      <div className="staff-login-existing">
        <Icon name="info" size={16} />
        <span>
          Já usa a chave do bar?{' '}
          <a href="/bar">O acesso atual continua disponível.</a>
        </span>
      </div>
    </section>
  )
}

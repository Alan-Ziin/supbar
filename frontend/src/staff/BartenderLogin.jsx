import { useRef, useState } from 'react'
import Icon from '../Icon'
import { followInternalLink } from '../navigation'
import { bartenderService } from './mockService'
import SimulationNotice from './SimulationNotice'

export default function BartenderLogin({
  service = bartenderService,
  onAuthenticated,
}) {
  const simulated = service.mode === 'simulation'
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const [account, setAccount] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = await service.login({ login, senha })
      setSenha('')
      if (simulated) setAccount(result.bartender)
      else onAuthenticated?.()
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
      {simulated && <SimulationNotice />}
      <div className="staff-login-layout">
        <div className="staff-login-intro">
          <span className="staff-eyebrow">EQUIPE SUPBAR</span>
          <h1>
            Quem faz
            <br /> a festa fluir.
          </h1>
          <p>Seu acesso individual para trabalhar no ritmo do bar.</p>
          <div className="staff-login-feature">
            <Icon name="user" size={20} />
            <div>
              <strong>Um login só seu.</strong>
              <span>Mesmo nome, acessos diferentes.</span>
            </div>
          </div>
          <div className="staff-login-feature">
            <Icon name="shield" size={20} />
            <div>
              <strong>Sua senha de 8 caracteres.</strong>
              <span>Receba seus dados com a pessoa responsável.</span>
            </div>
          </div>
          <span className="staff-login-mark">
            SUPBAR / DO CELULAR AO BALCÃO.
          </span>
        </div>
        <div className="staff-login-card">
          {account ? (
            <div className="staff-login-success" role="status">
              <div className="staff-success-icon">
                <Icon name="check" size={25} />
              </div>
              <span className="staff-eyebrow">PRÉVIA DE ACESSO</span>
              <h2 id="bartender-login-title">Login simulado concluído.</h2>
              <p>
                Olá,{' '}
                <strong>
                  {account.nome} {account.sobrenome}
                </strong>
                .
              </p>
              <span className="staff-mono">{account.login}</span>
              <p className="staff-muted">
                Esta prévia valida somente o acesso fictício. A operação do bar
                continua usando a entrada atual.
              </p>
              <button
                className="staff-button staff-button-primary staff-wide"
                onClick={() => {
                  setAccount(null)
                  setSenha('')
                  setError('')
                }}
              >
                Voltar ao login simulado
              </button>
              <a className="staff-login-link" href="/bar">
                Ir ao acesso atual do bar <Icon name="arrow" size={16} />
              </a>
            </div>
          ) : (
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
                  placeholder={
                    simulated
                      ? 'Ex.: bar.demo-104'
                      : 'Seu identificador de login'
                  }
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
                {busy
                  ? 'Verificando…'
                  : simulated
                    ? 'Entrar na simulação'
                    : 'Entrar'}
                <Icon name="arrow" size={17} />
              </button>
              {busy && (
                <p className="staff-muted" role="status">
                  Conferindo seu acesso. Aguarde um instante.
                </p>
              )}
              <p className="staff-login-help">
                Esqueceu a senha? Peça uma redefinição à pessoa responsável pelo
                bar.
              </p>
              {simulated && (
                <div className="staff-login-demo-help">
                  Para testar esta prévia, crie ou redefina um acesso em{' '}
                  <a
                    href="/dono/bartenders"
                    onClick={(event) =>
                      followInternalLink(event, '/dono/bartenders')
                    }
                  >
                    Contas de bartenders
                  </a>
                  .
                </div>
              )}
            </form>
          )}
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

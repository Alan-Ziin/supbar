import { useEffect, useRef, useState } from 'react'
import Dialog from '../Dialog'
import Icon from '../Icon'
import { normalizarBusca } from '../cart'
import { followInternalLink } from '../navigation'
import { bartenderService } from './mockService'
import { splitCreatedBartender } from './contracts'
import SimulationNotice from './SimulationNotice'
import './staff.css'

const fullName = (account) => `${account.nome} ${account.sobrenome}`

function CreateDialog({ onClose, onCreate, busy, error, simulated }) {
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  return (
    <Dialog
      title="Criar conta de bartender"
      onClose={onClose}
      className="staff-dialog"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onCreate({ nome, sobrenome })
        }}
      >
        <span className="staff-eyebrow">UM ACESSO PARA CADA PESSOA</span>
        <h2>Novo bartender.</h2>
        <p className="staff-muted">
          Informe o nome. O identificador de login será atribuído
          automaticamente.
        </p>
        <div className="staff-name-fields">
          <label htmlFor="bartender-nome">
            Nome
            <input
              id="bartender-nome"
              autoComplete="given-name"
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              maxLength={80}
              required
              disabled={busy}
            />
          </label>
          <label htmlFor="bartender-sobrenome">
            Sobrenome
            <input
              id="bartender-sobrenome"
              autoComplete="family-name"
              value={sobrenome}
              onChange={(event) => setSobrenome(event.target.value)}
              maxLength={100}
              required
              disabled={busy}
            />
          </label>
        </div>
        <div className="staff-inline-note">
          <Icon name="shield" size={18} />
          <p>
            {simulated
              ? 'Ao criar, você recebe um login único e uma senha fictícia para testar esta prévia.'
              : 'O servidor gera o login e a senha. Copie os dados no próximo passo; a senha será exibida uma única vez.'}
          </p>
        </div>
        {error && (
          <p className="staff-error" role="alert">
            {error}
          </p>
        )}
        <div className="staff-dialog-actions">
          <button
            type="button"
            className="staff-button staff-button-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            className="staff-button staff-button-primary"
            disabled={busy || !nome.trim() || !sobrenome.trim()}
          >
            {busy ? 'Criando…' : 'Criar conta'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function CredentialDialog({ response, reason, onClose, simulated }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const { bartender, credencial } = response
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `Login: ${credencial.login}\nSenha: ${credencial.senha}`
      )
      setCopied(true)
    } catch {
      setCopyError('Selecione os dados abaixo para copiar manualmente.')
    }
  }
  return (
    <Dialog
      title={reason === 'create' ? 'Acesso criado' : 'Senha redefinida'}
      onClose={onClose}
      className="staff-dialog staff-credential-dialog"
    >
      <div className="staff-success-icon">
        <Icon name="check" size={25} />
      </div>
      <span className="staff-eyebrow">
        {simulated ? 'CREDENCIAL SIMULADA' : 'DADOS DE ACESSO'}
      </span>
      <h2>
        {reason === 'create' ? 'Tudo pronto para começar.' : 'Uma nova senha.'}
      </h2>
      <p className="staff-muted">
        {fullName(bartender)} ·{' '}
        {bartender.ativo ? 'conta ativa' : 'conta inativa'}
      </p>
      <p className="staff-credential-notice">
        Esta senha será exibida apenas agora. Copie os dados antes de fechar.
      </p>
      <dl className="staff-credentials">
        <div>
          <dt>Identificador de login</dt>
          <dd data-testid="credential-login">{credencial.login}</dd>
        </div>
        <div>
          <dt>Senha</dt>
          <dd data-testid="credential-password">{credencial.senha}</dd>
        </div>
      </dl>
      {!bartender.ativo && (
        <p className="staff-muted">
          A conta permanece inativa. Ative-a para permitir o login
          {simulated ? ' simulado' : ''}.
        </p>
      )}
      {copyError && (
        <p className="staff-error" role="alert">
          {copyError}
        </p>
      )}
      <button
        type="button"
        className="staff-button staff-button-primary staff-wide"
        onClick={copy}
      >
        <Icon name={copied ? 'check' : 'copy'} size={17} />
        {copied ? 'Dados copiados' : 'Copiar dados de acesso'}
      </button>
      <button
        type="button"
        className="staff-button staff-button-secondary staff-wide"
        onClick={onClose}
      >
        Concluir e fechar
      </button>
    </Dialog>
  )
}

function ConfirmationDialog({
  action,
  account,
  onClose,
  onConfirm,
  busy,
  error,
}) {
  const reset = action === 'reset'
  const title = reset
    ? 'Redefinir senha'
    : account.ativo
      ? 'Desativar conta'
      : 'Ativar conta'
  return (
    <Dialog title={title} onClose={onClose} className="staff-dialog">
      <span className="staff-eyebrow">CONFIRME O ACESSO</span>
      <h2>{title}?</h2>
      <p>
        <strong>{fullName(account)}</strong>
        <br />
        <span className="staff-mono">{account.login}</span>
      </p>
      <p className="staff-muted">
        {reset
          ? 'A senha anterior deixará de funcionar. A nova será mostrada apenas uma vez, após a confirmação.'
          : account.ativo
            ? 'Esta pessoa não poderá entrar com este acesso enquanto a conta estiver inativa.'
            : 'Esta pessoa poderá voltar a entrar usando o mesmo login e a senha mais recente.'}
      </p>
      {reset && !account.ativo && (
        <p className="staff-muted">Redefinir a senha não reativa a conta.</p>
      )}
      {error && (
        <p className="staff-error" role="alert">
          {error}
        </p>
      )}
      <div className="staff-dialog-actions">
        <button
          type="button"
          className="staff-button staff-button-secondary"
          onClick={onClose}
          disabled={busy}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="staff-button staff-button-primary"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? 'Confirmando…' : title}
        </button>
      </div>
    </Dialog>
  )
}

export default function BartendersPanel({
  service = bartenderService,
  headingLevel = 1,
}) {
  const Title = headingLevel === 2 ? 'h2' : 'h1'
  const simulated = service.mode === 'simulation'
  const [accounts, setAccounts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      try {
        const data = await service.list({ signal: controller.signal })
        if (active) {
          setAccounts(data)
          setLoadError('')
        }
      } catch (failure) {
        if (active)
          setLoadError(
            failure.message || 'Não foi possível carregar as contas.'
          )
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
      controller.abort()
    }
  }, [service, retry])

  function open(next) {
    setError('')
    setMessage('')
    setModal(next)
  }
  function close() {
    if (!busyRef.current) {
      setModal(null)
      setError('')
    }
  }
  function upsert(account) {
    setAccounts((current) => [
      ...current.filter((item) => item.id !== account.id),
      account,
    ])
  }
  async function mutate(operation) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (failure) {
      setError(failure.message || 'Não foi possível concluir a operação.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  function create(names) {
    mutate(async () => {
      const response = splitCreatedBartender(await service.create(names))
      upsert(response.bartender)
      setModal({ kind: 'credential', response, reason: 'create' })
      setMessage(simulated ? 'Conta criada na simulação.' : 'Conta criada.')
    })
  }
  function confirm() {
    mutate(async () => {
      if (modal.action === 'reset') {
        const response = splitCreatedBartender(
          await service.resetPassword(modal.account.id)
        )
        upsert(response.bartender)
        setModal({ kind: 'credential', response, reason: 'reset' })
        setMessage(
          simulated ? 'Senha redefinida na simulação.' : 'Senha redefinida.'
        )
      } else {
        const account = await service.setActive(
          modal.account.id,
          !modal.account.ativo
        )
        upsert(account)
        setModal(null)
        setMessage(
          `Conta ${account.ativo ? 'ativada' : 'desativada'}${simulated ? ' na simulação' : ''}.`
        )
      }
    })
  }

  const term = normalizarBusca(search)
  const visible = accounts
    .filter(
      (account) =>
        (!term ||
          normalizarBusca(`${fullName(account)} ${account.login}`).includes(
            term
          )) &&
        (status === 'all' || account.ativo === (status === 'active'))
    )
    .sort(
      (a, b) =>
        fullName(a).localeCompare(fullName(b), 'pt-BR') ||
        a.login.localeCompare(b.login)
    )
  const activeCount = accounts.filter((account) => account.ativo).length

  return (
    <section className="staff-panel" aria-labelledby="bartenders-title">
      {simulated && <SimulationNotice />}
      <div className="staff-heading">
        <div>
          <span className="staff-eyebrow">ÁREA DO DONO / EQUIPE</span>
          <Title id="bartenders-title">Contas de bartenders.</Title>
          <p className="staff-muted">
            Cada pessoa com seu acesso. A equipe toda no mesmo ritmo.
          </p>
        </div>
        <button
          className="staff-button staff-button-primary"
          disabled={loading || Boolean(loadError) || busy}
          onClick={() => open({ kind: 'create' })}
        >
          <Icon name="plus" size={17} />
          Novo bartender
        </button>
      </div>
      <div className="staff-stats">
        <div>
          <span>Contas na equipe</span>
          <strong>{accounts.length}</strong>
        </div>
        <div>
          <span>Ativas</span>
          <strong>{activeCount}</strong>
        </div>
        <div>
          <span>Inativas</span>
          <strong>{accounts.length - activeCount}</strong>
        </div>
      </div>
      <div className="staff-list-card">
        <div className="staff-toolbar">
          <label className="staff-search">
            <Icon name="search" size={18} />
            <input
              type="search"
              aria-label="Buscar bartender por nome ou login"
              placeholder="Buscar por nome ou login"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="staff-status-filter">
            Situação
            <select
              aria-label="Filtrar contas por situação"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="all">Todas as contas</option>
              <option value="active">Ativas</option>
              <option value="inactive">Inativas</option>
            </select>
          </label>
        </div>
        {message && (
          <p className="staff-feedback" role="status">
            <Icon name="check" size={16} />
            {message}
          </p>
        )}
        {loading ? (
          <div className="staff-empty" role="status">
            {simulated ? 'Carregando contas simuladas…' : 'Carregando contas…'}
          </div>
        ) : loadError ? (
          <div className="staff-empty" role="alert">
            <p>{loadError}</p>
            <button
              className="staff-button staff-button-secondary"
              onClick={() => setRetry((value) => value + 1)}
            >
              Tentar novamente
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="staff-empty">
            <Icon name="user" size={30} />
            <h2>
              {accounts.length
                ? 'Nenhuma conta encontrada.'
                : 'A primeira pessoa chega por aqui.'}
            </h2>
            <p className="staff-muted">
              {accounts.length
                ? 'Tente outro nome, login ou situação.'
                : 'Crie um acesso para começar a montar sua equipe.'}
            </p>
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <caption className="staff-sr-only">
                Contas de bartenders{simulated ? ' simuladas' : ''}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col">Login único</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((account) => (
                  <tr key={account.id}>
                    <td>
                      <div className="staff-person">
                        <span className="staff-avatar" aria-hidden="true">
                          {account.nome[0]}
                          {account.sobrenome[0]}
                        </span>
                        <strong>{fullName(account)}</strong>
                      </div>
                    </td>
                    <td>
                      <span className="staff-mono">{account.login}</span>
                    </td>
                    <td>
                      <span
                        className={`staff-status ${account.ativo ? 'is-active' : ''}`}
                      >
                        <i />
                        {account.ativo ? 'Ativa' : 'Inativa'}
                      </span>
                    </td>
                    <td>
                      <div className="staff-row-actions">
                        <button
                          type="button"
                          disabled={busy}
                          className="staff-action"
                          aria-label={`${account.ativo ? 'Desativar' : 'Ativar'} ${fullName(account)} (${account.login})`}
                          onClick={() =>
                            open({ kind: 'confirm', action: 'status', account })
                          }
                        >
                          {account.ativo ? 'Desativar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          className="staff-action"
                          aria-label={`Redefinir senha de ${fullName(account)} (${account.login})`}
                          onClick={() =>
                            open({ kind: 'confirm', action: 'reset', account })
                          }
                        >
                          Redefinir senha
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="staff-list-footer">
          <span>
            {visible.length}{' '}
            {visible.length === 1 ? 'conta exibida' : 'contas exibidas'}
          </span>
          <span>O login distingue pessoas com o mesmo nome.</span>
        </div>
      </div>
      <div className="staff-bottom-note">
        <Icon name="shield" size={21} />
        <div>
          <strong>A senha aparece uma vez.</strong>
          <p>
            Na criação ou redefinição, copie o acesso e entregue à pessoa. A
            senha não fica disponível na listagem.
          </p>
        </div>
        <a
          href={simulated ? '/previa/bartender/login' : '/bartender/login'}
          onClick={(event) =>
            followInternalLink(
              event,
              simulated ? '/previa/bartender/login' : '/bartender/login'
            )
          }
        >
          {simulated ? 'Ver login simulado' : 'Login do bartender'}{' '}
          <Icon name="arrow" size={16} />
        </a>
      </div>
      {modal?.kind === 'create' && (
        <CreateDialog
          onClose={close}
          onCreate={create}
          busy={busy}
          error={error}
          simulated={simulated}
        />
      )}
      {modal?.kind === 'confirm' && (
        <ConfirmationDialog
          action={modal.action}
          account={modal.account}
          onClose={close}
          onConfirm={confirm}
          busy={busy}
          error={error}
        />
      )}
      {modal?.kind === 'credential' && (
        <CredentialDialog
          response={modal.response}
          reason={modal.reason}
          onClose={close}
          simulated={simulated}
        />
      )}
    </section>
  )
}

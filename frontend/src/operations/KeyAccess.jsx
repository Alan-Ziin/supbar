import Icon from '../Icon'
import OperationNotice from './OperationNotice'

export default function KeyAccess({
  title,
  intro,
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  busy,
  error,
  children,
}) {
  return (
    <div className="ops-access-grid">
      <div className="ops-access-intro">
        <span className="ops-eyebrow">SUPBAR / EQUIPE</span>
        <h1>{title}</h1>
        <p>{intro}</p>
        <span className="ops-access-stamp">
          <Icon name="qr" size={18} /> A FESTA FLUI. A EQUIPE TAMBÉM.
        </span>
      </div>
      <section
        className="ops-card ops-access-card"
        aria-labelledby="key-access-title"
      >
        <span className="ops-eyebrow">ENTRADA POR CHAVE</span>
        <h2 id="key-access-title">Seu lugar nos bastidores.</h2>
        <p>Use a chave fornecida pela pessoa responsável pelo evento.</p>
        <form onSubmit={onSubmit} aria-busy={busy}>
          <label className="ops-field" htmlFor="access-key">
            {label}
            <input
              id="access-key"
              type="password"
              autoComplete="off"
              placeholder={placeholder}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              disabled={busy}
              required
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'key-access-error' : undefined}
            />
          </label>
          {error && (
            <OperationNotice
              variant="error"
              id="key-access-error"
              title={error}
            />
          )}
          <button
            className="ops-button ops-button-primary ops-button-wide"
            disabled={busy || !value.trim()}
          >
            {busy ? 'Verificando...' : 'Entrar'}{' '}
            <Icon name={busy ? 'refresh' : 'arrow'} size={18} />
          </button>
        </form>
        {children && (
          <div className="ops-access-footnote">
            <Icon name="info" size={17} />
            <div>{children}</div>
          </div>
        )}
      </section>
    </div>
  )
}

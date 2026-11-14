import BrandLogo from '../BrandLogo'
import Icon from '../Icon'
import '../staff/staff.css'
import './operations.css'
import './ops-redesign.css'

export default function OperationsLayout({
  children,
  identity,
  onLogout,
  logoutDisabled = false,
}) {
  return (
    <div className="supbar-app staff-app ops-app">
      <a className="skip-link" href="#operations-content">
        Pular para o conteúdo
      </a>
      <div className="ops-topline">
        <span>SUPBAR / NOS BASTIDORES</span>
        <span>DO CELULAR AO BALCÃO.</span>
      </div>
      <header className="ops-header">
        <div className="ops-header-inner">
          <a
            className="brand ops-brand"
            href="/"
            aria-label="SupBar, abrir cardápio"
          >
            <BrandLogo />
          </a>
          <a className="ops-menu-link" href="/">
            Ver cardápio <Icon name="arrow" size={17} />
          </a>
          {identity ? (
            <div className="ops-session" aria-label="Acesso conectado">
              <span className="ops-session-avatar" aria-hidden="true">
                <Icon name="user" size={21} />
              </span>
              <div className="ops-session-person">
                <span>{identity.role}</span>
                <strong>{identity.name}</strong>
                <small>{identity.detail}</small>
              </div>
              <button
                className="ops-button ops-button-outline ops-logout"
                onClick={onLogout}
                disabled={logoutDisabled}
              >
                <Icon name="logout" size={18} /> Sair
              </button>
            </div>
          ) : (
            <span className="ops-access-label">
              <Icon name="shield" size={17} /> ACESSO DA EQUIPE
            </span>
          )}
        </div>
      </header>
      <main className="ops-page" id="operations-content">
        {children}
      </main>
      <footer className="ops-footer">
        <strong>SUPBAR / NO MESMO RITMO.</strong>
        <a href="/">
          Voltar ao cardápio <Icon name="arrow" size={16} />
        </a>
      </footer>
    </div>
  )
}

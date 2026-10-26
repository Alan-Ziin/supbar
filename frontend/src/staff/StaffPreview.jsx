import BrandLogo from '../BrandLogo'
import Icon from '../Icon'
import { followInternalLink, usePathname } from '../navigation'
import BartendersPanel from './BartendersPanel'
import BartenderLogin from './BartenderLogin'
import './staff.css'

export default function StaffPreview() {
  const path = usePathname()
  const login = path === '/previa/bartender/login'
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
          <nav aria-label="Prévia da equipe">
            <a
              href="/dono/bartenders"
              aria-current={!login ? 'page' : undefined}
              onClick={(event) => followInternalLink(event, '/dono/bartenders')}
            >
              Contas de bartenders
            </a>
            <a
              href="/previa/bartender/login"
              aria-current={login ? 'page' : undefined}
              onClick={(event) =>
                followInternalLink(event, '/previa/bartender/login')
              }
            >
              Login do bartender
            </a>
          </nav>
          <a className="staff-return" href="/dono">
            Área do dono <Icon name="arrow" size={15} />
          </a>
        </div>
      </header>
      <main className="staff-page" id="staff-content">
        {login ? <BartenderLogin /> : <BartendersPanel />}
      </main>
      <footer className="staff-footer">
        <span>SUPBAR · Equipe no mesmo ritmo.</span>
        <a href="/bar">
          Acesso atual do bar <Icon name="arrow" size={14} />
        </a>
      </footer>
    </div>
  )
}

import { useEffect } from 'react'
import App from './App'
import Checkout from './checkout/Checkout'
import Bar from './Bar'
import Dono from './dono'
import BartenderArea from './staff/BartenderArea'
import { usePathname } from './navigation'

const screens = {
  '/': App,
  '/bar': Bar,
  '/dono': Dono,
  '/bartender/login': BartenderArea,
  '/bartender/bar': BartenderArea,
}

function Redirect({ to }) {
  useEffect(() => {
    window.history.replaceState(null, '', to)
    window.dispatchEvent(new Event('popstate'))
  }, [to])
  return null
}

export default function Router() {
  const path = usePathname()
  if (path === '/dono/bartenders') return <Redirect to="/dono" />
  if (path === '/previa/bartender/login')
    return <Redirect to="/bartender/login" />
  const checkout = /^\/checkout\/([0-9]+)$/.exec(path)
  if (checkout)
    return <Checkout key={checkout[1]} pedidoId={Number(checkout[1])} />
  const Screen = screens[path] || App
  return <Screen />
}

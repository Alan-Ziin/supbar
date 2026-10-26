import App from './App'
import Bar from './Bar'
import Dono from './dono'
import StaffPreview from './staff/StaffPreview'
import BartenderArea from './staff/BartenderArea'
import { usePathname } from './navigation'

const screens = {
  '/': App,
  '/bar': Bar,
  '/dono': Dono,
  '/dono/bartenders': StaffPreview,
  '/previa/bartender/login': StaffPreview,
  '/bartender/login': BartenderArea,
  '/bartender/bar': BartenderArea,
}

export default function Router() {
  const path = usePathname()
  const Screen = screens[path] || App
  return <Screen />
}

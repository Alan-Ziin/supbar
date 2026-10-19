import App from './App'
import Bar from './Bar'
import Dono from './dono'
import StaffPreview from './staff/StaffPreview'
import { usePathname } from './navigation'

const screens = {
  '/': App,
  '/bar': Bar,
  '/dono': Dono,
  '/dono/bartenders': StaffPreview,
  '/bartender/login': StaffPreview,
}

export default function Router() {
  const path = usePathname()
  const Screen = screens[path] || App
  return <Screen />
}

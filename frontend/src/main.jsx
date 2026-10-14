import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import Bar from './Bar.jsx'
import Dono from './dono.jsx'

const caminho = window.location.pathname.replace(/\/+$/, '') || '/'

const telas = {
  '/': App,
  '/bar': Bar,
  '/dono': Dono,
}

const Tela = telas[caminho] || App

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Tela />
  </StrictMode>,
)
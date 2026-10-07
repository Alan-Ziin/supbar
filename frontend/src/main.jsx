import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import Bar from './Bar.jsx'

const Tela = window.location.pathname === '/bar' ? Bar : App

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Tela />
  </StrictMode>,
)
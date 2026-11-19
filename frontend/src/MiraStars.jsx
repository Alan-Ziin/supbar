import { useEffect, useRef } from 'react'

// Estrelas com olho — motivo da identidade Mira, desenhado em SVG.
// Se a Mira tiver o arquivo vetorial oficial, é só trocar o <polygon> por ele.
//
// SVGs separados permitem compor os transforms sem animar o desenho interno.
// A promoção para camadas depende do navegador e do dispositivo.
const JITTER = [1, 0.8, 1.1, 0.88, 1.14, 0.82, 1.02, 0.9]
const LARGURA = 640
const ALTURA = 520
const FOLGA = 1.18 // a ponta mais longa passa de 1.14 do raio

function pontos(raio, giro) {
  const total = JITTER.length * 2
  return Array.from({ length: total }, (_, i) => {
    const externo = i % 2 === 0
    const base = externo ? raio * JITTER[i / 2] : raio * 0.4
    const angulo = ((giro + (i * 360) / total) * Math.PI) / 180
    return `${(Math.cos(angulo) * base).toFixed(1)},${(Math.sin(angulo) * base).toFixed(1)}`
  }).join(' ')
}

const ESTRELAS = [
  { x: 330, y: 270, r: 200, giro: -90, tempo: 90, sentido: 1, piscar: 0 },
  { x: 120, y: 360, r: 128, giro: -80, tempo: 70, sentido: -1, piscar: 2.2 },
  { x: 520, y: 128, r: 104, giro: -100, tempo: 60, sentido: 1, piscar: 4.1 },
]

export default function MiraStars() {
  const drawing = useRef(null)
  useEffect(() => {
    const element = drawing.current
    let inView = true
    function update() {
      element.toggleAttribute('data-inactive', !inView || document.hidden)
    }
    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting
            update()
          })
        : null
    observer?.observe(element)
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      observer?.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return (
    <div className="hero-stamp mira-stars" aria-hidden="true" ref={drawing}>
      {ESTRELAS.map((e) => {
        const lado = e.r * FOLGA
        const caixa = {
          left: `${((e.x - lado) / LARGURA) * 100}%`,
          top: `${((e.y - lado) / ALTURA) * 100}%`,
          width: `${((lado * 2) / LARGURA) * 100}%`,
        }
        const vista = `${-lado} ${-lado} ${lado * 2} ${lado * 2}`
        return (
          <div className="mira-star-box" key={e.x} style={caixa}>
            <svg
              className="mira-star"
              viewBox={vista}
              focusable="false"
              style={{
                animationDuration: `${e.tempo}s`,
                animationDirection: e.sentido > 0 ? 'normal' : 'reverse',
              }}
            >
              <polygon points={pontos(e.r, e.giro)} />
            </svg>
            <svg
              className="mira-eye"
              viewBox={vista}
              focusable="false"
              style={{ animationDelay: `${e.piscar}s` }}
            >
              <g transform={`scale(${e.r / 100})`}>
                <path
                  className="mira-almond"
                  d="M-46 0C-22 -32 22 -32 46 0C22 32 -22 32 -46 0Z"
                />
                <circle className="mira-pupil" r="13" />
              </g>
            </svg>
          </div>
        )
      })}
    </div>
  )
}

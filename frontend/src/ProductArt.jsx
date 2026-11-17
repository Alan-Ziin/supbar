import { useState } from 'react'
import './product-photo.css'

export default function ProductArt({ item, large = false }) {
  const [falhou, setFalhou] = useState(null)
  if (
    item.imagem_url?.startsWith('https://res.cloudinary.com/') &&
    falhou !== item.imagem_url
  ) {
    return (
      <img
        className={`product-art product-photo${large ? ' product-art-large' : ''}`}
        src={item.imagem_url}
        alt={`Foto de ${item.nome}`}
        loading={large ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setFalhou(item.imagem_url)}
      />
    )
  }
  const nome = String(item.nome).toLowerCase()
  const combo = /combo/i.test(item.tipo || '')
  const agua = /[aá]gua/.test(nome)
  const lata = /energ|cerveja|refri|lata/.test(nome)
  return (
    <svg
      className={`product-art${large ? ' product-art-large' : ''}`}
      viewBox="0 0 140 140"
      fill="none"
      aria-hidden="true"
    >
      <ellipse cx="70" cy="122" rx="37" ry="6" fill="#171717" opacity=".07" />
      {combo ? (
        <>
          <g transform="rotate(-12 47 77)">
            <rect x="28" y="35" width="31" height="84" rx="9" fill="#242424" />
            <path d="M32 51h23v45H32z" fill="#deded8" />
            <path d="M37 59h12m-10 5h8" stroke="#484844" strokeWidth="2" />
            <path d="M34 39h18M34 113h18" stroke="#aaa" />
          </g>
          <g transform="rotate(10 89 74)">
            <rect
              x="75"
              y="31"
              width="32"
              height="88"
              rx="9"
              fill="#e4e5df"
              stroke="#a8aaa4"
            />
            <path d="M79 49h24v50H79z" fill="#343532" />
            <path d="M84 65h14m-12 5h10" stroke="#eee" strokeWidth="2" />
          </g>
        </>
      ) : lata ? (
        <>
          <rect
            x="48"
            y="24"
            width="44"
            height="96"
            rx="12"
            fill="#d8dad4"
            stroke="#aeb1aa"
          />
          <path d="M48 40h44v61H48z" fill="#343a34" />
          <path d="M56 56h28m-24 6h20" stroke="#e2e5dc" strokeWidth="2" />
          <path d="m71 71-9 14h8l-2 13 12-18h-9l0-9Z" fill="#d8dbd0" />
          <ellipse cx="70" cy="29" rx="17" ry="3" fill="#afb3aa" />
          <path d="M63 28h11" stroke="#575c54" strokeWidth="2" />
          <path d="M55 113h30" stroke="#a4a89f" />
        </>
      ) : agua ? (
        <>
          <path
            d="M60 26h20v16l11 17v51c0 13-42 13-42 0V59l11-17V26Z"
            fill="#eef2ef"
            stroke="#b2bdb7"
            strokeWidth="1.3"
          />
          <rect x="58" y="21" width="24" height="12" rx="3" fill="#969f97" />
          <path d="M50 69h40v26H50z" fill="#d9dfd9" />
          <path d="M58 78h24m-20 5h16" stroke="#7c877d" strokeWidth="2" />
          <path d="M54 103h32m-32 6h32M54 59h32" stroke="#c7d1c9" />
          <path d="M56 45v19" stroke="white" strokeWidth="3" />
        </>
      ) : (
        <>
          <path
            d="M61 25h18v20c0 9 14 13 14 25v41c0 13-46 13-46 0V70c0-12 14-16 14-25V25Z"
            fill="#d9ddd6"
            stroke="#a3aba0"
          />
          <rect x="59" y="20" width="22" height="13" rx="3" fill="#343d32" />
          <path d="M48 71h44v32H48z" fill="#f2f1e9" />
          <path
            d="M58 80h24m-19 5h14m-16 8h18"
            stroke="#8b9385"
            strokeWidth="2"
          />
          <path d="M54 60v8" stroke="#f9fff7" strokeWidth="3" />
        </>
      )}
    </svg>
  )
}

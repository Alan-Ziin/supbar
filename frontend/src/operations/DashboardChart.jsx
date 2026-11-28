import { useEffect, useState } from "react";
import {
  dataHora,
  hora,
  moeda,
  moedaCurta,
  passoLimpo,
} from "./dashboardFormat";

const CONSULTA_COMPACTA = "(max-width: 600px)";

// Telas estreitas usam um desenho próprio (e não só uma versão encolhida),
// para que os rótulos do SVG continuem legíveis.
function useTelaCompacta() {
  const [compacta, setCompacta] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia(CONSULTA_COMPACTA).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(CONSULTA_COMPACTA);
    const atualizar = () => setCompacta(media.matches);
    atualizar();
    media.addEventListener("change", atualizar);
    return () => media.removeEventListener("change", atualizar);
  }, []);
  return compacta;
}

export default function Grafico({ pontos }) {
  const compacta = useTelaCompacta();
  const [ativo, setAtivo] = useState(null);

  const medidas = compacta
    ? { w: 360, h: 240, esq: 52, dir: 8 }
    : { w: 760, h: 260, esq: 66, dir: 12 };
  const topo = 12;
  const rodape = 30;
  const alturaUtil = medidas.h - topo - rodape;
  const larguraUtil = medidas.w - medidas.esq - medidas.dir;

  const totais = pontos.map((p) => Number(p.total));
  const maior = Math.max(...totais, 1);
  const passo = passoLimpo(maior / 4);
  const divisoes = Math.max(1, Math.ceil(maior / passo - 1e-9));
  const teto = passo * divisoes;
  const casas = passo < 1 ? 2 : 0;
  const pico = totais.indexOf(Math.max(...totais));
  const foco = ativo ?? pico;
  const destaque = pontos[foco];

  const fatia = larguraUtil / pontos.length;
  const larguraBarra = Math.max(2, fatia * 0.7);
  const baseY = topo + alturaUtil;

  const multidia =
    new Date(pontos.at(-1).fim_em) - new Date(pontos[0].inicio_em) > 86400000;
  const maxRotulos = compacta ? (multidia ? 3 : 4) : 7;
  const cadaN = Math.ceil(pontos.length / maxRotulos);
  const rotulo = (p) =>
    multidia
      ? new Date(p.inicio_em).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : hora(p.inicio_em);

  const ehPico = foco === pico;

  return (
    <div className="dash-chart">
      <p className="dash-chart-readout">
        <span className={`dash-chart-tag${ehPico ? " is-pico" : ""}`}>
          {ehPico ? "Pico de vendas" : "Intervalo selecionado"}
        </span>
        <strong>{moeda(destaque.total)}</strong>
        <span>
          {destaque.pedidos} pedidos · {dataHora(destaque.inicio_em)} –{" "}
          {hora(destaque.fim_em)}
        </span>
      </p>
      <svg
        viewBox={`0 0 ${medidas.w} ${medidas.h}`}
        role="img"
        aria-label="Evolução das vendas confirmadas ao longo da festa"
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setAtivo(null);
        }}
      >
        <title>
          Vendas por intervalo. Os valores completos estão na tabela abaixo.
        </title>
        {Array.from({ length: divisoes + 1 }, (_, i) => {
          const y = baseY - ((i * passo) / teto) * alturaUtil;
          return (
            <g key={i}>
              <line
                x1={medidas.esq}
                x2={medidas.w - medidas.dir}
                y1={y}
                y2={y}
                className={i === 0 ? "dash-axis" : "dash-grid"}
              />
              <text
                x={medidas.esq - 8}
                y={y + 4}
                textAnchor="end"
                className="dash-tick"
              >
                {moedaCurta(i * passo, casas)}
              </text>
            </g>
          );
        })}
        {pontos.map((p, i) => {
          const altura =
            totais[i] > 0 ? Math.max(2, (totais[i] / teto) * alturaUtil) : 0;
          const x = medidas.esq + i * fatia + (fatia - larguraBarra) / 2;
          const centro = medidas.esq + i * fatia + fatia / 2;
          return (
            <g key={p.inicio_em}>
              <rect
                x={x}
                y={baseY - altura}
                width={larguraBarra}
                height={altura}
                rx={Math.min(2, larguraBarra / 2)}
                className={`dash-bar${i === pico ? " is-pico" : ""}${
                  i === foco ? " is-foco" : ""
                }`}
              />
              <rect
                x={medidas.esq + i * fatia}
                y={topo}
                width={fatia}
                height={alturaUtil}
                fill="transparent"
                onPointerEnter={() => setAtivo(i)}
                onPointerDown={(e) => {
                  if (e.pointerType !== "mouse") setAtivo(i);
                }}
              />
              {i % cadaN === 0 && (
                <text
                  x={centro}
                  y={medidas.h - 8}
                  textAnchor={centro > medidas.w - 40 ? "end" : "middle"}
                  className="dash-tick"
                >
                  {rotulo(p)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <details>
        <summary>Ver vendas por horário</summary>
        <div className="dash-table-wrap">
          <table>
            <caption>Valores de cada intervalo</caption>
            <thead>
              <tr>
                <th>Período</th>
                <th>Pedidos</th>
                <th>Vendas</th>
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.inicio_em}>
                  <td>
                    {dataHora(p.inicio_em)} — {hora(p.fim_em)}
                  </td>
                  <td>{p.pedidos}</td>
                  <td>{moeda(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

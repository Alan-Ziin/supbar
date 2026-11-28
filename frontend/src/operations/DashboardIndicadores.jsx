import Icon from "../Icon";
import Grafico from "./DashboardChart";
import {
  dataHora,
  decimal,
  duracao,
  meios,
  moeda,
  percentual,
} from "./dashboardFormat";

// Cada meio de pagamento tem forma + cor + texto: a cor nunca é o único sinal.
const CORES_PAGAMENTO = ["#1f1efe", "#6d6dff", "#b4b4ff", "#d6d6ee"];

export default function Indicadores({ report }) {
  const r = report.resumo;
  const festa = report.festa;
  const fim = festa.fim_em || report.servidor_agora;
  const horas = (new Date(fim) - new Date(festa.inicio_em)) / 3600000;
  const medida = horas >= 0.5 && r.pedidos_pagos > 0;
  const retirados = percentual(r.pedidos_retirados, r.pedidos_pagos);
  const maiorQuantidade = Math.max(
    ...report.produtos.map((p) => p.quantidade),
    1,
  );
  const totalPagamentos = report.pagamentos.reduce(
    (soma, p) => soma + Number(p.total),
    0,
  );

  const metricas = [
    {
      label: "Pedidos pagos",
      icon: "receipt",
      valor: r.pedidos_pagos,
      nota: medida ? `${decimal(r.pedidos_pagos / horas)} por hora` : null,
    },
    {
      label: "Ticket médio",
      icon: "card",
      valor: moeda(r.ticket_medio),
      nota: "Valor médio por pedido",
    },
    {
      label: "Itens vendidos",
      icon: "bag",
      valor: r.unidades_vendidas,
      nota: r.pedidos_pagos
        ? `${decimal(r.unidades_vendidas / r.pedidos_pagos)} por pedido`
        : null,
    },
  ];

  return (
    <>
      <div className="dash-metrics" aria-label="Indicadores da festa">
        <article className="dash-revenue">
          <div className="dash-revenue-head">
            <span>Vendas confirmadas</span>
            <span className="dash-chip">
              <Icon name="clock" size={16} />
              {duracao(festa.inicio_em, fim)}
              {festa.estado === "em_andamento" ? " de festa" : " de duração"}
            </span>
          </div>
          <strong>{moeda(r.vendas_brutas)}</strong>
          <p>Valor bruto, antes de taxas e custos.</p>
          {medida && (
            <p className="dash-revenue-fact">
              Média de {moeda(Number(r.vendas_brutas) / horas)} por hora
            </p>
          )}
        </article>
        {metricas.map(({ label, icon, valor, nota }) => (
          <article className="ops-card dash-metric" key={label}>
            <span className="dash-metric-label">
              <Icon name={icon} size={18} /> {label}
            </span>
            <strong>{valor}</strong>
            {nota && <small>{nota}</small>}
          </article>
        ))}
      </div>
      <section className="dash-pickups" aria-label="Retiradas">
        <div className="dash-pickups-row">
          <span className="dash-pill is-warn">
            <Icon name="clock" size={18} />
            <span>
              <strong>{r.aguardando_retirada}</strong> pedidos pagos aguardando
              retirada
            </span>
          </span>
          <span className="dash-pill is-ok">
            <Icon name="check" size={18} />
            <span>
              <strong>{r.pedidos_retirados}</strong> pedidos retirados
            </span>
          </span>
        </div>
        {r.pedidos_pagos > 0 && (
          <>
            <div
              className="dash-progress"
              role="progressbar"
              aria-label="Pedidos pagos já retirados"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={retirados}
            >
              <span style={{ width: `${retirados}%` }} />
            </div>
            <small>{retirados}% dos pedidos pagos já foram retirados.</small>
          </>
        )}
      </section>
      <section className="ops-card dash-evolution">
        <div className="ops-card-heading">
          <div>
            <span className="ops-eyebrow">O RITMO DAS VENDAS</span>
            <h3>Ao longo da festa.</h3>
          </div>
          <span className="dash-caption">
            Passe o dedo ou o mouse nas barras
          </span>
        </div>
        {r.pedidos_pagos ? (
          <Grafico pontos={report.por_horario} />
        ) : (
          <p className="dash-no-sales">
            Nenhum pagamento confirmado neste período. As vendas aparecem aqui
            assim que forem confirmadas.
          </p>
        )}
      </section>
      <div className="dash-breakdown">
        <section className="ops-card">
          <span className="ops-eyebrow">MAIS PEDIDOS</span>
          <h3>Itens mais vendidos.</h3>
          {report.produtos.length ? (
            <div className="dash-table-wrap">
              <table>
                <caption>Até dez produtos, por unidades vendidas</caption>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Unidades</th>
                    <th>Vendas</th>
                  </tr>
                </thead>
                <tbody>
                  {report.produtos.map((p, i) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <span className="dash-product">
                          <span className="dash-rank" aria-hidden="true">
                            {i + 1}
                          </span>
                          <span>{p.nome}</span>
                        </span>
                        <span className="dash-databar" aria-hidden="true">
                          <i
                            style={{
                              width: `${percentual(p.quantidade, maiorQuantidade)}%`,
                            }}
                          />
                        </span>
                      </th>
                      <td>{p.quantidade}</td>
                      <td>
                        {moeda(p.total)}
                        <small>
                          {percentual(p.total, r.vendas_brutas)}% do total
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Ainda sem itens vendidos.</p>
          )}
        </section>
        <section className="ops-card">
          <span className="ops-eyebrow">PAGAMENTOS</span>
          <h3>Como foi pago.</h3>
          {report.pagamentos.length > 0 && (
            <div
              className="dash-split"
              role="img"
              aria-label={report.pagamentos
                .map(
                  (p) =>
                    `${meios[p.metodo] || "Outro meio"} ${percentual(p.total, totalPagamentos)}%`,
                )
                .join(", ")}
            >
              {report.pagamentos.map((p, i) => (
                <span
                  key={p.metodo}
                  style={{
                    flexGrow: Number(p.total),
                    background: CORES_PAGAMENTO[i % CORES_PAGAMENTO.length],
                  }}
                />
              ))}
            </div>
          )}
          <ul className="dash-payment-list">
            {report.pagamentos.map((p, i) => (
              <li key={p.metodo}>
                <i
                  className="dash-swatch"
                  aria-hidden="true"
                  style={{
                    background: CORES_PAGAMENTO[i % CORES_PAGAMENTO.length],
                  }}
                />
                <span>
                  {meios[p.metodo] || "Outro meio"}
                  <small>{p.pedidos} pedidos</small>
                </span>
                <span className="dash-pay-value">
                  <strong>{moeda(p.total)}</strong>
                  <small>{percentual(p.total, totalPagamentos)}%</small>
                </span>
              </li>
            ))}
          </ul>
          {!report.pagamentos.length && (
            <p>Ainda sem pagamentos confirmados.</p>
          )}
        </section>
      </div>
      <details className="dash-notes">
        <summary>Como os valores são contados</summary>
        <p>
          Vendas são contadas pelo horário de confirmação do pagamento,
          incluindo pedidos ainda não retirados. Os preços vêm do pedido; os
          nomes dos produtos são os do cadastro atual.
        </p>
        <p>
          Atualização automática a cada 15 segundos com esta aba visível. Última
          consulta: {dataHora(report.servidor_agora)}.
        </p>
      </details>
    </>
  );
}

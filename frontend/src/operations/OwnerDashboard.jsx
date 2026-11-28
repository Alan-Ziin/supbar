import { useEffect, useRef, useState } from "react";
import { API_URL } from "../api";
import Dialog from "../Dialog";
import Icon from "../Icon";
import Indicadores from "./DashboardIndicadores";
import OperationNotice from "./OperationNotice";
import { dataCurta, dataHora, estados, hora } from "./dashboardFormat";
import "./dashboard.css";

function dataLocal(value) {
  const data = new Date(value);
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function FestaDialog({ action, onClose, onSave, busy }) {
  const festa = action.festa;
  const [nome, setNome] = useState(festa?.nome || "");
  const [modo, setModo] = useState(festa ? "data" : "agora");
  const [inicio, setInicio] = useState(festa ? dataLocal(festa.inicio_em) : "");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const frozenBody = useRef(null);
  const kind = action.kind;
  const title = {
    create: "Nova festa",
    edit: "Editar agendamento",
    finish: "Encerrar festa",
    cancel: "Cancelar agendamento",
  }[kind];
  async function submit(event) {
    event.preventDefault();
    let body = frozenBody.current;
    if (!body) {
      body =
        kind === "create" || kind === "edit"
          ? {
              nome: nome.trim(),
              inicio_em:
                modo === "agora" ? null : new Date(inicio).toISOString(),
              ...(kind === "create"
                ? { id: action.id }
                : { versao: festa.versao }),
            }
          : undefined;
    }
    setError("");
    try {
      await onSave(action, body);
    } catch (failure) {
      setError(failure.message);
      if (!failure.status || failure.status >= 500) {
        frozenBody.current = body;
        setUncertain(true);
      }
    }
  }
  return (
    <Dialog
      title={title}
      className="staff-dialog dash-dialog"
      onClose={() => !busy && onClose()}
      closeDisabled={busy}
    >
      <h2>{title}.</h2>
      <form onSubmit={submit}>
        {kind === "create" || kind === "edit" ? (
          <>
            <fieldset disabled={busy || uncertain}>
              <label>
                Nome da festa
                <input
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Ex.: Festa de sábado"
                />
              </label>
              {kind === "create" && (
                <div
                  className="dash-start-options"
                  role="group"
                  aria-label="Quando começar a contar"
                >
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    aria-pressed={modo === "agora"}
                    onClick={() => setModo("agora")}
                  >
                    Começar agora
                  </button>
                  <button
                    className="ops-button ops-button-outline"
                    type="button"
                    aria-pressed={modo === "data"}
                    onClick={() => setModo("data")}
                  >
                    Escolher data
                  </button>
                </div>
              )}
              {modo === "data" && (
                <label>
                  Data e hora de início
                  <input
                    type="datetime-local"
                    value={inicio}
                    onChange={(e) => setInicio(e.target.value)}
                    required
                  />
                </label>
              )}
            </fieldset>
            <p>
              Os horários usam o fuso deste aparelho. Uma data passada inclui os
              pagamentos confirmados desde aquele momento. Uma data futura
              agenda o início automático.
            </p>
          </>
        ) : (
          <>
            <p className="dash-event-name">{festa.nome}</p>
            <p>
              {kind === "finish"
                ? "A contagem desta festa termina agora e fica no histórico. Pagamentos confirmados depois do encerramento não entram neste período. Os pedidos e as retiradas continuam funcionando."
                : "O agendamento ficará cancelado no histórico, sem iniciar a contagem. Os pedidos e pagamentos continuam funcionando."}
            </p>
          </>
        )}
        {error && <OperationNotice variant="error" title={error} />}
        {uncertain && (
          <p>
            Os dados desta tentativa foram mantidos. Ao tentar novamente, a
            mesma identificação será usada para conferir ou concluir a operação.
          </p>
        )}
        <div className="staff-dialog-actions">
          <button
            className="ops-button ops-button-outline"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Voltar
          </button>
          <button
            className="ops-button ops-button-primary"
            disabled={
              busy || ((kind === "create" || kind === "edit") && !nome.trim())
            }
          >
            {busy
              ? "Conferindo…"
              : uncertain
                ? "Conferir e tentar novamente"
                : {
                    create:
                      modo === "agora" ? "Iniciar festa" : "Salvar período",
                    edit: "Salvar agendamento",
                    finish: "Confirmar encerramento",
                    cancel: "Confirmar cancelamento",
                  }[kind]}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function OwnerDashboard({ request, onBusyChange = () => {} }) {
  const [list, setList] = useState(null);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [report, setReport] = useState(null);
  const [version, setVersion] = useState(0);
  const [listError, setListError] = useState("");
  const [reportError, setReportError] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request(`${API_URL}/dono/festas?pagina=${page}&limite=20`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data.festas))
          throw new Error("Não foi possível conferir o histórico de festas.");
        setList(data);
        setListError("");
        setSelected(
          (current) =>
            current ||
            (page === 1 ? data.aberta?.id : null) ||
            data.festas[0]?.id ||
            null,
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setListError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingList(false);
      });
    return () => controller.abort();
  }, [request, page, version]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    let inFlight = false;
    async function load() {
      if (inFlight) return;
      inFlight = true;
      try {
        const data = await request(
          `${API_URL}/dono/festas/${selected}/dashboard`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          if (data.festa?.id !== selected)
            throw new Error(
              "Não foi possível conferir os indicadores desta festa.",
            );
          setReport(data);
          setReportError("");
          setList((previous) =>
            previous
              ? {
                  ...previous,
                  festas: previous.festas.map((f) =>
                    f.id === selected ? data.festa : f,
                  ),
                  aberta:
                    previous.aberta?.id === selected
                      ? ["agendada", "em_andamento"].includes(data.festa.estado)
                        ? data.festa
                        : null
                      : previous.aberta,
                }
              : previous,
          );
        }
      } catch (error) {
        if (!controller.signal.aborted) setReportError(error.message);
      } finally {
        inFlight = false;
      }
    }
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15000);
    function visible() {
      if (document.visibilityState === "visible") load();
    }
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [selected, request, version]);

  function refresh() {
    setLoadingList(true);
    setVersion((n) => n + 1);
  }

  function changePage(delta) {
    setLoadingList(true);
    setPage((n) => n + delta);
    setSelected(null);
    setReportError("");
  }

  async function save(operation, body) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    onBusyChange(true);
    const id = operation.festa?.id || operation.id;
    const suffix = {
      edit: "/editar",
      finish: "/encerrar",
      cancel: "/cancelar",
    }[operation.kind];
    let data;
    try {
      try {
        data = await request(
          `${API_URL}/dono/festas${operation.kind === "create" ? "" : `/${id}${suffix}`}`,
          { method: "POST", ...(body && { body }) },
        );
      } catch (error) {
        // Resposta perdida: só consulta. A criação usa UUID estável; encerramento
        // e cancelamento também são idempotentes no servidor.
        if (error.status && error.status < 500) throw error;
        try {
          const check = await request(`${API_URL}/dono/festas/${id}/dashboard`);
          const festa = check.festa;
          const done =
            operation.kind === "create" ||
            (operation.kind === "finish" && festa.estado === "encerrada") ||
            (operation.kind === "cancel" && festa.estado === "cancelada") ||
            (operation.kind === "edit" &&
              festa.versao === body.versao + 1 &&
              festa.nome === body.nome &&
              new Date(festa.inicio_em).getTime() ===
                new Date(body.inicio_em).getTime());
          if (!done) throw error;
          data = festa;
        } catch {
          throw error;
        }
      }
      if (data?.id !== id)
        throw new Error(
          "A resposta não confirmou a festa. Atualize o painel para conferir.",
        );
      if (!mounted.current) return;
      setAction(null);
      setSelected(data.id);
      setReport(null);
      setPage(1);
      refresh();
      setNotice(
        {
          create: "Festa salva. O período foi definido.",
          edit: "Agendamento atualizado.",
          finish: "Festa encerrada. O resumo continua no histórico.",
          cancel: "Agendamento cancelado.",
        }[operation.kind],
      );
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
      onBusyChange(false);
    }
  }

  const current = report?.festa.id === selected ? report : null;
  const festa = current?.festa;
  return (
    <section className="owner-dashboard" aria-labelledby="dashboard-titulo">
      <div className="ops-card-heading">
        <div>
          <span className="ops-eyebrow">CADA FESTA CONTA</span>
          <h2 id="dashboard-titulo">Vendas da festa.</h2>
          <p>Escolha o período. Acompanhe os resultados.</p>
          {list?.aberta && !loadingList && (
            <p className="dash-hint">
              Para criar outra festa, encerre a atual ou cancele o agendamento.
            </p>
          )}
        </div>
        <button
          className="ops-button ops-button-primary"
          disabled={busy || loadingList || Boolean(list?.aberta)}
          onClick={() => {
            setNotice("");
            setAction({ kind: "create", id: crypto.randomUUID() });
          }}
        >
          <Icon name="plus" size={18} /> Nova festa
        </button>
      </div>
      {notice && <OperationNotice variant="success" title={notice} />}
      {listError && (
        <OperationNotice
          variant="error"
          title="Não foi possível atualizar o histórico."
        >
          {listError}
          <button
            className="ops-button ops-button-outline"
            disabled={busy}
            onClick={refresh}
          >
            Tentar novamente
          </button>
        </OperationNotice>
      )}
      {loadingList && !list && (
        <OperationNotice variant="loading" title="Carregando suas festas…" />
      )}
      {list && !list.total && !loadingList && (
        <div className="dash-welcome ops-card">
          <Icon name="calendar" size={40} />
          <h3>Cada festa, sua história.</h3>
          <p>
            Inicie a contagem agora ou escolha uma data e hora. Os indicadores
            só aparecem quando o período começar.
          </p>
          <span>As festas anteriores continuam no histórico.</span>
        </div>
      )}
      {list?.total > 0 && (
        <div className="dash-layout">
          <aside
            className="ops-card dash-history"
            aria-labelledby="dash-history-title"
          >
            <span className="ops-eyebrow">SEUS PERÍODOS</span>
            <h3 id="dash-history-title">Histórico de festas.</h3>
            <ul>
              {list.festas.map((f) => (
                <li key={f.id}>
                  <button
                    disabled={busy}
                    aria-pressed={selected === f.id}
                    onClick={() => {
                      setSelected(f.id);
                      setReportError("");
                      setNotice("");
                    }}
                  >
                    <span
                      className={`dash-dot is-${f.estado}`}
                      aria-hidden="true"
                    />
                    <strong>{f.nome}</strong>
                    <span>
                      {estados[f.estado]} ·{" "}
                      <time
                        dateTime={f.inicio_em}
                        title={dataHora(f.inicio_em)}
                      >
                        {dataCurta(f.inicio_em)}
                      </time>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {(page > 1 || list.tem_proxima) && (
              <div className="dash-pagination">
                <button
                  className="ops-button ops-button-outline"
                  disabled={busy || loadingList || page === 1}
                  onClick={() => changePage(-1)}
                >
                  Anterior
                </button>
                <button
                  className="ops-button ops-button-outline"
                  disabled={busy || loadingList || !list.tem_proxima}
                  onClick={() => changePage(1)}
                >
                  Próxima
                </button>
              </div>
            )}
            <p>
              Página {page} · {list.total} festas
            </p>
          </aside>
          <div className="dash-content" aria-busy={!current && !reportError}>
            {reportError && (
              <OperationNotice
                variant="warning"
                title="Não foi possível atualizar os indicadores."
              >
                {reportError}
                {current && " Os valores abaixo são da última consulta."}
                <button
                  className="ops-button ops-button-outline"
                  disabled={busy}
                  onClick={refresh}
                >
                  Atualizar painel
                </button>
              </OperationNotice>
            )}
            {!current && !reportError && (
              <OperationNotice
                variant="loading"
                title="Conferindo os indicadores…"
              />
            )}
            {current && (
              <>
                <header className="dash-period">
                  <div>
                    <div className="dash-period-meta">
                      <span className={`dash-status is-${festa.estado}`}>
                        {estados[festa.estado]}
                      </span>
                      <span
                        className={`dash-live${
                          festa.estado === "em_andamento" ? " is-live" : ""
                        }`}
                        title="Atualização automática a cada 15 segundos com esta aba visível."
                      >
                        {festa.estado === "em_andamento" && (
                          <>
                            <span
                              className="dash-live-dot"
                              aria-hidden="true"
                            />
                            <strong>Ao vivo</strong> ·{" "}
                          </>
                        )}
                        atualizado às {hora(current.servidor_agora)}
                      </span>
                    </div>
                    <h3>{festa.nome}</h3>
                    <p>
                      Início: {dataHora(festa.inicio_em)}
                      {festa.fim_em && ` até ${dataHora(festa.fim_em)}`}
                    </p>
                  </div>
                  <div className="dash-period-actions">
                    <button
                      className="ops-button ops-button-outline"
                      disabled={busy}
                      onClick={refresh}
                    >
                      <Icon name="refresh" size={18} /> Atualizar
                    </button>
                    {festa.estado === "em_andamento" && (
                      <button
                        className="ops-button ops-button-outline"
                        disabled={busy}
                        onClick={() => setAction({ kind: "finish", festa })}
                      >
                        Encerrar festa
                      </button>
                    )}
                    {festa.estado === "agendada" && (
                      <>
                        <button
                          className="ops-button ops-button-outline"
                          disabled={busy}
                          onClick={() => setAction({ kind: "edit", festa })}
                        >
                          Editar agendamento
                        </button>
                        <button
                          className="ops-button ops-button-outline"
                          disabled={busy}
                          onClick={() => setAction({ kind: "cancel", festa })}
                        >
                          Cancelar agendamento
                        </button>
                      </>
                    )}
                  </div>
                </header>
                {current.resumo ? (
                  <Indicadores report={current} />
                ) : (
                  <div className="dash-welcome ops-card">
                    <Icon name="calendar" size={36} />
                    <h3>
                      {festa.estado === "cancelada"
                        ? "Agendamento cancelado."
                        : "Tudo pronto para começar."}
                    </h3>
                    <p>
                      {festa.estado === "cancelada"
                        ? "Nenhum período de vendas é atribuído a este agendamento."
                        : `A contagem começa em ${dataHora(festa.inicio_em)}. Os indicadores serão liberados automaticamente, sem precisar manter esta página aberta.`}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {action && (
        <FestaDialog
          key={action.id || action.kind + action.festa.id}
          action={action}
          busy={busy}
          onClose={() => setAction(null)}
          onSave={save}
        />
      )}
    </section>
  );
}

import { useEffect, useRef, useState } from 'react'
import { Scanner } from '@yudiel/react-qr-scanner'
import { API_URL } from './api'
import { fetchJson } from './http'
import Icon from './Icon'
import OperationsLayout from './operations/OperationsLayout'
import OperationNotice from './operations/OperationNotice'
import KeyAccess from './operations/KeyAccess'
import { cameraHelp } from './operations/cameraHelp'

function OrderItems({ pedido }) {
  return (
    <ul className="ops-order-items" aria-label="Itens do pedido">
      {pedido.itens.map((item, index) => (
        <li key={index}>
          <span>{item.quantidade}x</span> <strong>{item.nome}</strong>
        </li>
      ))}
    </ul>
  )
}

function PickupGuide() {
  return (
    <aside className="ops-pickup-guide" aria-label="Como retirar um pedido">
      <span className="ops-eyebrow">DO QR AO BALCÃO</span>
      <h2>
        Uma leitura.
        <br />
        Próxima rodada.
      </h2>
      <ol>
        <li>
          <span>01</span>
          <div>
            <strong>Leia o QR</strong>
            <p>
              Peça o QR de retirada em Meus pedidos. O código Pix é usado apenas
              para pagar.
            </p>
          </div>
        </li>
        <li>
          <span>02</span>
          <div>
            <strong>Confira os itens</strong>
            <p>
              Separe as quantidades e confirme o número do pedido com a pessoa.
            </p>
          </div>
        </li>
        <li>
          <span>03</span>
          <div>
            <strong>Confirme a entrega</strong>
            <p>
              Registre a retirada uma única vez, quando todos os itens estiverem
              prontos.
            </p>
          </div>
        </li>
      </ol>
    </aside>
  )
}

export default function Bar({ api, onLogout }) {
  const [chave, setChave] = useState(sessionStorage.getItem('chave_bar') || '')
  const [digitada, setDigitada] = useState('')
  const [erroLogin, setErroLogin] = useState('')
  const [entrando, setEntrando] = useState(false)
  const entering = useRef(false)
  const [erroCamera, setErroCamera] = useState(null)
  const [cameraAttempt, setCameraAttempt] = useState(0)
  const [pedido, setPedido] = useState(null)
  const [codigoLido, setCodigoLido] = useState('')
  const [aviso, setAviso] = useState(null)
  const [consultando, setConsultando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [retirando, setRetirando] = useState(false)
  const [concluido, setConcluido] = useState(false)
  const pending = useRef(false)
  const result = useRef(null)
  const confirmation = useRef(null)

  useEffect(() => {
    if (aviso || concluido || pedido) result.current?.focus()
  }, [aviso, concluido, pedido])
  useEffect(() => {
    if (confirmando) confirmation.current?.focus()
  }, [confirmando])

  function consultar(caminho, opcoes = {}) {
    if (api) return api.request(caminho, opcoes)
    return fetchJson(`${API_URL}${caminho}`, {
      ...opcoes,
      headers: { 'X-API-Key': chave },
      cache: 'no-store',
    })
  }

  async function entrar(evento) {
    evento.preventDefault()
    if (entering.current) return
    entering.current = true
    setEntrando(true)
    setErroLogin('')
    try {
      await fetchJson(`${API_URL}/bar/verificar`, {
        headers: { 'X-API-Key': digitada },
      })
      sessionStorage.setItem('chave_bar', digitada)
      setChave(digitada)
      setDigitada('')
    } catch (falha) {
      setErroLogin(
        falha.status === 401 || falha.status === 403
          ? 'Chave inválida.'
          : 'Não foi possível entrar. Confira sua conexão e tente novamente.'
      )
    } finally {
      entering.current = false
      setEntrando(false)
    }
  }

  function limparLeitura() {
    setPedido(null)
    setCodigoLido('')
    setAviso(null)
    setErroCamera(null)
    setConfirmando(false)
    setConcluido(false)
  }
  function sair() {
    if (api) {
      onLogout()
      return
    }
    sessionStorage.removeItem('chave_bar')
    setChave('')
    limparLeitura()
  }
  function falhaRetirada(falha, confirmacao = false) {
    if (falha.status === 401 || (!api && falha.status === 403)) {
      if (!api) sair()
      return
    }
    setPedido(null)
    if (falha.status === 404)
      setAviso({
        kind: 'invalid',
        title: 'QR inválido.',
        detail:
          'Peça à pessoa para abrir o QR de retirada em Meus pedidos. Aproxime o código inteiro da câmera e faça uma nova leitura.',
      })
    else if (falha.status === 409)
      setAviso({
        kind: 'collected',
        title: 'Esse pedido já foi retirado.',
        detail:
          'A retirada já está registrada. Confira o número do pedido com a pessoa antes de seguir para a próxima leitura.',
      })
    else
      setAviso({
        kind: 'connection',
        title: confirmacao
          ? 'Não foi possível confirmar a retirada.'
          : 'Não foi possível consultar o pedido.',
        detail: confirmacao
          ? 'A confirmação pode ter sido recebida. Confira sua conexão e consulte o pedido novamente antes de tentar outra retirada.'
          : 'Confira sua conexão e tente consultar o pedido novamente. Nenhuma retirada foi confirmada nesta etapa.',
      })
  }

  async function consultarCodigo(codigo) {
    if (pending.current) return
    pending.current = true
    setConsultando(true)
    setCodigoLido(codigo)
    setAviso(null)
    setPedido(null)
    setConfirmando(false)
    setConcluido(false)
    try {
      setPedido(await consultar(`/retirada/${encodeURIComponent(codigo)}`))
    } catch (falha) {
      falhaRetirada(falha)
    } finally {
      pending.current = false
      setConsultando(false)
    }
  }
  function lerCodigo(codigos) {
    if (!codigos.length || pending.current || pedido || aviso) return
    consultarCodigo(codigos[0].rawValue)
  }
  async function confirmarRetirada() {
    if (pending.current) return
    pending.current = true
    setRetirando(true)
    try {
      await consultar(`/retirada/${encodeURIComponent(codigoLido)}`, {
        method: 'POST',
      })
      setConcluido(true)
    } catch (falha) {
      falhaRetirada(falha, true)
    } finally {
      pending.current = false
      setRetirando(false)
      setConfirmando(false)
    }
  }

  const camera = erroCamera ? cameraHelp(erroCamera) : null
  const content =
    !api && !chave ? (
      <KeyAccess
        title="Área do bar"
        intro="Do primeiro QR à última rodada. Seu acesso para fazer a festa fluir."
        label="Chave do bar"
        placeholder="Chave do bar"
        value={digitada}
        onChange={setDigitada}
        onSubmit={entrar}
        busy={entrando}
        error={erroLogin}
      >
        Tem um acesso individual?{' '}
        <a href="/bartender/login">Entrar como bartender.</a>
      </KeyAccess>
    ) : (
      <>
        <div className="ops-page-heading">
          <div>
            <span className="ops-eyebrow">SUPBAR / NO BALCÃO</span>
            <h1>Retirada de pedidos</h1>
            <p>Leia o QR, confira os itens e entregue a próxima rodada.</p>
          </div>
          <span className="ops-edition">EQUIPE EM AÇÃO / 01</span>
        </div>
        <div className="ops-pickup-layout">
          <div>
            {consultando ? (
              <section className="ops-card">
                <OperationNotice
                  variant="loading"
                  title="Consultando pedido..."
                >
                  Aguarde a conferência do QR antes de entregar os itens.
                </OperationNotice>
                <div className="ops-skeleton" aria-hidden="true" />
              </section>
            ) : aviso ? (
              <section
                className={`ops-card ops-result ${aviso.kind === 'collected' ? 'ops-result-collected' : 'ops-result-error'}`}
                role="alert"
                tabIndex={-1}
                ref={result}
              >
                <span className="ops-result-symbol">
                  <Icon
                    name={aviso.kind === 'invalid' ? 'close' : 'info'}
                    size={32}
                  />
                </span>
                <span className="ops-eyebrow">
                  {aviso.kind === 'collected'
                    ? 'RETIRADA JÁ REGISTRADA'
                    : aviso.kind === 'invalid'
                      ? 'CONFIRA O CÓDIGO'
                      : 'CONEXÃO INTERROMPIDA'}
                </span>
                <h2>{aviso.title}</h2>
                <p>{aviso.detail}</p>
                {aviso.kind === 'connection' && (
                  <button
                    className="ops-button ops-button-primary ops-button-wide"
                    onClick={() => consultarCodigo(codigoLido)}
                  >
                    <Icon name="refresh" size={18} /> Consultar pedido novamente
                  </button>
                )}
                <button
                  className={`ops-button ${aviso.kind === 'connection' ? 'ops-button-outline ops-new-scan' : 'ops-button-primary'} ops-button-wide`}
                  onClick={limparLeitura}
                >
                  <Icon name="qr" size={18} /> Ler outro QR
                </button>
              </section>
            ) : pedido && concluido ? (
              <section
                className="ops-card ops-result ops-result-success"
                role="status"
                tabIndex={-1}
                ref={result}
              >
                <span className="ops-result-symbol">
                  <Icon name="check" size={34} />
                </span>
                <span className="ops-eyebrow">
                  ENTREGA CONFIRMADA / PEDIDO #{pedido.id}
                </span>
                <h2>Pedido retirado!</h2>
                <p>
                  Tudo certo com o pedido #{pedido.id}. Pode chamar a próxima
                  pessoa.
                </p>
                <OrderItems pedido={pedido} />
                <button
                  className="ops-button ops-button-outline ops-button-wide"
                  onClick={limparLeitura}
                >
                  <Icon name="qr" size={18} /> Ler outro QR
                </button>
              </section>
            ) : pedido ? (
              <section
                className="ops-card"
                tabIndex={-1}
                ref={result}
                aria-labelledby="pickup-order-title"
              >
                <div className="ops-card-heading">
                  <div>
                    <span className="ops-eyebrow">CONFERÊNCIA NO BALCÃO</span>
                    <h2 className="ops-order-title" id="pickup-order-title">
                      Pedido #{pedido.id}
                    </h2>
                  </div>
                  <span className="ops-order-count">
                    {pedido.itens.reduce(
                      (total, item) => total + item.quantidade,
                      0
                    )}{' '}
                    ITENS
                  </span>
                </div>
                <OrderItems pedido={pedido} />
                {confirmando ? (
                  <div
                    className="ops-confirmation"
                    role="group"
                    aria-label="Confirmar entrega"
                  >
                    <h3>Tudo certo para entregar?</h3>
                    <p>
                      Confirme a retirada do pedido #{pedido.id} somente após
                      separar todos os itens.
                    </p>
                    <div className="ops-confirmation-actions">
                      <button
                        className="ops-button ops-button-primary"
                        ref={confirmation}
                        onClick={confirmarRetirada}
                        disabled={retirando}
                      >
                        <Icon
                          name={retirando ? 'refresh' : 'check'}
                          size={18}
                        />
                        {retirando ? 'Confirmando...' : 'Sim, retirar'}
                      </button>
                      <button
                        className="ops-button ops-button-outline"
                        onClick={() => {
                          setConfirmando(false)
                          requestAnimationFrame(() =>
                            document.getElementById('review-pickup')?.focus()
                          )
                        }}
                        disabled={retirando}
                      >
                        Cancelar
                      </button>
                    </div>
                    {retirando && (
                      <p role="status">
                        Registrando a retirada. Aguarde a confirmação.
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    className="ops-button ops-button-primary ops-button-wide"
                    id="review-pickup"
                    onClick={() => setConfirmando(true)}
                  >
                    <Icon name="check" size={18} /> Confirmar retirada
                  </button>
                )}
                <button
                  className="ops-button ops-button-outline ops-button-wide ops-new-scan"
                  onClick={limparLeitura}
                  disabled={retirando}
                >
                  Ler outro QR
                </button>
              </section>
            ) : (
              <section className="ops-card">
                <div className="ops-card-heading">
                  <div>
                    <span className="ops-eyebrow">PRONTO PARA A LEITURA</span>
                    <h2>Escaneie o QR de retirada.</h2>
                    <p>Aponte a câmera para o código da pessoa.</p>
                  </div>
                  <Icon name="qr" size={28} />
                </div>
                {camera ? (
                  <div className="ops-camera-error" role="alert">
                    <Icon name="camera" size={36} />
                    <h3>{camera.title}</h3>
                    <p>{camera.detail}</p>
                    <button
                      className="ops-button ops-button-primary"
                      onClick={() => {
                        setErroCamera(null)
                        setCameraAttempt((attempt) => attempt + 1)
                      }}
                    >
                      Tentar câmera novamente
                    </button>
                  </div>
                ) : (
                  <div className="ops-camera-frame">
                    <Scanner
                      key={cameraAttempt}
                      onScan={lerCodigo}
                      onError={setErroCamera}
                      constraints={{ facingMode: 'environment' }}
                      formats={['qr_code']}
                      styles={{
                        container: { aspectRatio: '4 / 3' },
                        video: { objectFit: 'cover' },
                      }}
                    />
                  </div>
                )}
                <p className="ops-camera-hint">
                  <Icon name="expand" size={18} /> Peça para ampliar o QR e
                  aumentar o brilho da tela.
                </p>
              </section>
            )}
          </div>
          <PickupGuide />
        </div>
      </>
    )
  return api ? (
    content
  ) : (
    <OperationsLayout
      identity={
        chave
          ? {
              role: 'ATENDIMENTO',
              name: 'Equipe do bar',
              detail: 'Acesso por chave',
            }
          : null
      }
      onLogout={sair}
    >
      {content}
    </OperationsLayout>
  )
}

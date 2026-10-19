import Icon from '../Icon'

export default function SimulationNotice() {
  return (
    <div className="staff-simulation" role="note">
      <Icon name="info" size={18} />
      <div>
        <strong>Prévia com dados simulados</strong>
        <p>
          As alterações valem até recarregar a página. Nenhuma conta ou acesso
          real é alterado.
        </p>
      </div>
      <span>SIMULAÇÃO</span>
    </div>
  )
}

import Icon from '../Icon'

export default function OperationNotice({
  title,
  children,
  variant = 'info',
  id,
  onDismiss,
}) {
  const icons = {
    success: 'check',
    error: 'close',
    warning: 'info',
    loading: 'refresh',
    info: 'info',
  }
  return (
    <div
      id={id}
      className={`ops-notice ops-notice-${variant}`}
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
    >
      <span className="ops-notice-icon">
        <Icon name={icons[variant]} size={21} />
      </span>
      <div>
        <strong>{title}</strong>
        {children && <div className="ops-notice-detail">{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          className="ops-notice-dismiss"
          aria-label="Dispensar aviso"
          onClick={onDismiss}
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  )
}

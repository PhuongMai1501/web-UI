import s from './StatusBar.module.css'

const STATUS_CONFIG = {
  idle:     { color: '#8b949e', label: 'Sẵn sàng', dot: '⚪' },
  queued:   { color: '#8b949e', label: 'Đang chờ trong hàng…', dot: '⏳' },
  assigned: { color: '#58a6ff', label: 'Worker đã nhận…', dot: '🔵' },
  running:  { color: '#58a6ff', label: 'Đang chạy…', dot: '🔵' },
  blocked:  { color: '#f0883e', label: 'Chờ phản hồi', dot: '🟠' },
  done:     { color: '#56d364', label: 'Hoàn thành', dot: '🟢' },
  error:    { color: '#f85149', label: 'Lỗi', dot: '🔴' },
}

export default function StatusBar({ status, stepCount, duration, errorMsg }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.idle

  return (
    <div className={s.bar} style={{ borderColor: cfg.color }}>
      <span className={s.dot}>{cfg.dot}</span>
      <span className={s.label} style={{ color: cfg.color }}>{cfg.label}</span>
      {stepCount > 0 && (
        <span className={s.meta}>{stepCount} steps</span>
      )}
      {duration != null && (
        <span className={s.meta}>{duration}s</span>
      )}
      {status === 'running' && (
        <span className={s.spinner} />
      )}
      {errorMsg && (
        <span className={s.error}>{errorMsg}</span>
      )}
    </div>
  )
}

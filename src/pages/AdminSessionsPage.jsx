import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import s from './AdminSessionsPage.module.css'

const API_BASE = import.meta.env.VITE_API_BASE || ''
const USER_ID = import.meta.env.VITE_USER_ID || ''

const POLL_INTERVAL_MS = 3000
const TERMINAL_STATUSES = new Set(['done', 'failed', 'cancelled', 'timed_out'])

function statusBadgeClass(status) {
  if (status === 'running' || status === 'assigned') return s.badgeRunning
  if (status === 'queued') return s.badgeQueued
  if (status === 'waiting_for_user') return s.badgeWaiting
  if (status === 'done') return s.badgeDone
  if (status === 'failed' || status === 'cancelled' || status === 'timed_out') return s.badgeFailed
  return s.badgeUnknown
}

function relativeTime(iso) {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return '—'
  const diff = Math.max(0, (Date.now() - t) / 1000)
  if (diff < 60) return `${Math.floor(diff)}s trước`
  if (diff < 3600) return `${Math.floor(diff / 60)}m trước`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h trước`
  return new Date(iso).toLocaleString('vi-VN')
}

function shortId(id) {
  if (!id) return ''
  return id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id
}

export default function AdminSessionsPage({ onClose }) {
  const [data, setData] = useState({
    sessions: [],
    total: 0,
    workers_alive: 0,
    workers_busy: 0,
    queue_length: 0,
  })
  const [workers, setWorkers] = useState([])
  const [includeFinished, setIncludeFinished] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastFetchedAt, setLastFetchedAt] = useState(null)
  const [cancellingId, setCancellingId] = useState(null)
  const pollRef = useRef(null)

  const adminToken = useMemo(() => localStorage.getItem('chang_admin_token') || '', [])

  const adminHeaders = useCallback(() => ({
    'X-User-Id': USER_ID,
    'X-Admin-Token': adminToken,
  }), [adminToken])

  const fetchData = useCallback(async () => {
    if (!adminToken) {
      setError('Chưa có admin token. Vào "Manage scenarios" nhập admin code trước.')
      setLoading(false)
      return
    }
    try {
      const qs = includeFinished ? '?include_finished=1' : ''
      const [sessRes, workersRes] = await Promise.all([
        fetch(`${API_BASE}/v1/admin/sessions${qs}`, { headers: adminHeaders() }),
        fetch(`${API_BASE}/v1/admin/workers`, { headers: adminHeaders() }),
      ])

      if (sessRes.status === 401 || sessRes.status === 403) {
        const body = await sessRes.json().catch(() => ({}))
        setError(`Admin auth fail (${sessRes.status}): ${body.detail || 'token không hợp lệ'}`)
        setLoading(false)
        return
      }
      if (!sessRes.ok) {
        const body = await sessRes.json().catch(() => ({}))
        throw new Error(`Sessions API ${sessRes.status}: ${body.detail || sessRes.statusText}`)
      }
      const sessJson = await sessRes.json()
      const workersJson = workersRes.ok ? await workersRes.json() : []

      setData(sessJson)
      setWorkers(workersJson)
      setError('')
      setLastFetchedAt(new Date())
    } catch (err) {
      setError(`Fetch lỗi: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }, [adminHeaders, adminToken, includeFinished])

  useEffect(() => {
    fetchData()
    pollRef.current = setInterval(fetchData, POLL_INTERVAL_MS)
    return () => clearInterval(pollRef.current)
  }, [fetchData])

  const handleCancel = useCallback(async (sessionId, name) => {
    if (!confirm(`Cancel session ${shortId(sessionId)}${name ? ` (${name})` : ''}?`)) return
    setCancellingId(sessionId)
    try {
      const res = await fetch(
        `${API_BASE}/v1/admin/sessions/${sessionId}/cancel`,
        { method: 'POST', headers: adminHeaders() },
      )
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        alert(`Cancel fail (${res.status}): ${body.detail || res.statusText}`)
      } else {
        // Refresh ngay
        fetchData()
      }
    } catch (err) {
      alert(`Network error: ${err.message}`)
    } finally {
      setCancellingId(null)
    }
  }, [adminHeaders, fetchData])

  const workerHealth = useMemo(() => {
    const alive = data.workers_alive || 0
    const busy = data.workers_busy || 0
    const idle = Math.max(0, alive - busy)
    return { alive, busy, idle, queue: data.queue_length || 0 }
  }, [data])

  return (
    <div className={s.overlay}>
      <div className={s.header}>
        <h2>🛠 Admin — Sessions Monitor</h2>
        {lastFetchedAt && (
          <span className={s.lastFetch}>
            Cập nhật {relativeTime(lastFetchedAt.toISOString())} · auto-refresh 3s
          </span>
        )}
        <div className={s.headerRight}>
          <label className={s.toggle}>
            <input
              type="checkbox"
              checked={includeFinished}
              onChange={e => setIncludeFinished(e.target.checked)}
            />
            Hiển thị session đã kết thúc
          </label>
          <button className={s.btnRefresh} onClick={fetchData} disabled={loading}>
            🔄 Refresh
          </button>
          <button className={s.close} onClick={onClose}>×</button>
        </div>
      </div>

      <div className={s.summary}>
        <div className={s.statCard}>
          <div className={s.statLabel}>Workers alive</div>
          <div className={s.statValue}>{workerHealth.alive}</div>
        </div>
        <div className={s.statCard}>
          <div className={s.statLabel}>Busy</div>
          <div className={`${s.statValue} ${s.statBusy}`}>{workerHealth.busy}</div>
        </div>
        <div className={s.statCard}>
          <div className={s.statLabel}>Idle</div>
          <div className={`${s.statValue} ${s.statIdle}`}>{workerHealth.idle}</div>
        </div>
        <div className={s.statCard}>
          <div className={s.statLabel}>Queue length</div>
          <div className={s.statValue}>{workerHealth.queue}</div>
        </div>
        <div className={s.statCard}>
          <div className={s.statLabel}>Active sessions</div>
          <div className={s.statValue}>
            {data.sessions.filter(x => !TERMINAL_STATUSES.has(x.status)).length}
          </div>
        </div>
      </div>

      {error && <div className={s.errorBanner}>{error}</div>}

      <div className={s.workersSection}>
        <h3 className={s.sectionTitle}>Worker pool ({workers.length})</h3>
        <div className={s.workerList}>
          {workers.length === 0 && (
            <div className={s.empty}>Không có worker nào registered.</div>
          )}
          {workers.map(w => (
            <div key={w.worker_id} className={s.workerChip}>
              <span className={s.workerName} title={w.worker_id}>
                {w.worker_id.length > 24 ? `${w.worker_id.slice(0, 12)}…${w.worker_id.slice(-6)}` : w.worker_id}
              </span>
              <span className={w.status === 'busy' ? s.dotBusy : s.dotIdle}>●</span>
              <span className={s.workerMeta}>
                {w.status}
                {w.current_session && ` · ${shortId(w.current_session)}`}
                {w.seconds_since_heartbeat !== null && ` · hb ${w.seconds_since_heartbeat}s`}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Session</th>
              <th>Name / Scenario</th>
              <th>User</th>
              <th>Status</th>
              <th>Step</th>
              <th>Worker</th>
              <th>Created</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {data.sessions.length === 0 && !loading && (
              <tr>
                <td colSpan="8" className={s.emptyRow}>
                  {includeFinished ? 'Không có session nào.' : 'Không có session active.'}
                </td>
              </tr>
            )}
            {data.sessions.map(sess => {
              const isTerminal = TERMINAL_STATUSES.has(sess.status)
              return (
                <tr key={sess.session_id}>
                  <td>
                    <code className={s.sessionId} title={sess.session_id}>
                      {shortId(sess.session_id)}
                    </code>
                  </td>
                  <td>
                    {sess.name && <div className={s.sessionName}>{sess.name}</div>}
                    <div className={s.scenarioName}>{sess.scenario}</div>
                  </td>
                  <td>
                    <code className={s.userId}>{sess.user_id || '—'}</code>
                  </td>
                  <td>
                    <span className={`${s.badge} ${statusBadgeClass(sess.status)}`}>
                      {sess.status}
                    </span>
                  </td>
                  <td>
                    <span className={s.stepCount}>
                      {sess.current_step} / {sess.max_steps}
                    </span>
                  </td>
                  <td>
                    <code className={s.workerId} title={sess.assigned_worker || ''}>
                      {sess.assigned_worker
                        ? sess.assigned_worker.length > 16
                          ? `${sess.assigned_worker.slice(0, 8)}…${sess.assigned_worker.slice(-4)}`
                          : sess.assigned_worker
                        : '—'}
                    </code>
                  </td>
                  <td>
                    <span title={sess.created_at}>{relativeTime(sess.created_at)}</span>
                  </td>
                  <td>
                    {!isTerminal && (
                      <button
                        className={s.btnCancel}
                        onClick={() => handleCancel(sess.session_id, sess.name)}
                        disabled={cancellingId === sess.session_id}
                      >
                        {cancellingId === sess.session_id ? '…' : '✕ Cancel'}
                      </button>
                    )}
                    {isTerminal && sess.error_msg && (
                      <span className={s.errorMsg} title={sess.error_msg}>
                        ⚠ {sess.error_msg.slice(0, 40)}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

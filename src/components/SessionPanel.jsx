import { useState, useRef, useCallback, useEffect } from 'react'
import StepCard from './StepCard.jsx'
import StatusBar from './StatusBar.jsx'
import ChatPanel from './ChatPanel.jsx'
import Lightbox from './Lightbox.jsx'
import s from './SessionPanel.module.css'

const API_URL = ''

function nowTime() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function generateTaskId() {
  const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(16).slice(2, 14).padEnd(12, '0')
  return `t-${rand}`
}

/**
 * SessionPanel — một panel độc lập quản lý 1 session.
 * Props:
 *   label        : string  — "Panel 1", "Panel 2", ...
 *   triggerRun   : number  — tăng lên 1 khi parent muốn trigger run (Launch All)
 *   sharedEmail  : string  — email từ parent (có thể override bằng input riêng)
 *   sharedPassword: string — password từ parent
 */
export default function SessionPanel({ label, triggerRun = 0, sharedEmail = '', sharedPassword = '' }) {
  // Mỗi panel = 1 task_id riêng (parallel A/B test). Auto-gen khi mount.
  const [taskId, setTaskId]         = useState(() => generateTaskId())
  const [iteration, setIteration]   = useState(0)
  const [sessionId, setSessionId]   = useState(null)
  const [steps, setSteps]           = useState([])
  const [status, setStatus]         = useState('idle')
  const [errorMsg, setErrorMsg]     = useState('')
  const [duration, setDuration]     = useState(null)
  const [chatMsgs, setChatMsgs]     = useState([])
  const [lightbox, setLightbox]     = useState(null)
  const [chatOpen, setChatOpen]     = useState(false)

  // Form state riêng của panel (override shared nếu điền)
  const [email, setEmail]           = useState('')
  const [password, setPassword]     = useState('')
  const [maxSteps, setMaxSteps]     = useState(20)

  const esRef     = useRef(null)
  const stepsRef  = useRef(null)
  const prevTrigger = useRef(0)

  // Credentials thực tế: ưu tiên input riêng, fallback shared
  const effectiveEmail    = email    || sharedEmail
  const effectivePassword = password || sharedPassword

  // Auto scroll steps xuống khi có step mới
  useEffect(() => {
    if (stepsRef.current) {
      stepsRef.current.scrollTop = stepsRef.current.scrollHeight
    }
  }, [steps])

  // Mở chat khi bị blocked
  useEffect(() => {
    if (status === 'blocked') setChatOpen(true)
  }, [status])

  // Respond to "Launch All" trigger từ parent
  useEffect(() => {
    if (triggerRun > prevTrigger.current) {
      prevTrigger.current = triggerRun
      if (status === 'idle' || status === 'done' || status === 'error') {
        handleRun()
      }
    }
  }, [triggerRun]) // eslint-disable-line react-hooks/exhaustive-deps

  const addChat = useCallback((role, type, text, extra = {}) => {
    setChatMsgs(prev => [...prev, { role, type, text, timestamp: nowTime(), ...extra }])
  }, [])

  const attachSSE = useCallback((es, sid) => {
    es.addEventListener('step', (e) => {
      const data = JSON.parse(e.data)
      setSteps(prev => [...prev, { ...data, _type: 'step' }])
      const label = data.action === 'click' ? `Click \`${data.ref}\`` :
                    data.action === 'type'  ? `Type vào \`${data.ref}\`` :
                    data.action === 'wait'  ? `Chờ ${data.ms || ''}ms` :
                    data.action?.toUpperCase() || 'action'
      addChat('agent', 'step', label, { step: data.step })
    })

    es.addEventListener('ask', (e) => {
      const data = JSON.parse(e.data)
      setSteps(prev => [...prev, { ...data, _type: 'ask' }])
      setStatus('blocked')
      addChat('agent', 'ask', data.message || 'Agent cần thêm thông tin', { step: data.step })
      es.close()
    })

    es.addEventListener('done', (e) => {
      const data = JSON.parse(e.data)
      setSteps(prev => [...prev, { ...data, _type: 'done' }])
      setDuration(data.duration_seconds)
      setStatus('done')
      addChat('agent', 'done', `Hoàn thành sau ${data.duration_seconds}s — ${data.total_steps} steps`)
      es.close()
    })

    es.addEventListener('failed', (e) => {
      try {
        const data = JSON.parse(e.data)
        setErrorMsg(`[${data.code}] ${data.message}`)
        addChat('agent', 'error', data.message)
      } catch { setErrorMsg('Session thất bại') }
      setStatus('error')
      es.close()
    })

    es.addEventListener('cancelled', (e) => {
      setStatus('error')
      setErrorMsg('Session đã bị huỷ')
      addChat('agent', 'error', 'Session đã bị huỷ')
      es.close()
    })

    es.onerror = () => {
      setStatus(prev => {
        if (prev === 'running') {
          setErrorMsg('Mất kết nối SSE')
          addChat('agent', 'error', 'Mất kết nối SSE')
          return 'error'
        }
        return prev
      })
      es.close()
    }
  }, [addChat])

  const handleRun = useCallback(async () => {
    setSteps([])
    setChatMsgs([])
    setStatus('running')
    setErrorMsg('')
    setDuration(null)
    setChatOpen(false)

    const context = {}
    if (effectiveEmail) context.email = effectiveEmail
    if (effectivePassword) context.password = effectivePassword

    addChat('agent', 'info', `▶ Bắt đầu iteration mới`)

    try {
      const res = await fetch(`${API_URL}/v1/tasks/${encodeURIComponent(taskId)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario: 'chang_login',
          context: Object.keys(context).length ? context : undefined,
          max_steps: maxSteps,
        }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }))
        const msg = `Lỗi: ${err.detail || res.statusText}`
        setErrorMsg(msg)
        addChat('agent', 'error', msg)
        setStatus('error')
        return
      }

      const { session_id, queue_position, iteration: iter, cancelled_prev_count } = await res.json()
      setSessionId(session_id)
      setIteration(iter || 1)
      const prevMsg = cancelled_prev_count > 0 ? ` (cancel ${cancelled_prev_count} cũ)` : ''
      addChat('agent', 'info', `Iter ${iter || 1} — ${session_id.slice(0, 8)}…  queue=${queue_position ?? 0}${prevMsg}`)

      const es = new EventSource(`${API_URL}/v1/tasks/${encodeURIComponent(taskId)}/stream`)
      esRef.current = es
      attachSSE(es, session_id)

    } catch (err) {
      setErrorMsg(`Lỗi: ${err.message}`)
      addChat('agent', 'error', err.message)
      setStatus('error')
    }
  }, [taskId, effectiveEmail, effectivePassword, maxSteps, addChat, attachSSE])

  const handleResume = useCallback(async (answer) => {
    if (!taskId) return
    addChat('user', 'user', answer)
    setStatus('running')
    setChatOpen(false)

    try {
      const res = await fetch(`${API_URL}/v1/tasks/${encodeURIComponent(taskId)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        setErrorMsg(`Resume lỗi: ${err.detail || res.statusText}`)
        setStatus('error')
        return
      }

      const lastStep = steps.at(-1)?.step ?? 0
      const es = new EventSource(`${API_URL}/v1/tasks/${encodeURIComponent(taskId)}/stream?lastEventId=${lastStep}`)
      esRef.current = es
      attachSSE(es, sessionId)

    } catch (err) {
      setErrorMsg(`Lỗi: ${err.message}`)
      setStatus('error')
    }
  }, [taskId, sessionId, steps, addChat, attachSSE])

  const handleReset = useCallback(async () => {
    if (esRef.current) esRef.current.close()
    if (taskId && status !== 'idle' && status !== 'done') {
      await fetch(`${API_URL}/v1/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' }).catch(() => {})
    }
    // Reset task_id mới khi reset panel — A/B test mỗi lần là task riêng.
    setTaskId(generateTaskId())
    setSessionId(null)
    setIteration(0)
    setSteps([])
    setChatMsgs([])
    setStatus('idle')
    setErrorMsg('')
    setDuration(null)
    setChatOpen(false)
  }, [taskId, status])

  const isRunning = status === 'running' || status === 'blocked'

  return (
    <div className={`${s.panel} ${s[`status_${status}`]}`}>
      {lightbox && (
        <Lightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />
      )}

      {/* ── Header ── */}
      <div className={s.header}>
        <div className={s.headerTop}>
          <span className={s.label}>{label}</span>
          {sessionId && (
            <code className={s.sid} title={`task=${taskId} · iter=${iteration} · session=${sessionId}`}>
              {taskId.slice(0, 10)}… · iter {iteration}
            </code>
          )}
        </div>

        {/* Credentials riêng của panel */}
        <div className={s.formRow}>
          <input
            className={s.input}
            type="email"
            placeholder={sharedEmail ? `(shared) ${sharedEmail}` : 'email@fpt.com.vn'}
            value={email}
            onChange={e => setEmail(e.target.value)}
            disabled={isRunning}
          />
          <input
            className={s.input}
            type="password"
            placeholder={sharedPassword ? '(shared) ••••••' : 'password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            disabled={isRunning}
          />
          <select
            className={s.inputSmall}
            value={maxSteps}
            onChange={e => setMaxSteps(Number(e.target.value))}
            disabled={isRunning}
            title="Max steps"
          >
            {[5, 10, 15, 20, 25, 30].map(n => (
              <option key={n} value={n}>{n} steps</option>
            ))}
          </select>
        </div>

        <div className={s.btnRow}>
          <button
            className={s.btnRun}
            onClick={handleRun}
            disabled={isRunning}
          >
            ▶ Chạy
          </button>
          <button className={s.btnReset} onClick={handleReset}>
            🔄 Reset
          </button>
          <button
            className={`${s.btnChat} ${chatOpen ? s.btnChatActive : ''}`}
            onClick={() => setChatOpen(v => !v)}
            title="Toggle chat"
          >
            {status === 'blocked' ? '🙋 Chat' : '💬 Chat'}
            {status === 'blocked' && <span className={s.chatDot} />}
          </button>
        </div>
      </div>

      {/* ── Status bar ── */}
      <div className={s.statusWrap}>
        <StatusBar
          status={status}
          stepCount={steps.length}
          duration={duration}
          errorMsg={errorMsg}
        />
      </div>

      {/* ── Steps + Chat split ── */}
      <div className={s.body}>
        <div className={s.steps} ref={stepsRef}>
          {steps.length === 0 && status === 'idle' && (
            <div className={s.empty}>Nhấn ▶ Chạy để bắt đầu</div>
          )}
          {steps.map((step, i) => (
            <StepCard
              key={i}
              step={step}
              apiUrl={API_URL}
              sessionId={sessionId}
              onImageClick={(src, alt) => setLightbox({ src, alt })}
            />
          ))}
        </div>

        {chatOpen && (
          <div className={s.chatWrap}>
            <ChatPanel
              messages={chatMsgs}
              status={status}
              onSend={handleResume}
            />
          </div>
        )}
      </div>
    </div>
  )
}

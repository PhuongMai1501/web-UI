import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import StepCard from './components/StepCard.jsx'
import StatusBar from './components/StatusBar.jsx'
import ChatPanel from './components/ChatPanel.jsx'
import Lightbox from './components/Lightbox.jsx'
import ScenariosPage from './pages/ScenariosPage.jsx'
import s from './app.module.css'

const API_BASE = import.meta.env.VITE_API_BASE || ''
const USER_ID = import.meta.env.VITE_USER_ID || ''

function nowTime() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function isPasswordField(name) {
  return /password|pwd|secret|token/i.test(name)
}

function guessInputType(input) {
  const name = input.name || ''
  if (input.type === 'secret' || isPasswordField(name)) return 'password'
  if (input.type === 'number') return 'number'
  if (input.type === 'bool') return 'checkbox'
  if (/email/i.test(name)) return 'email'
  return 'text'
}

// Unified: read inputs[] (new declarative schema) or fallback to context_schema (legacy).
// Only include fields with source === "context". Fields with source === "ask_user" are
// asked at runtime via SSE "ask" event, not rendered in the form.
function extractContextInputs(spec) {
  if (!spec) return []
  const inputs = Array.isArray(spec.inputs) ? spec.inputs : []
  if (inputs.length > 0) {
    return inputs.filter(i => i.source === 'context')
  }

  const cs = spec.context_schema || {}
  const required = (cs.required || []).map(name => ({
    name, type: 'string', required: true, source: 'context',
  }))
  const optional = (cs.optional || []).map(name => ({
    name, type: 'string', required: false, source: 'context',
  }))
  return [...required, ...optional]
}

async function userFetch(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'X-User-Id': USER_ID },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(`${res.status}: ${err.detail || res.statusText}`)
  }
  return res.json()
}

export default function App() {
  // Scenario registry
  const [scenarios, setScenarios]         = useState([])
  const [scenarioId, setScenarioId]       = useState('')
  const [currentSpec, setCurrentSpec]     = useState(null)
  const [scenarioError, setScenarioError] = useState('')

  // Form values keyed by context field name + 'goal'/'url' overrides
  const [formValues, setFormValues] = useState({})
  const [maxSteps, setMaxSteps]     = useState(20)

  // Session state
  const [sessionId, setSessionId] = useState(null)
  const [sessionStartedAt, setSessionStartedAt] = useState(null)  // Date — dùng build CDN URL log
  const [steps, setSteps]         = useState([])
  const [status, setStatus]       = useState('idle')
  const [errorMsg, setErrorMsg]   = useState('')
  const [duration, setDuration]   = useState(null)
  const [chatMsgs, setChatMsgs]   = useState([])
  const [lightbox, setLightbox]   = useState(null)

  // Manage-scenarios page overlay
  const [scenariosPageOpen, setScenariosPageOpen] = useState(false)

  const esRef = useRef(null)

  const addChat = useCallback((role, type, text, extra = {}) => {
    setChatMsgs(prev => [...prev, { role, type, text, timestamp: nowTime(), ...extra }])
  }, [])

  // ── Load scenario list on mount ──────────────────────────────────────────
  // Phase 1: session POST vẫn chạy qua Redis scenarios → chỉ list builtins.
  // User-created scenarios chỉ hiện ở trang /scenarios (step 7.2).
  useEffect(() => {
    if (!USER_ID) {
      setScenarioError('VITE_USER_ID chưa set trong .env.local — không thể fetch scenarios')
      return
    }
    userFetch('/v1/scenarios?source_type=builtin')
      .then(list => {
        setScenarios(list)
        if (list.length > 0) setScenarioId(list[0].id)
      })
      .catch(err => setScenarioError(`Lỗi load scenarios: ${err.message}`))
  }, [])

  // ── Load full spec when scenario changes ─────────────────────────────────
  // New API: GET /v1/scenarios/{id} → ScenarioDetailResponse (không có spec content).
  // Spec content ở revision → fetch thêm GET /v1/scenarios/{id}/revisions/{rev_id}.
  useEffect(() => {
    if (!scenarioId) {
      setCurrentSpec(null)
      return
    }
    ;(async () => {
      try {
        const detail = await userFetch(`/v1/scenarios/${scenarioId}`)
        const revId = detail.published_revision?.id || detail.latest_revision?.id
        if (!revId) throw new Error('Scenario chưa có revision nào')
        const rev = await userFetch(`/v1/scenarios/${scenarioId}/revisions/${revId}`)
        const spec = rev.normalized_spec_json
        setCurrentSpec(spec)
        setFormValues({})
        if (spec.max_steps_default) setMaxSteps(spec.max_steps_default)
      } catch (err) {
        setScenarioError(`Lỗi load spec ${scenarioId}: ${err.message}`)
      }
    })()
  }, [scenarioId])

  // Derived: which fields to render (unified for inputs[] and context_schema)
  const contextInputs = extractContextInputs(currentSpec)
  const needsGoalOverride = currentSpec && (!currentSpec.goal || String(currentSpec.goal).trim() === '')
  const needsUrlOverride  = currentSpec && !currentSpec.start_url

  const setField = (name, value) => {
    setFormValues(prev => ({ ...prev, [name]: value }))
  }

  const attachSSE = useCallback((es) => {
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

    es.addEventListener('cancelled', () => {
      setStatus('error')
      setErrorMsg('Session đã bị huỷ')
      addChat('agent', 'error', 'Session đã bị huỷ')
      es.close()
    })

    es.addEventListener('timed_out', (e) => {
      try {
        const data = JSON.parse(e.data)
        setErrorMsg(data.message || 'Hết giờ chờ phản hồi')
        addChat('agent', 'error', data.message || 'Hết giờ chờ phản hồi')
      } catch { setErrorMsg('Hết giờ chờ phản hồi') }
      setStatus('error')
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
    if (!currentSpec) {
      setErrorMsg('Chưa chọn scenario')
      return
    }

    // Validate required
    const missing = contextInputs
      .filter(inp => inp.required)
      .filter(inp => {
        const v = formValues[inp.name]
        return v === undefined || String(v).trim() === ''
      })
      .map(inp => inp.name)
    if (missing.length > 0) {
      setErrorMsg(`Thiếu field bắt buộc: ${missing.join(', ')}`)
      setStatus('error')
      return
    }

    setSteps([])
    setChatMsgs([])
    setStatus('running')
    setErrorMsg('')
    setDuration(null)

    // Build context from inputs + coerce type
    const context = {}
    for (const inp of contextInputs) {
      let v = formValues[inp.name]
      if (inp.type === 'bool') {
        context[inp.name] = v === undefined ? !!inp.default : !!v
        continue
      }
      if (v === undefined || String(v).trim() === '') {
        if (inp.default !== null && inp.default !== undefined) v = inp.default
        else continue
      }
      context[inp.name] = inp.type === 'number' ? Number(v) : v
    }

    const body = {
      scenario: scenarioId,
      context: Object.keys(context).length > 0 ? context : undefined,
      max_steps: maxSteps,
    }
    if (needsGoalOverride && formValues.__goal)  body.goal = formValues.__goal
    if (needsUrlOverride  && formValues.__url)   body.url  = formValues.__url

    addChat('agent', 'info', `Bắt đầu scenario: ${scenarioId}`)

    try {
      const res = await fetch(`${API_BASE}/v1/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }))
        const msg = `Tạo session lỗi: ${err.detail || res.statusText}`
        setErrorMsg(msg)
        addChat('agent', 'error', msg)
        setStatus('error')
        return
      }

      const { session_id, stream_url, queue_position } = await res.json()
      setSessionId(session_id)
      setSessionStartedAt(new Date())
      const queueMsg = queue_position > 1 ? ` — hàng đợi #${queue_position}` : ''
      addChat('agent', 'info', `Session: ${session_id.slice(0, 8)}…${queueMsg}`)

      const es = new EventSource(`${API_BASE}${stream_url}`)
      esRef.current = es
      attachSSE(es)
    } catch (err) {
      setErrorMsg(`Lỗi: ${err.message}`)
      addChat('agent', 'error', err.message)
      setStatus('error')
    }
  }, [currentSpec, scenarioId, formValues, maxSteps, contextInputs,
      needsGoalOverride, needsUrlOverride, addChat, attachSSE])

  const handleResume = useCallback(async (answer) => {
    if (!sessionId) return
    addChat('user', 'user', answer)
    setStatus('running')

    try {
      const res = await fetch(`${API_BASE}/v1/sessions/${sessionId}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        const msg = `Resume lỗi: ${err.detail || res.statusText}`
        setErrorMsg(msg)
        addChat('agent', 'error', msg)
        setStatus('error')
      }
    } catch (err) {
      setErrorMsg(`Lỗi kết nối: ${err.message}`)
      addChat('agent', 'error', err.message)
      setStatus('error')
    }
  }, [sessionId, addChat])

  const handleReset = useCallback(async () => {
    if (esRef.current) esRef.current.close()
    if (sessionId) {
      await fetch(`${API_BASE}/v1/sessions/${sessionId}/cancel`, { method: 'POST' }).catch(() => {})
    }
    setSessionId(null)
    setSteps([])
    setChatMsgs([])
    setStatus('idle')
    setErrorMsg('')
    setDuration(null)
  }, [sessionId])

  const sessionLogUrl = useMemo(() => {
    if (!sessionId) return null
    // session.json — rich diagnostic của runner (llm_prompt, llm_raw_response,
    // action chosen). Worker copy từ run_dir của runner sang session_dir + upload
    // (xem job_handler._copy_runner_session_json).
    // Path: public/tool-web/prod/sessions/{YYYY/MM/DD}/{session_id}/session.json
    const d = sessionStartedAt || new Date()
    const yyyy = d.getUTCFullYear()
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(d.getUTCDate()).padStart(2, '0')
    return `https://cdn.fstats.ai/changchatbot/public/tool-web/prod/sessions/${yyyy}/${mm}/${dd}/${sessionId}/session.json`
  }, [sessionId, sessionStartedAt])

  const handleViewLog = useCallback(() => {
    if (!sessionLogUrl) return
    window.open(sessionLogUrl, '_blank', 'noopener,noreferrer')
  }, [sessionLogUrl])

  const handleCopySessionId = useCallback(() => {
    if (!sessionId) return
    navigator.clipboard?.writeText(sessionId)
    addChat('agent', 'info', `Copied session id: ${sessionId}`)
  }, [sessionId, addChat])

  const isRunning = ['queued', 'assigned', 'running', 'blocked'].includes(status)

  return (
    <div className={s.layout}>
      {lightbox && (
        <Lightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />
      )}

      {/* Left sidebar */}
      {scenariosPageOpen && (
        <ScenariosPage onClose={() => setScenariosPageOpen(false)} />
      )}

      <aside className={s.sidebar}>
        <h2 className={s.logo}>AI Tool Web</h2>
        <p className={s.subtitle}>Test UI — Scenario Driven</p>

        <button
          className={s.btnSecondary}
          onClick={() => setScenariosPageOpen(true)}
          style={{ marginBottom: 12 }}
        >
          📚 Manage scenarios
        </button>

        {scenarioError && (
          <div style={{ color: '#f85149', fontSize: 12, marginBottom: 12 }}>
            {scenarioError}
          </div>
        )}

        <section className={s.section}>
          <label className={s.label}>Scenario</label>
          <select
            className={s.select}
            value={scenarioId}
            onChange={e => setScenarioId(e.target.value)}
            disabled={isRunning || scenarios.length === 0}
          >
            {scenarios.length === 0 && <option value="">(chưa load)</option>}
            {scenarios.map(sc => (
              <option key={sc.id} value={sc.id}>
                {sc.name}{sc.source_type === 'builtin' ? ' (builtin)' : ''}
              </option>
            ))}
          </select>
        </section>

        {/* URL override */}
        {needsUrlOverride && (
          <section className={s.section}>
            <label className={s.label}>start_url *</label>
            <input
              className={s.input}
              value={formValues.__url || ''}
              onChange={e => setField('__url', e.target.value)}
              placeholder="https://..."
              disabled={isRunning}
            />
          </section>
        )}

        {/* Goal override removed — backend tự fallback từ spec, UI không cần */}

        {/* Context inputs (unified from inputs[] or context_schema) */}
        {contextInputs.length > 0 && (
          <section className={s.section}>
            <label className={s.label}>Context</label>
            {contextInputs.map(inp => {
              const inputType = guessInputType(inp)
              if (inputType === 'checkbox') {
                return (
                  <div key={inp.name} style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      id={`inp-${inp.name}`}
                      type="checkbox"
                      checked={!!formValues[inp.name]}
                      onChange={e => setField(inp.name, e.target.checked)}
                      disabled={isRunning}
                    />
                    <label htmlFor={`inp-${inp.name}`} className={s.label} style={{ fontSize: 11, margin: 0 }}>
                      {inp.name}{inp.required ? ' *' : ''}
                      {inp.description ? ` — ${inp.description}` : ''}
                    </label>
                  </div>
                )
              }
              return (
                <div key={inp.name} style={{ marginBottom: 8 }}>
                  <label className={s.label} style={{ fontSize: 11 }}>
                    {inp.name}{inp.required ? ' *' : ''}
                  </label>
                  <input
                    className={s.input}
                    type={inputType}
                    value={formValues[inp.name] ?? ''}
                    onChange={e => setField(inp.name, e.target.value)}
                    placeholder={inp.description || ''}
                    disabled={isRunning}
                  />
                </div>
              )
            })}
          </section>
        )}

        <section className={s.section}>
          <label className={s.label}>Max steps: {maxSteps}</label>
          <input
            type="range"
            min={3}
            max={30}
            value={maxSteps}
            onChange={e => setMaxSteps(Number(e.target.value))}
            style={{ width: '100%' }}
            disabled={isRunning}
          />
        </section>

        <div className={s.btnGroup}>
          <button
            className={s.btnPrimary}
            onClick={handleRun}
            disabled={isRunning || !currentSpec}
          >
            ▶ Chạy Agent
          </button>
          <button className={s.btnSecondary} onClick={handleReset}>🔄 Reset</button>
        </div>

        {sessionId && (
          <button
            className={s.btnSecondary}
            onClick={handleViewLog}
            style={{ marginTop: 8, width: '100%' }}
            title={sessionLogUrl}
          >
            📄 Xem log (CDN)
          </button>
        )}

        {sessionId && (
          <div className={s.sessionId} style={{ marginTop: 8 }}>
            <div style={{ fontSize: 10, color: '#8b949e', marginBottom: 2 }}>Session ID:</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <code
                style={{
                  fontSize: 10,
                  wordBreak: 'break-all',
                  background: '#0d1117',
                  padding: '4px 6px',
                  borderRadius: 4,
                  flex: 1,
                  userSelect: 'all',
                }}
              >
                {sessionId}
              </code>
              <button
                onClick={handleCopySessionId}
                title="Copy session id"
                style={{
                  background: 'transparent',
                  border: '1px solid #30363d',
                  color: '#8b949e',
                  cursor: 'pointer',
                  padding: '3px 6px',
                  borderRadius: 4,
                  fontSize: 11,
                }}
              >
                📋
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Center — steps */}
      <main className={s.main}>
        <StatusBar status={status} stepCount={steps.length} duration={duration} errorMsg={errorMsg} />

        <div className={s.steps}>
          {steps.length === 0 && status === 'idle' && (
            <div className={s.empty}>Nhấn "Chạy Agent" để bắt đầu</div>
          )}
          {steps.map((step, i) => (
            <StepCard
              key={i}
              step={step}
              apiUrl={API_BASE}
              sessionId={sessionId}
              onImageClick={(src, alt) => setLightbox({ src, alt })}
            />
          ))}
        </div>
      </main>

      {/* Right — chat */}
      <ChatPanel messages={chatMsgs} status={status} onSend={handleResume} />
    </div>
  )
}

import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import StepCard from './components/StepCard.jsx'
import StatusBar from './components/StatusBar.jsx'
import ChatPanel from './components/ChatPanel.jsx'
import Lightbox from './components/Lightbox.jsx'
import ScenariosPage from './pages/ScenariosPage.jsx'
import GeneratePage from './pages/GeneratePage.jsx'
import AdminSessionsPage from './pages/AdminSessionsPage.jsx'
import s from './app.module.css'

const API_BASE = import.meta.env.VITE_API_BASE || ''
const USER_ID = import.meta.env.VITE_USER_ID || ''

function nowTime() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// Generate task_id mới — 1 task = 1 conversation (vòng đời UI tab).
// Format khớp với pattern Sup Agent: `t-<12hex>`. Reuse Crypto API nếu có.
function generateTaskId() {
  const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(16).slice(2, 14).padEnd(12, '0')
  return `t-${rand}`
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

  // Task state — task_id wraps nhiều session iterations cho cùng 1 conversation.
  // Sup Agent gen task_id 1 lần per conversation; UI test mô phỏng pattern này.
  // User có thể nhấn "🆕 New task" để reset (vd test conversation mới).
  const [taskId, setTaskId] = useState(() => generateTaskId())
  const [iteration, setIteration] = useState(0)
  const [cancelledPrev, setCancelledPrev] = useState(0)
  // Toggle cancel_prev_iterations — default true (auto-cancel iter cũ).
  // Tắt khi muốn A/B test chạy parallel iter cùng task.
  const [autoCancelPrev, setAutoCancelPrev] = useState(true)

  // Session state — session_id của iteration latest (mỗi iter = 1 session_id).
  // Hiển thị làm debug info; mọi action route qua task_id (không cần track sid).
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

  // Generate YAML page overlay (LLM-assisted scenario)
  const [generatePageOpen, setGeneratePageOpen] = useState(false)

  // Admin sessions monitor page overlay
  const [adminSessionsOpen, setAdminSessionsOpen] = useState(false)

  // Optional session name (admin có thể đặt label hiển thị màn admin)
  const [sessionName, setSessionName] = useState('')

  // Run mode: 'scenario' (chọn từ DB) | 'query' (NL → LLM gen YAML) | 'yaml' (paste YAML inline)
  const [runMode, setRunMode] = useState('scenario')

  // Query mode state
  const [queryText, setQueryText] = useState('')
  const [querySiteHint, setQuerySiteHint] = useState('')

  // YAML mode state (paste inline hoặc edit YAML đã gen)
  const [yamlText, setYamlText] = useState('')

  // YAML đã gen từ query — lưu để hiển thị editor sau khi session created
  const [generatedYaml, setGeneratedYaml] = useState(null)
  // { yaml, scenario_id, model_used, tokens_in, tokens_out }

  const esRef = useRef(null)

  const addChat = useCallback((role, type, text, extra = {}) => {
    setChatMsgs(prev => [...prev, { role, type, text, timestamp: nowTime(), ...extra }])
  }, [])

  // Admin elevation — show button kill-all chỉ khi admin
  const [isAdmin, setIsAdmin] = useState(false)
  const [killing, setKilling] = useState(false)
  // killPhase: null | 'clearing' | 'waiting_restart' — drive button label trong khi
  // poll /v1/health đợi pod K8s respawn sau khi worker self-exit.
  const [killPhase, setKillPhase] = useState(null)

  // ── Load scenario list on mount ──────────────────────────────────────────
  // List cả builtin + user scenarios. Backend sync Redis khi Activate revision
  // (xem routes/user_scenarios.py:publish_revision) → runner tìm thấy spec
  // trong Redis cho cả 2 source_type.
  useEffect(() => {
    if (!USER_ID) {
      setScenarioError('VITE_USER_ID chưa set trong .env.local — không thể fetch scenarios')
      return
    }
    userFetch('/v1/scenarios')
      .then(list => {
        setScenarios(list)
        if (list.length > 0) setScenarioId(list[0].id)
      })
      .catch(err => setScenarioError(`Lỗi load scenarios: ${err.message}`))
  }, [])

  // Check admin status — gọi /v1/auth/me. ScenariosPage cũng làm tương tự
  // nhưng App.jsx có lifecycle riêng nên check independent.
  useEffect(() => {
    fetch(`${API_BASE}/v1/auth/me`, {
      headers: {
        'X-User-Id': USER_ID,
        'X-Admin-Token': localStorage.getItem('chang_admin_token') || '',
      },
    })
      .then(r => r.ok ? r.json() : null)
      .then(me => setIsAdmin(!!me?.is_admin))
      .catch(() => setIsAdmin(false))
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

  const handleEditGeneratedYaml = useCallback(() => {
    if (!generatedYaml?.yaml) return
    // Copy YAML đã gen vào ô paste-YAML, switch mode → user sửa và chạy lại.
    setYamlText(generatedYaml.yaml)
    setRunMode('yaml')
    addChat('agent', 'info', 'Đã copy YAML gen sang ô paste để sửa.')
  }, [generatedYaml])

  const handleCopyGeneratedYaml = useCallback(async () => {
    if (!generatedYaml?.yaml) return
    try {
      await navigator.clipboard.writeText(generatedYaml.yaml)
      addChat('agent', 'info', 'Đã copy YAML vào clipboard.')
    } catch {
      addChat('agent', 'error', 'Copy clipboard fail.')
    }
  }, [generatedYaml])

  const handleRun = useCallback(async () => {
    // Build body khác nhau theo runMode. Reset state UI 1 lần ở đầu.
    setSteps([])
    setChatMsgs([])
    setErrorMsg('')
    setDuration(null)
    setGeneratedYaml(null)

    const body = { max_steps: maxSteps }
    if (sessionName.trim()) body.name = sessionName.trim().slice(0, 120)

    if (runMode === 'query') {
      const q = queryText.trim()
      if (!q) {
        setErrorMsg('Query không được rỗng')
        setStatus('error')
        return
      }
      body.query = q
      if (querySiteHint.trim()) body.query_site_hint = querySiteHint.trim()
      addChat('agent', 'info', `Gửi query LLM gen YAML: "${q.slice(0, 60)}${q.length > 60 ? '…' : ''}"`)
    } else if (runMode === 'yaml') {
      const y = yamlText.trim()
      if (!y) {
        setErrorMsg('YAML không được rỗng')
        setStatus('error')
        return
      }
      body.scenario_yaml = y
      addChat('agent', 'info', 'Chạy YAML inline (custom)')
    } else {
      // scenario mode (default)
      if (!currentSpec) {
        setErrorMsg('Chưa chọn scenario')
        setStatus('error')
        return
      }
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
      body.scenario = scenarioId
      if (Object.keys(context).length > 0) body.context = context
      if (needsGoalOverride && formValues.__goal) body.goal = formValues.__goal
      if (needsUrlOverride  && formValues.__url)  body.url  = formValues.__url
      addChat('agent', 'info', `Bắt đầu scenario: ${scenarioId}`)
    }

    // cancel_prev_iterations là default true ở backend, gửi explicit khi user tắt.
    if (!autoCancelPrev) body.cancel_prev_iterations = false

    setStatus('running')

    try {
      // Task-centric API: POST /v1/tasks/{task_id}/run thay /v1/sessions cũ.
      // task_id nằm trong URL path, KHÔNG cần truyền trong body.
      const res = await fetch(`${API_BASE}/v1/tasks/${encodeURIComponent(taskId)}/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': USER_ID,
        },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }))
        const msg = `Tạo iteration lỗi: ${err.detail || res.statusText}`
        setErrorMsg(msg)
        addChat('agent', 'error', msg)
        setStatus('error')
        return
      }

      const payload = await res.json()
      const { session_id, queue_position, iteration: iter, cancelled_prev_count } = payload
      setSessionId(session_id)
      setIteration(iter || 1)
      setCancelledPrev(cancelled_prev_count || 0)
      setSessionStartedAt(new Date())
      const queueMsg = queue_position > 1 ? ` — hàng đợi #${queue_position}` : ''
      const prevMsg = cancelled_prev_count > 0 ? ` (đã cancel ${cancelled_prev_count} iter cũ)` : ''
      addChat(
        'agent', 'info',
        `Iter ${iter || 1} — session ${session_id.slice(0, 8)}…${queueMsg}${prevMsg}`,
      )

      // Mode query: API trả YAML đã LLM-gen ngay trong response create.
      // Lưu để hiển thị editor — user có thể sửa và Re-run lại bằng mode yaml.
      if (payload.generated_from_query && payload.scenario_yaml) {
        setGeneratedYaml({
          yaml: payload.scenario_yaml,
          scenario_id: payload.scenario_id || '',
          model_used: payload.model_used || '',
          tokens_in: payload.tokens_in || 0,
          tokens_out: payload.tokens_out || 0,
        })
        addChat(
          'agent', 'info',
          `LLM (${payload.model_used || '?'}) gen ${payload.tokens_out || 0} tokens output → YAML sẵn ở panel dưới.`,
        )
      }

      // Task-centric stream: KHÔNG dùng stream_url từ response (session-level).
      // Mở /v1/tasks/{task_id}/stream — tự attach iter latest, kể cả re-run.
      const es = new EventSource(`${API_BASE}/v1/tasks/${encodeURIComponent(taskId)}/stream`)
      esRef.current = es
      attachSSE(es)
    } catch (err) {
      setErrorMsg(`Lỗi: ${err.message}`)
      addChat('agent', 'error', err.message)
      setStatus('error')
    }
  }, [taskId, autoCancelPrev, runMode, currentSpec, scenarioId, formValues, maxSteps,
      contextInputs, needsGoalOverride, needsUrlOverride, sessionName,
      queryText, querySiteHint, yamlText, addChat, attachSSE])

  const handleResume = useCallback(async (answer) => {
    if (!taskId) return
    addChat('user', 'user', answer)
    setStatus('running')

    try {
      // Task-centric resume — gửi answer cho iter latest waiting_for_user.
      // Backend tự pick session_id từ task_id (Sup Agent không cần track).
      const res = await fetch(`${API_BASE}/v1/tasks/${encodeURIComponent(taskId)}/resume`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': USER_ID,
        },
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
  }, [taskId, addChat])

  const handleKillAll = useCallback(async () => {
    // 2-step confirmation — endpoint clear Redis state + signal worker self-exit
    // (worker process os._exit → K8s respawn pod). Sau đó poll /v1/health đợi
    // pod mới ready.
    if (!confirm(
      '⚠️ KILL + RESTART WORKER\n\n' +
      'Hành động này sẽ:\n' +
      '  1. Cancel TẤT CẢ session đang chạy + clear pending queue\n' +
      '  2. Force worker process tự exit → K8s respawn pod mới (~20-30s)\n\n' +
      'Tester khác đang chạy scenario sẽ MẤT session.\n' +
      'Worker browser context (cookies, login state) cũng bị reset.\n\n' +
      'Tiếp tục?'
    )) return

    const verify = prompt('Nhập "KILL" (chữ hoa) để xác nhận:')
    if (verify !== 'KILL') {
      alert('Hủy — không khớp.')
      return
    }

    setKilling(true)
    setKillPhase('clearing')
    let killBody = null
    try {
      const res = await fetch(`${API_BASE}/v1/browser/kill-all`, {
        method: 'POST',
        headers: {
          'X-User-Id': USER_ID,
          'X-Admin-Token': localStorage.getItem('chang_admin_token') || '',
        },
      })
      killBody = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(`❌ Kill-all fail (${res.status}): ${killBody.detail || res.statusText}`)
        return
      }

      // Reset UI state local NGAY — session cũ đã chết.
      if (esRef.current) esRef.current.close()
      setSessionId(null)
      setSteps([])
      setChatMsgs([])
      setStatus('idle')
      setErrorMsg('')
      setDuration(null)

      // Poll /v1/health đợi pod K8s respawn xong (workers_busy=0).
      // Worker mới poll emergency_exit flag mỗi 5s, os._exit, K8s respawn ~20-30s.
      // Allow up to 90s tổng.
      setKillPhase('waiting_restart')
      const POLL_INTERVAL_MS = 3000
      const MAX_WAIT_MS = 90000
      const startedAt = Date.now()
      let workerReady = false

      while (Date.now() - startedAt < MAX_WAIT_MS) {
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))
        try {
          const h = await fetch(`${API_BASE}/v1/health`).then(r => r.json())
          // workers_busy=0 nghĩa worker mới đã ready và idle.
          // workers_alive>=1 đảm bảo có ít nhất 1 pod live.
          if (h.workers_busy === 0 && h.workers_alive >= 1) {
            workerReady = true
            break
          }
        } catch {
          // ignore intermittent failures khi pod đang restart
        }
      }

      const elapsed = Math.round((Date.now() - startedAt) / 1000)
      const summary =
        (workerReady ? '✅ Killed + Worker restarted.' : '⚠️ Killed, nhưng worker chưa ready sau 90s.') +
        `\n\nSessions cancelled: ${killBody.cancelled_count}` +
        `\nQueue cleared:      ${killBody.queue_cleared_count}` +
        `\nWorkers removed:    ${killBody.dead_workers_removed}` +
        `\nWait elapsed:       ${elapsed}s` +
        (workerReady
          ? '\n\nBạn có thể run scenario mới ngay.'
          : '\n\nWorker pod có thể đang rollout chậm — đợi thêm 30s rồi check /v1/health, hoặc K8s Dashboard.')
      alert(summary)
    } catch (err) {
      alert(`❌ Network error: ${err.message}`)
    } finally {
      setKilling(false)
      setKillPhase(null)
    }
  }, [])

  const handleReset = useCallback(async () => {
    if (esRef.current) esRef.current.close()
    if (taskId && status !== 'idle' && status !== 'done') {
      // Task-centric cancel — cancel iter latest non-terminal trong task.
      await fetch(`${API_BASE}/v1/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: 'POST',
        headers: { 'X-User-Id': USER_ID },
      }).catch(() => {})
    }
    // Close browser context ở worker — clear cookies/storage để run sau fresh state.
    // Endpoint /v1/browser/reset cancel session đang chạy + signal worker close browser
    // (xem routes/browser.py). Safe to call kể cả không có session active.
    await fetch(`${API_BASE}/v1/browser/reset`, { method: 'POST' }).catch(() => {})
    setSessionId(null)
    setIteration(0)
    setCancelledPrev(0)
    setSteps([])
    setChatMsgs([])
    setStatus('idle')
    setErrorMsg('')
    setDuration(null)
    setSessionName('')
    // Giữ taskId để re-run là iteration tiếp theo của cùng conversation.
    // Giữ generatedYaml + queryText/yamlText để user re-run nhanh.
  }, [taskId, status])

  // 🆕 New task — reset task_id để mô phỏng conversation mới (Sup Agent gen task_id mới).
  const handleNewTask = useCallback(async () => {
    if (esRef.current) esRef.current.close()
    if (taskId && status !== 'idle' && status !== 'done') {
      await fetch(`${API_BASE}/v1/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: 'POST',
        headers: { 'X-User-Id': USER_ID },
      }).catch(() => {})
    }
    setTaskId(generateTaskId())
    setSessionId(null)
    setIteration(0)
    setCancelledPrev(0)
    setSteps([])
    setChatMsgs([])
    setStatus('idle')
    setErrorMsg('')
    setDuration(null)
    setSessionName('')
    setGeneratedYaml(null)
    addChat('agent', 'info', '🆕 Task mới — task_id đã reset.')
  }, [taskId, status, addChat])

  const sessionLogUrl = useMemo(() => {
    if (!sessionId) return null
    // session.json — rich diagnostic của runner (llm_prompt, llm_raw_response,
    // action chosen). Worker copy từ run_dir của runner sang session_dir + upload
    // (xem job_handler._copy_runner_session_json).
    // Path mới (CDN grouping by task_id từ 2026-05-18):
    //   public/tool-web/prod/sessions/{YYYY/MM/DD}/{task_id}/{session_id}/session.json
    const d = sessionStartedAt || new Date()
    const yyyy = d.getUTCFullYear()
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(d.getUTCDate()).padStart(2, '0')
    const taskSegment = taskId ? `${taskId}/` : ''
    return `https://cdn.fstats.ai/changchatbot/public/tool-web/prod/sessions/${yyyy}/${mm}/${dd}/${taskSegment}${sessionId}/session.json`
  }, [sessionId, sessionStartedAt, taskId])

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
      {generatePageOpen && (
        <GeneratePage onClose={() => setGeneratePageOpen(false)} />
      )}
      {adminSessionsOpen && (
        <AdminSessionsPage onClose={() => setAdminSessionsOpen(false)} />
      )}

      <aside className={s.sidebar}>
        <h2 className={s.logo}>AI Tool Web</h2>
        <p className={s.subtitle}>Test UI — Scenario Driven</p>

        <button
          className={s.btnSecondary}
          onClick={() => setScenariosPageOpen(true)}
          style={{ marginBottom: 8 }}
        >
          📚 Manage scenarios
        </button>

        <button
          className={s.btnSecondary}
          onClick={() => setGeneratePageOpen(true)}
          style={{ marginBottom: 8 }}
        >
          🤖 Generate YAML (LLM)
        </button>

        {isAdmin && (
          <button
            className={s.btnSecondary}
            onClick={() => setAdminSessionsOpen(true)}
            style={{ marginBottom: 12, borderColor: '#58a6ff', color: '#58a6ff' }}
          >
            🛠 Admin — Sessions
          </button>
        )}

        {scenarioError && (
          <div style={{ color: '#f85149', fontSize: 12, marginBottom: 12 }}>
            {scenarioError}
          </div>
        )}

        <section className={s.section}>
          <label className={s.label}>Session name (optional)</label>
          <input
            className={s.input}
            type="text"
            value={sessionName}
            onChange={e => setSessionName(e.target.value.slice(0, 120))}
            placeholder="VD: Test login QA, Demo cho khách..."
            disabled={isRunning}
            maxLength={120}
          />
        </section>

        <section className={s.section}>
          <label className={s.label}>Run mode</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: isRunning ? 'not-allowed' : 'pointer' }}>
              <input
                type="radio"
                name="runMode"
                value="scenario"
                checked={runMode === 'scenario'}
                onChange={() => setRunMode('scenario')}
                disabled={isRunning}
              />
              <span>📚 Scenario có sẵn</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: isRunning ? 'not-allowed' : 'pointer' }}>
              <input
                type="radio"
                name="runMode"
                value="query"
                checked={runMode === 'query'}
                onChange={() => setRunMode('query')}
                disabled={isRunning}
              />
              <span>💬 Query tự nhiên (LLM gen YAML)</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: isRunning ? 'not-allowed' : 'pointer' }}>
              <input
                type="radio"
                name="runMode"
                value="yaml"
                checked={runMode === 'yaml'}
                onChange={() => setRunMode('yaml')}
                disabled={isRunning}
              />
              <span>📝 Paste YAML inline</span>
            </label>
          </div>
        </section>

        {runMode === 'query' && (
          <>
            <section className={s.section}>
              <label className={s.label}>Query (mô tả task tự nhiên)</label>
              <textarea
                className={s.input}
                value={queryText}
                onChange={e => setQueryText(e.target.value)}
                placeholder="VD: Đăng nhập chang.fpt.net với email và password, sau đó vào lịch sử trò chuyện"
                disabled={isRunning}
                rows={5}
                style={{ resize: 'vertical', fontFamily: 'inherit' }}
              />
            </section>
            <section className={s.section}>
              <label className={s.label}>Site hint (optional)</label>
              <input
                className={s.input}
                type="text"
                value={querySiteHint}
                onChange={e => setQuerySiteHint(e.target.value)}
                placeholder="chang.fpt.net"
                disabled={isRunning}
              />
            </section>
          </>
        )}

        {runMode === 'yaml' && (
          <section className={s.section}>
            <label className={s.label}>YAML inline</label>
            <textarea
              className={s.input}
              value={yamlText}
              onChange={e => setYamlText(e.target.value)}
              placeholder={'id: my_scenario\nname: ...\nstart_url: ...\nsteps:\n  - action: goto\n    url: ...'}
              disabled={isRunning}
              rows={10}
              style={{ resize: 'vertical', fontFamily: 'monospace', fontSize: 11 }}
            />
          </section>
        )}

        {runMode === 'scenario' && (
          <section className={s.section}>
            <label className={s.label}>Scenario</label>
            <select
              className={s.select}
              value={scenarioId}
              onChange={e => setScenarioId(e.target.value)}
              disabled={isRunning || scenarios.length === 0}
            >
              {scenarios.length === 0 && <option value="">(chưa load)</option>}
              {scenarios.map(sc => {
                const tag =
                  sc.source_type === 'builtin' ? ' (builtin)' :
                  sc.source_type === 'cloned'  ? ' (cloned)'  :
                                                  ' (mine)'
                return (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}{tag}
                  </option>
                )
              })}
            </select>
          </section>
        )}

        {/* URL override — chỉ scenario mode mới có spec để check needsUrlOverride */}
        {runMode === 'scenario' && needsUrlOverride && (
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

        {/* Context inputs (unified from inputs[] or context_schema) — chỉ scenario mode */}
        {runMode === 'scenario' && contextInputs.length > 0 && (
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
            disabled={
              isRunning ||
              (runMode === 'scenario' && !currentSpec) ||
              (runMode === 'query' && !queryText.trim()) ||
              (runMode === 'yaml' && !yamlText.trim())
            }
          >
            {runMode === 'query' ? '🤖 LLM gen + Run' :
             runMode === 'yaml'  ? '▶ Run YAML' :
                                    '▶ Chạy Agent'}
          </button>
          <button className={s.btnSecondary} onClick={handleReset}>🔄 Reset</button>
          <button
            className={s.btnSecondary}
            onClick={handleNewTask}
            title="Reset task_id → mô phỏng conversation mới (Sup Agent gen task_id mới)"
          >
            🆕 New task
          </button>
        </div>

        {/* Task info panel — task-centric API status */}
        <div
          style={{
            marginTop: 10,
            padding: 8,
            background: '#0d1117',
            border: '1px solid #30363d',
            borderRadius: 6,
            fontSize: 11,
          }}
        >
          <div style={{ color: '#8b949e', marginBottom: 4 }}>
            Task: <code style={{ color: '#7ee787', fontSize: 10 }}>{taskId}</code>
            {iteration > 0 && (
              <span style={{ color: '#79c0ff', marginLeft: 8 }}>
                · Iter <b>{iteration}</b>
              </span>
            )}
            {cancelledPrev > 0 && (
              <span style={{ color: '#ffa657', marginLeft: 8 }}>
                · Auto-cancelled {cancelledPrev} iter cũ
              </span>
            )}
          </div>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              color: '#8b949e',
              cursor: 'pointer',
              fontSize: 10,
            }}
          >
            <input
              type="checkbox"
              checked={autoCancelPrev}
              onChange={e => setAutoCancelPrev(e.target.checked)}
              style={{ margin: 0 }}
            />
            Auto-cancel prev iterations (default: ON cho user loop, OFF cho A/B test)
          </label>
        </div>

        {isAdmin && (
          <button
            className={s.btnSecondary}
            onClick={handleKillAll}
            disabled={killing}
            style={{
              marginTop: 8,
              width: '100%',
              background: killing ? '#3a1f1f' : '#5a1f1f',
              borderColor: '#8b2c2c',
              color: '#ffb4b4',
            }}
            title="Cancel sessions + clear queue + force worker pod restart (admin only)"
          >
            {killPhase === 'clearing' && '💀 Clearing state…'}
            {killPhase === 'waiting_restart' && '⏳ Waiting pod restart…'}
            {!killPhase && '💀 Kill + Restart Worker'}
          </button>
        )}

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

        {generatedYaml && (
          <div style={{
            margin: '12px 16px',
            background: '#161b22',
            border: '1px solid #30363d',
            borderRadius: 6,
            overflow: 'hidden',
          }}>
            <div style={{
              padding: '10px 14px',
              borderBottom: '1px solid #30363d',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              background: '#0d1117',
            }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>🤖 YAML đã LLM-gen</span>
              <span style={{ fontSize: 11, color: '#8b949e', fontFamily: 'monospace' }}>
                id: {generatedYaml.scenario_id} · {generatedYaml.model_used} ·
                in {generatedYaml.tokens_in} / out {generatedYaml.tokens_out} tokens
              </span>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                <button
                  onClick={handleCopyGeneratedYaml}
                  style={{
                    padding: '4px 10px',
                    background: '#21262d',
                    color: '#c9d1d9',
                    border: '1px solid #30363d',
                    borderRadius: 4,
                    fontSize: 11,
                    cursor: 'pointer',
                  }}
                >
                  📋 Copy
                </button>
                <button
                  onClick={handleEditGeneratedYaml}
                  disabled={isRunning}
                  style={{
                    padding: '4px 10px',
                    background: '#1f6feb',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 4,
                    fontSize: 11,
                    cursor: isRunning ? 'not-allowed' : 'pointer',
                    opacity: isRunning ? 0.5 : 1,
                  }}
                >
                  ✏ Sửa & chạy lại
                </button>
              </div>
            </div>
            <pre style={{
              margin: 0,
              padding: 14,
              fontSize: 11,
              fontFamily: 'monospace',
              color: '#c9d1d9',
              maxHeight: 240,
              overflow: 'auto',
              whiteSpace: 'pre',
            }}>{generatedYaml.yaml}</pre>
          </div>
        )}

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

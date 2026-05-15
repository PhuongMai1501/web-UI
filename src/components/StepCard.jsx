import { useState } from 'react'
import s from './StepCard.module.css'

const ACTION_EMOJI = { click:'👆', type:'⌨️', wait:'⏳', ask:'🙋', done:'✅' }
const ACTION_COLOR = {
  click:'#58a6ff', type:'#3fb950', wait:'#d29922',
  ask:'#f0883e', done:'#56d364', error:'#f85149'
}

export default function StepCard({ step, apiUrl, sessionId, onImageClick }) {
  const [imgSrc, setImgSrc] = useState(null)   // null = chưa load, string = loaded
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const type = step._type || step.action || 'step'
  const action = step.action || type
  const emoji = ACTION_EMOJI[action] || '🔹'
  const color = ACTION_COLOR[action] || '#8b949e'

  const screenshotUrl = step.screenshot_url ? `${apiUrl}${step.screenshot_url}` : null
  const annotatedUrl  = step.annotated_screenshot_url ? `${apiUrl}${step.annotated_screenshot_url}` : null
  const displayUrl    = annotatedUrl || screenshotUrl

  const tryFetch = async (url) => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return URL.createObjectURL(await r.blob())
  }

  const loadImage = async () => {
    if (!displayUrl || loading) return
    setLoading(true)
    setLoadError('')
    try {
      let blobUrl
      try {
        blobUrl = await tryFetch(displayUrl)
      } catch (e) {
        // Annotated 404 → fallback về screenshot thường
        if (displayUrl === annotatedUrl && screenshotUrl) {
          blobUrl = await tryFetch(screenshotUrl)
        } else {
          throw e
        }
      }
      setImgSrc(blobUrl)
    } catch (e) {
      setLoadError(e.message || 'fetch failed')
    }
    setLoading(false)
  }

  const handleImgClick = () => {
    if (imgSrc && onImageClick) {
      onImageClick(imgSrc, `Step ${step.step} — ${action}`)
    }
  }

  return (
    <div className={s.card}>
      {/* Header */}
      <div className={s.header}>
        <span className={s.badge} style={{ borderColor: color, color }}>
          {emoji} Step {step.step} — {action.toUpperCase()}
        </span>
        <span className={s.url}>{step.url_before?.slice(0, 70) || ''}</span>
      </div>

      {/* Body */}
      <div className={s.body}>
        {/* Screenshot column */}
        <div className={s.imgCol}>
          {displayUrl ? (
            imgSrc ? (
              <div className={s.imgWrapper} title="Click để phóng to">
                <img
                  src={imgSrc}
                  alt={`step ${step.step}`}
                  className={s.screenshot}
                  onClick={handleImgClick}
                />
                <div className={s.imgHint}>🔍 Click để phóng to</div>
              </div>
            ) : (
              <>
                <button className={s.loadBtn} onClick={loadImage} disabled={loading}>
                  {loading ? '⏳ Đang tải…' : loadError ? '🔁 Thử lại' : '🖼 Load screenshot'}
                </button>
                {loadError && <div className={s.loadErr}>⚠️ {loadError}</div>}
              </>
            )
          ) : (
            <span className={s.noImg}>no screenshot</span>
          )}
        </div>

        {/* Info column */}
        <div className={s.info}>
          {step.reason && <p className={s.reason}>💬 {step.reason}</p>}
          {step.ref && <p className={s.detail}>Ref: <code>{step.ref}</code></p>}
          {step.text_typed && (
            <p className={s.detail}>
              Text: <code>{step.text_typed === '***' ? '••••••' : step.text_typed}</code>
            </p>
          )}
          {step.url_after && step.url_after !== step.url_before && (
            <p className={s.detail}>
              🌐 <code className={s.urlSmall}>{step.url_before}</code>
              {' → '}
              <code className={s.urlSmall}>{step.url_after}</code>
            </p>
          )}
          {step.message && <p className={s.message}>{step.message}</p>}
          {step.has_error && <p className={s.error}>⚠️ {step.error}</p>}
          {step.visual_fallback_used && <p className={s.meta}>📷 Visual fallback</p>}
          {step.duration_seconds != null && (
            <p className={s.meta}>⏱ {step.duration_seconds}s — {step.total_steps} steps total</p>
          )}
        </div>
      </div>
    </div>
  )
}

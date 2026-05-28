import { useState, useCallback } from 'react'
import { userPost } from '../lib/api'
import s from './GeneratePage.module.css'

const MODEL_OPTIONS = [
  { value: '', label: 'Default (gpt-4o-mini)' },
  { value: 'gpt-4o-mini', label: 'gpt-4o-mini' },
  { value: 'gpt-4o', label: 'gpt-4o (chậm hơn, đắt hơn)' },
]

const EXAMPLE_PRESETS = [
  {
    label: 'QCVN/TCVN download',
    description:
      'Đăng nhập thuvienphapluat.vn (user/pass), click tab "Tiêu Chuẩn Việt Nam" (TCVN), tìm số hiệu QCVN/TCVN, mở văn bản theo tiêu đề, click tab "Tải về" rồi tải bản tiếng Việt và upload file lên CDN.',
    site_hint: 'thuvienphapluat.vn',
  },
  {
    label: 'VBPL download',
    description:
      'Đăng nhập thuvienphapluat.vn, tìm văn bản pháp luật theo số hiệu, mở văn bản theo tiêu đề, tải bản tiếng Việt lên CDN.',
    site_hint: 'thuvienphapluat.vn',
  },
]

export default function GeneratePage({ onClose }) {
  const [description, setDescription] = useState('')
  const [siteHint, setSiteHint] = useState('')
  const [model, setModel] = useState('')

  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const [copied, setCopied] = useState(false)

  const onGenerate = useCallback(async () => {
    const desc = description.trim()
    if (!desc) {
      setError('Vui lòng nhập mô tả task')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    setCopied(false)
    try {
      const body = { description: desc }
      if (siteHint.trim()) body.site_hint = siteHint.trim()
      if (model) body.model = model
      const resp = await userPost('/v1/scenarios/generate', body)
      setResult(resp)
    } catch (err) {
      setError(err.message || 'Generate failed')
    } finally {
      setLoading(false)
    }
  }, [description, siteHint, model])

  const onCopyYaml = useCallback(async () => {
    if (!result?.yaml) return
    try {
      await navigator.clipboard.writeText(result.yaml)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Clipboard không hoạt động')
    }
  }, [result])

  const applyPreset = useCallback((preset) => {
    setDescription(preset.description)
    setSiteHint(preset.site_hint || '')
  }, [])

  return (
    <div className={s.overlay}>
      <div className={s.header}>
        <h2>🤖 Generate YAML scenario từ mô tả</h2>
        <span className={s.spacer} />
        <button className={s.close} onClick={onClose}>×</button>
      </div>

      <div className={s.content}>
        {/* Left — input form */}
        <div className={s.panel}>
          <h3 className={s.panelTitle}>Input</h3>

          <label className={s.label}>
            Mô tả task (tiếng Việt)
            <span className={s.hint}> — càng chi tiết, YAML càng chính xác</span>
          </label>
          <textarea
            className={s.textarea}
            rows={10}
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder={'Ví dụ: "Đăng nhập thuvienphapluat.vn, tìm QCVN 10:2025/BCA, mở văn bản về Bản đồ địa hình, tải bản tiếng Việt"'}
            disabled={loading}
          />

          <label className={s.label}>Site hint (optional)</label>
          <input
            className={s.input}
            value={siteHint}
            onChange={e => setSiteHint(e.target.value)}
            placeholder="vd: thuvienphapluat.vn"
            disabled={loading}
          />

          <label className={s.label}>Model</label>
          <select
            className={s.input}
            value={model}
            onChange={e => setModel(e.target.value)}
            disabled={loading}
          >
            {MODEL_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <div className={s.presetRow}>
            <span className={s.label}>Preset nhanh:</span>
            {EXAMPLE_PRESETS.map(p => (
              <button
                key={p.label}
                className={s.btnPreset}
                onClick={() => applyPreset(p)}
                disabled={loading}
                type="button"
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            className={s.btnGenerate}
            onClick={onGenerate}
            disabled={loading || !description.trim()}
          >
            {loading ? '⏳ Đang sinh YAML…' : '🚀 Generate YAML'}
          </button>

          {error && <div className={s.error}>{error}</div>}
        </div>

        {/* Right — output */}
        <div className={s.panel}>
          <h3 className={s.panelTitle}>Output</h3>

          {!result && !loading && (
            <div className={s.empty}>
              YAML kết quả sẽ hiện ở đây sau khi anh bấm Generate.
            </div>
          )}

          {loading && (
            <div className={s.empty}>⏳ Đang gọi LLM (gpt-4o-mini)…</div>
          )}

          {result && (
            <>
              <div className={s.metaRow}>
                <span className={result.ok ? s.badgeOk : s.badgeFail}>
                  {result.ok ? '✓ OK' : '✗ FAIL'}
                </span>
                <span className={s.metaItem}>model: <code>{result.model_used}</code></span>
                <span className={s.metaItem}>tokens in: <code>{result.tokens_in}</code></span>
                <span className={s.metaItem}>tokens out: <code>{result.tokens_out}</code></span>
                {result.scenario_id_suggestion && (
                  <span className={s.metaItem}>
                    id: <code>{result.scenario_id_suggestion}</code>
                  </span>
                )}
              </div>

              {result.ok && result.yaml && (
                <>
                  <div className={s.toolbarRow}>
                    <span className={s.label}>YAML (paste vào POST /v1/tasks/{'{task_id}'}/run field scenario_yaml)</span>
                    <button className={s.btnSmall} onClick={onCopyYaml} type="button">
                      {copied ? '✓ Đã copy' : '📋 Copy YAML'}
                    </button>
                  </div>
                  <textarea
                    className={s.yamlOut}
                    rows={28}
                    value={result.yaml}
                    readOnly
                  />
                </>
              )}

              {!result.ok && result.errors?.length > 0 && (
                <>
                  <label className={s.label}>Validation errors</label>
                  <ul className={s.errorList}>
                    {result.errors.map((e, i) => (
                      <li key={i}><code>{e}</code></li>
                    ))}
                  </ul>
                </>
              )}

              {!result.ok && result.yaml_raw && (
                <>
                  <label className={s.label}>Raw LLM output (debug)</label>
                  <textarea
                    className={s.yamlOut}
                    rows={20}
                    value={result.yaml_raw}
                    readOnly
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

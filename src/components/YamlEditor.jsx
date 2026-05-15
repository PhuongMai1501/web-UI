import { useState, useCallback } from 'react'
import { userPost } from '../lib/api'
import StepImageHint from './StepImageHint'
import s from './YamlEditor.module.css'

/**
 * YAML textarea + Validate button + error panel.
 * Parent controls `value` (controlled). Bấm Validate gọi /v1/scenarios/validate.
 *
 * Optional props (cho upload ảnh hint):
 *   - scenarioCode: string — vd "user_hiepqn_xxx"
 *   - versionNo:    number — version_no của revision đang xem
 * Khi đủ 2 props → hiện button "📎 Upload ảnh" mở modal StepImageHint.
 */
export default function YamlEditor({
  value, onChange, disabled = false,
  scenarioCode = '', versionNo = null,
}) {
  const [validation, setValidation] = useState(null)   // { parse_ok, validation_ok, errors }
  const [validating, setValidating] = useState(false)
  const [validateError, setValidateError] = useState('')
  const [showImageModal, setShowImageModal] = useState(false)
  const canUploadImage = Boolean(scenarioCode && versionNo)

  const handleValidate = useCallback(async () => {
    setValidating(true)
    setValidateError('')
    setValidation(null)
    try {
      const r = await userPost('/v1/scenarios/validate', { raw_yaml: value })
      setValidation(r)
    } catch (err) {
      setValidateError(err.message)
    } finally {
      setValidating(false)
    }
  }, [value])

  const summary = (() => {
    if (!validation) return null
    if (!validation.parse_ok) return { badge: 'PARSE ERROR', color: '#f85149' }
    if (!validation.validation_ok) return { badge: 'VALIDATION FAILED', color: '#d29922' }
    return { badge: 'VALID', color: '#3fb950' }
  })()

  return (
    <div className={s.wrapper}>
      <div className={s.toolbar}>
        <span className={s.label}>YAML</span>
        <div style={{ flex: 1 }} />
        {canUploadImage && (
          <button
            className={s.btnValidate}
            onClick={() => setShowImageModal(true)}
            disabled={disabled}
            title={`Upload ảnh hint vào revision v${versionNo}`}
            style={{ marginRight: 8 }}
          >
            📎 Upload ảnh
          </button>
        )}
        <button
          className={s.btnValidate}
          onClick={handleValidate}
          disabled={disabled || validating || !value.trim()}
        >
          {validating ? 'Validating…' : '✓ Validate'}
        </button>
      </div>

      <textarea
        className={s.textarea}
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        placeholder={
`id: my_scenario
display_name: Tên scenario
start_url: https://example.com
allowed_domains: [example.com]
inputs:
  - name: keyword
    type: string
    required: true
    source: context
goal: "Tìm {keyword}"
`
        }
        spellCheck={false}
      />

      {validateError && (
        <div className={s.errorPanel}>
          ⚠ {validateError}
        </div>
      )}

      {summary && (
        <div className={s.resultPanel}>
          <span style={{ color: summary.color, fontWeight: 600 }}>
            [{summary.badge}]
          </span>
          <span className={s.hash}>hash: {validation.yaml_hash?.slice(0, 12)}…</span>
          {validation.errors?.length > 0 && (
            <ul className={s.errorList}>
              {validation.errors.map((e, i) => (
                <li key={i}>
                  <code>{e.field}</code>: {e.message}
                  {e.severity === 'warning' && <span className={s.warn}> [warn]</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canUploadImage && (
        <StepImageHint
          open={showImageModal}
          onClose={() => setShowImageModal(false)}
          scenarioCode={scenarioCode}
          versionNo={versionNo}
        />
      )}
    </div>
  )
}

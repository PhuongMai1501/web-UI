import { useState, useEffect, useCallback } from 'react'
import s from './InputFieldModal.module.css'

/**
 * Modal Add/Edit Input Field.
 *
 * Props:
 *   open        : bool
 *   field       : object|null  — null = create, object = edit
 *   onClose     : () => void
 *   onSubmit    : async (body) => void  — caller xử lý POST/PUT + reload
 */
export default function InputFieldModal({ open, field, onClose, onSubmit }) {
  const isEdit = !!field

  const [name, setName] = useState('')
  const [displayLabel, setDisplayLabel] = useState('')
  const [fieldType, setFieldType] = useState('string')
  const [isRequired, setIsRequired] = useState(false)
  const [source, setSource] = useState('context')
  const [defaultValue, setDefaultValue] = useState('')
  const [description, setDescription] = useState('')
  const [placeholder, setPlaceholder] = useState('')
  const [helpText, setHelpText] = useState('')
  const [category, setCategory] = useState('user_input')
  // Phase 2 — Super Agent integration
  const [secretRef, setSecretRef] = useState('')
  const [extractionHint, setExtractionHint] = useState('')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Load values khi mở modal hoặc đổi field
  useEffect(() => {
    if (!open) return
    if (field) {
      setName(field.name || '')
      setDisplayLabel(field.display_label || '')
      setFieldType(field.field_type || 'string')
      setIsRequired(!!field.is_required)
      setSource(field.source || 'context')
      setDefaultValue(field.default_value || '')
      setDescription(field.description || '')
      setPlaceholder(field.placeholder || '')
      setHelpText(field.help_text || '')
      setCategory(field.category || 'user_input')
      setSecretRef(field.secret_ref || '')
      setExtractionHint(field.extraction_hint || '')
    } else {
      // Reset cho create mới
      setName('')
      setDisplayLabel('')
      setFieldType('string')
      setIsRequired(false)
      setSource('context')
      setDefaultValue('')
      setDescription('')
      setPlaceholder('')
      setHelpText('')
      setCategory('user_input')
      setSecretRef('')
      setExtractionHint('')
    }
    setError('')
  }, [open, field])

  const handleSubmit = useCallback(async () => {
    // Client-side validate
    if (!name.trim()) {
      setError('Name không được trống')
      return
    }
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      setError("Name phải lowercase, chỉ chứa a-z, 0-9, _; bắt đầu bằng chữ")
      return
    }
    if (!displayLabel.trim()) {
      setError('Display label không được trống')
      return
    }
    // Phase 2 conditional validation
    if (category === 'credential' && !secretRef.trim()) {
      setError('Category=credential phải có Secret ref (vault path hoặc env://VAR)')
      return
    }

    const body = {
      name: name.trim(),
      display_label: displayLabel.trim(),
      field_type: fieldType,
      is_required: isRequired,
      source: source,
      default_value: defaultValue.trim() || null,
      description: description.trim() || null,
      placeholder: placeholder.trim() || null,
      help_text: helpText.trim() || null,
      category: category,
      secret_ref: secretRef.trim() || null,
      extraction_hint: extractionHint.trim() || null,
      // display_order: 0 → backend auto-assign cho create; giữ existing cho edit
      display_order: isEdit ? (field.display_order ?? 0) : 0,
    }

    setSaving(true)
    setError('')
    try {
      await onSubmit(body)
      onClose()
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setSaving(false)
    }
  }, [
    name, displayLabel, fieldType, isRequired, source, defaultValue,
    description, placeholder, helpText, category, secretRef, extractionHint,
    isEdit, field, onSubmit, onClose,
  ])

  if (!open) return null

  return (
    <div className={s.backdrop} onClick={onClose}>
      <div className={s.modal} onClick={e => e.stopPropagation()}>
        <div className={s.header}>
          <h3>{isEdit ? `✏️ Edit field: ${field.name}` : '➕ Add input field'}</h3>
          <button className={s.close} onClick={onClose}>×</button>
        </div>

        <div className={s.body}>
          {/* Name (key) */}
          <label className={s.fieldLabel}>
            Name (key)
            <span className={s.hint}>lowercase, underscore, dùng làm key trong context dict</span>
          </label>
          <input
            className={s.input}
            placeholder="vd: so_hieu, title_hint, email_recipient"
            value={name}
            onChange={e => setName(e.target.value)}
            disabled={isEdit}  /* khóa name khi edit để tránh phá UNIQUE constraint phức tạp */
          />

          {/* Display label */}
          <label className={s.fieldLabel}>Display label</label>
          <input
            className={s.input}
            placeholder="vd: Số hiệu QCVN"
            value={displayLabel}
            onChange={e => setDisplayLabel(e.target.value)}
          />

          {/* Type + Source + Required + Category — 1 row 4 cột */}
          <div className={s.row4}>
            <div>
              <label className={s.fieldLabel}>Type</label>
              <select
                className={s.input}
                value={fieldType}
                onChange={e => setFieldType(e.target.value)}
              >
                <option value="string">string</option>
                <option value="secret">secret (masked)</option>
                <option value="number">number</option>
                <option value="bool">bool</option>
              </select>
            </div>
            <div>
              <label className={s.fieldLabel}>Source</label>
              <select
                className={s.input}
                value={source}
                onChange={e => setSource(e.target.value)}
              >
                <option value="context">context (request body)</option>
                <option value="ask_user">ask_user (runtime)</option>
              </select>
            </div>
            <div>
              <label className={s.fieldLabel}>Required</label>
              <label className={s.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={isRequired}
                  onChange={e => setIsRequired(e.target.checked)}
                />
                {isRequired ? 'Yes' : 'No'}
              </label>
            </div>
            <div>
              <label className={s.fieldLabel}>
                Category
                <span className={s.hint}>Phase 2 Super Agent</span>
              </label>
              <select
                className={s.input}
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                <option value="user_input">user_input</option>
                <option value="credential">credential</option>
                <option value="config">config</option>
                <option value="system">system</option>
              </select>
            </div>
          </div>

          {/* Description (LLM hint) */}
          <label className={s.fieldLabel}>
            Description
            <span className={s.hint}>LLM Super Agent đọc để extract đúng field từ user query</span>
          </label>
          <textarea
            className={s.textarea}
            rows={2}
            placeholder="vd: Số hiệu QCVN/TCVN — điền vào ô search"
            value={description}
            onChange={e => setDescription(e.target.value)}
          />

          {/* Default + Placeholder — 1 row 2 cột */}
          <div className={s.row2}>
            <div>
              <label className={s.fieldLabel}>Default value</label>
              <input
                className={s.input}
                placeholder="optional"
                value={defaultValue}
                onChange={e => setDefaultValue(e.target.value)}
              />
            </div>
            <div>
              <label className={s.fieldLabel}>Placeholder</label>
              <input
                className={s.input}
                placeholder="vd: QCVN 86"
                value={placeholder}
                onChange={e => setPlaceholder(e.target.value)}
              />
            </div>
          </div>

          {/* Help text */}
          <label className={s.fieldLabel}>Help text (optional)</label>
          <textarea
            className={s.textarea}
            rows={2}
            placeholder="Tooltip hiển thị dưới field trong form runtime"
            value={helpText}
            onChange={e => setHelpText(e.target.value)}
          />

          {/* Phase 2 — Super Agent integration (collapsed mặc định) */}
          <details className={s.advanced} open={!!(secretRef || extractionHint)}>
            <summary className={s.advancedSummary}>
              ⚙️ Advanced — Super Agent integration (Phase 2)
            </summary>

            <label className={s.fieldLabel}>
              Secret ref
              <span className={s.hint}>
                Bắt buộc khi category=credential. Format: <code>vault://path/to/key</code> hoặc <code>env://VAR_NAME</code>.
                Super Agent dùng để lookup giá trị thật, không nhập trực tiếp.
              </span>
            </label>
            <input
              className={s.input}
              placeholder="vd: vault://users/{user_id}/tvpl/username  hoặc  env://SCENARIO_USERNAME"
              value={secretRef}
              onChange={e => setSecretRef(e.target.value)}
              disabled={category !== 'credential'}
            />

            <label className={s.fieldLabel}>
              Extraction hint
              <span className={s.hint}>
                Dùng cho category=user_input. LLM hint giúp Super Agent extract đúng giá trị từ user query.
                Để trống nếu field này luôn được hỏi trực tiếp.
              </span>
            </label>
            <textarea
              className={s.textarea}
              rows={3}
              placeholder='vd: "Extract số hiệu tiêu chuẩn từ query. Format: QCVN/TCVN + số, vd: QCVN 86, TCVN 1234. Nếu user không nói rõ thì trả null."'
              value={extractionHint}
              onChange={e => setExtractionHint(e.target.value)}
              disabled={category === 'credential' || category === 'system'}
            />
          </details>
        </div>

        {error && <div className={s.errorBox}>⚠ {error}</div>}

        <div className={s.footer}>
          <button className={s.btnCancel} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            className={s.btnSave}
            onClick={handleSubmit}
            disabled={saving}
          >
            {saving ? 'Saving…' : (isEdit ? '💾 Save changes' : '➕ Create field')}
          </button>
        </div>
      </div>
    </div>
  )
}

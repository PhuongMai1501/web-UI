import { useState, useEffect, useCallback } from 'react'
import YamlEditor from './YamlEditor'
import { userGet, userPost } from '../lib/api'
import s from './NewScenarioModal.module.css'

/**
 * Modal tạo scenario mới. 3 tabs:
 *   - Paste YAML
 *   - Upload file .yaml
 *   - Clone from builtin
 *
 * On save → POST /v1/scenarios hoặc /v1/scenarios/clone.
 * Trigger onCreated(newDefinition) để parent refresh list.
 */
export default function NewScenarioModal({ open, onClose, onCreated }) {
  const [tab, setTab] = useState('paste')        // 'paste' | 'upload' | 'clone'
  const [yaml, setYaml] = useState('')
  const [displayNameOverride, setDisplayNameOverride] = useState('')
  const [cloneSource, setCloneSource] = useState('')
  const [cloneName, setCloneName] = useState('')
  const [builtins, setBuiltins] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Load builtin list when opening clone tab
  useEffect(() => {
    if (!open || tab !== 'clone') return
    userGet('/v1/scenarios?source_type=builtin')
      .then(setBuiltins)
      .catch(err => setError(`Load builtins: ${err.message}`))
  }, [open, tab])

  // Reset khi close
  useEffect(() => {
    if (!open) {
      setYaml('')
      setDisplayNameOverride('')
      setCloneSource('')
      setCloneName('')
      setError('')
      setTab('paste')
    }
  }, [open])

  const handleUpload = useCallback((e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setYaml(String(reader.result || ''))
    reader.readAsText(file)
  }, [])

  const handleSavePaste = useCallback(async () => {
    setSaving(true)
    setError('')
    try {
      const body = { raw_yaml: yaml }
      if (displayNameOverride.trim()) body.display_name = displayNameOverride.trim()
      const def = await userPost('/v1/scenarios', body)
      onCreated?.(def)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }, [yaml, displayNameOverride, onCreated, onClose])

  const handleSaveClone = useCallback(async () => {
    setSaving(true)
    setError('')
    try {
      const body = { from_scenario_id: cloneSource }
      if (cloneName.trim()) body.new_display_name = cloneName.trim()
      const def = await userPost('/v1/scenarios/clone', body)
      onCreated?.(def)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }, [cloneSource, cloneName, onCreated, onClose])

  if (!open) return null

  return (
    <div className={s.backdrop} onClick={onClose}>
      <div className={s.modal} onClick={e => e.stopPropagation()}>
        <div className={s.header}>
          <h3>➕ New scenario</h3>
          <button className={s.close} onClick={onClose}>×</button>
        </div>

        <div className={s.tabs}>
          {['paste', 'upload', 'clone'].map(t => (
            <button
              key={t}
              className={`${s.tab} ${tab === t ? s.tabActive : ''}`}
              onClick={() => setTab(t)}
            >
              {t === 'paste' ? '📝 Paste YAML'
                : t === 'upload' ? '📁 Upload file'
                : '🌱 Clone from builtin'}
            </button>
          ))}
        </div>

        <div className={s.body}>
          {tab === 'paste' && (
            <>
              <input
                className={s.input}
                placeholder="Display name override (optional, để trống dùng từ YAML)"
                value={displayNameOverride}
                onChange={e => setDisplayNameOverride(e.target.value)}
              />
              <YamlEditor value={yaml} onChange={setYaml} disabled={saving} />
            </>
          )}

          {tab === 'upload' && (
            <>
              <label className={s.fileLabel}>
                Pick a .yaml file:
                <input
                  type="file"
                  accept=".yaml,.yml"
                  onChange={handleUpload}
                  className={s.fileInput}
                />
              </label>
              {yaml && (
                <YamlEditor value={yaml} onChange={setYaml} disabled={saving} />
              )}
            </>
          )}

          {tab === 'clone' && (
            <>
              <label className={s.fieldLabel}>Source builtin:</label>
              <select
                className={s.input}
                value={cloneSource}
                onChange={e => setCloneSource(e.target.value)}
              >
                <option value="">-- Chọn builtin --</option>
                {builtins.map(b => (
                  <option key={b.id} value={b.id}>{b.name} ({b.id})</option>
                ))}
              </select>

              <label className={s.fieldLabel} style={{ marginTop: 12 }}>
                New display name (optional):
              </label>
              <input
                className={s.input}
                placeholder="Auto: {source name} (copy)"
                value={cloneName}
                onChange={e => setCloneName(e.target.value)}
              />
            </>
          )}
        </div>

        {error && <div className={s.errorBox}>⚠ {error}</div>}

        <div className={s.footer}>
          <button className={s.btnCancel} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          {(tab === 'paste' || tab === 'upload') && (
            <button
              className={s.btnSave}
              onClick={handleSavePaste}
              disabled={saving || !yaml.trim()}
            >
              {saving ? 'Saving…' : '💾 Save draft'}
            </button>
          )}
          {tab === 'clone' && (
            <button
              className={s.btnSave}
              onClick={handleSaveClone}
              disabled={saving || !cloneSource}
            >
              {saving ? 'Cloning…' : '🌱 Clone'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

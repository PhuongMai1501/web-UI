import { useState, useEffect, useCallback } from 'react'
import NewScenarioModal from '../components/NewScenarioModal'
import YamlEditor from '../components/YamlEditor'
import InputFieldsTab from '../components/InputFieldsTab'
import {
  userGet, userDelete, userPut, userPost,
  getAdminToken, setAdminToken,
} from '../lib/api'
import s from './ScenariosPage.module.css'

/**
 * Full-screen overlay page quản lý scenarios.
 * Tabs: Mine | Builtin | Archived
 * Mỗi item → bấm mở detail (metadata + revisions).
 */
export default function ScenariosPage({ onClose }) {
  const [tab, setTab] = useState('mine')         // 'mine' | 'builtin' | 'archived'
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)  // scenario id đang xem detail
  const [modalOpen, setModalOpen] = useState(false)
  // Admin elevation
  const [adminInput, setAdminInput] = useState(getAdminToken())
  const [isAdmin, setIsAdmin] = useState(false)
  const [authMsg, setAuthMsg] = useState('')

  const checkAuth = useCallback(async () => {
    try {
      const me = await userGet('/v1/auth/me')
      setIsAdmin(!!me.is_admin)
      setAuthMsg(me.is_admin ? `Admin: ${me.user_id}` : `User: ${me.user_id}`)
    } catch (err) {
      setIsAdmin(false)
      setAuthMsg(err.message || 'Auth check failed')
    }
  }, [])

  useEffect(() => { checkAuth() }, [checkAuth])

  const applyAdminToken = useCallback(() => {
    setAdminToken(adminInput.trim())
    checkAuth()
  }, [adminInput, checkAuth])

  const clearAdminToken = useCallback(() => {
    setAdminToken('')
    setAdminInput('')
    checkAuth()
  }, [checkAuth])

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      let q = ''
      if (tab === 'mine') q = '?source_type=user'
      else if (tab === 'builtin') q = '?source_type=builtin'
      else if (tab === 'archived') q = '?is_archived=true'
      const list = await userGet(`/v1/scenarios${q}`)
      // Phase 1: 'mine' bao gồm cả source_type=cloned của mình
      if (tab === 'mine') {
        const cloned = await userGet('/v1/scenarios?source_type=cloned')
        setItems([...list, ...cloned])
      } else {
        setItems(list)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [tab])

  useEffect(() => { reload() }, [reload])

  const handleArchive = useCallback(async (id) => {
    if (!confirm(`Archive scenario '${id}'?`)) return
    try {
      await userDelete(`/v1/scenarios/${id}`)
      setSelected(null)
      reload()
    } catch (err) {
      alert(`Archive lỗi: ${err.message}`)
    }
  }, [reload])

  return (
    <div className={s.overlay}>
      <div className={s.header}>
        <h2>📚 Manage Scenarios</h2>
        <div style={{ flex: 1 }} />
        <div className={s.adminBox}>
          <input
            type="password"
            placeholder="Admin code"
            value={adminInput}
            onChange={(e) => setAdminInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') applyAdminToken() }}
            className={s.adminInput}
          />
          <button onClick={applyAdminToken} className={s.btnSecondary} title="Apply admin token">
            🔑
          </button>
          {isAdmin && (
            <>
              <span className={s.badgeAdmin} title={authMsg}>ADMIN</span>
              <button onClick={clearAdminToken} className={s.btnSecondary} title="Clear admin">
                ✖
              </button>
            </>
          )}
        </div>
        <button className={s.btnNew} onClick={() => setModalOpen(true)}>
          ➕ New scenario
        </button>
        <button className={s.close} onClick={onClose}>×</button>
      </div>

      <div className={s.tabs}>
        {[
          { k: 'mine', label: '👤 Mine' },
          { k: 'builtin', label: '📦 Builtin' },
          { k: 'archived', label: '🗑 Archived' },
        ].map(({ k, label }) => (
          <button
            key={k}
            className={`${s.tab} ${tab === k ? s.tabActive : ''}`}
            onClick={() => { setTab(k); setSelected(null) }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className={s.content}>
        <div className={s.list}>
          {loading && <div className={s.muted}>Loading…</div>}
          {error && <div className={s.error}>⚠ {error}</div>}
          {!loading && !error && items.length === 0 && (
            <div className={s.muted}>
              {tab === 'mine' ? 'Chưa có scenario nào. Bấm "New scenario" để tạo.' :
               tab === 'archived' ? 'Không có scenario archived.' :
               'Không có builtin.'}
            </div>
          )}
          {items.map(sc => (
            <button
              key={sc.id}
              className={`${s.item} ${selected === sc.id ? s.itemActive : ''}`}
              onClick={() => setSelected(sc.id)}
            >
              <div className={s.itemName}>{sc.name}</div>
              <div className={s.itemMeta}>
                <code>{sc.id}</code>
                {sc.source_type === 'builtin' && <span className={s.badgeBuiltin}>builtin</span>}
                {sc.source_type === 'cloned' && <span className={s.badgeCloned}>cloned</span>}
                {sc.published_revision_id && (
                  <span className={s.badgePub}>pub v{sc.published_revision_id}</span>
                )}
                {!sc.published_revision_id && sc.source_type !== 'builtin' && (
                  <span className={s.badgeDraft}>draft</span>
                )}
                {sc.is_archived && <span className={s.badgeArchived}>archived</span>}
              </div>
            </button>
          ))}
        </div>

        <div className={s.detail}>
          {selected ? (
            <ScenarioDetail
              key={selected}
              scenarioId={selected}
              isAdmin={isAdmin}
              onArchive={handleArchive}
              onRefresh={reload}
            />
          ) : (
            <div className={s.muted}>← Chọn 1 scenario để xem chi tiết</div>
          )}
        </div>
      </div>

      <NewScenarioModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={() => { reload(); setModalOpen(false) }}
      />
    </div>
  )
}


// ── Detail panel ────────────────────────────────────────────────────────────

function ScenarioDetail({ scenarioId, isAdmin, onArchive, onRefresh }) {
  const [detail, setDetail] = useState(null)
  const [revisions, setRevisions] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedRevId, setSelectedRevId] = useState(null)
  const [revContent, setRevContent] = useState(null)
  // Edit mode state
  const [editing, setEditing] = useState(false)
  const [editYaml, setEditYaml] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Tab inside revision detail
  const [revTab, setRevTab] = useState('inputs')  // 'inputs' | 'yaml'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const d = await userGet(`/v1/scenarios/${scenarioId}`)
      setDetail(d)
      const revs = await userGet(`/v1/scenarios/${scenarioId}/revisions`)
      setRevisions(revs)
      // Auto-select published or latest
      const autoRevId = d.published_revision?.id || d.latest_revision?.id
      if (autoRevId) setSelectedRevId(autoRevId)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [scenarioId])

  useEffect(() => { load() }, [load])

  // Reset edit mode khi đổi scenario
  useEffect(() => {
    setEditing(false)
    setEditYaml('')
    setSaveError('')
    setRevTab('inputs')   // reset tab về Inputs khi đổi scenario
  }, [scenarioId])

  // Re-fetch revContent (raw_yaml) — gọi từ InputFieldsTab sau khi mutate
  // để view YAML refresh với auto-gen block mới
  const refreshRevContent = useCallback(() => {
    if (!selectedRevId || !scenarioId) return
    userGet(`/v1/scenarios/${scenarioId}/revisions/${selectedRevId}`)
      .then(setRevContent)
      .catch(err => setError(err.message))
  }, [scenarioId, selectedRevId])

  useEffect(() => {
    if (!selectedRevId || !scenarioId) {
      setRevContent(null)
      return
    }
    userGet(`/v1/scenarios/${scenarioId}/revisions/${selectedRevId}`)
      .then(setRevContent)
      .catch(err => setError(err.message))
  }, [scenarioId, selectedRevId])

  const [publishing, setPublishing] = useState(false)

  const handleActivate = useCallback(async () => {
    if (!selectedRevId) return
    if (!isAdmin) {
      alert('Cần admin code để activate revision.')
      return
    }
    if (!confirm(`Activate revision v${revContent?.version_no}? Production sẽ chạy revision này.`)) return
    setPublishing(true)
    try {
      await userPost(`/v1/scenarios/${scenarioId}/publish`, { revision_id: selectedRevId })
      await load()
      onRefresh?.()
      alert(`✅ Activated revision v${revContent?.version_no}`)
    } catch (err) {
      alert(`Activate lỗi: ${err.message || err}`)
    } finally {
      setPublishing(false)
    }
  }, [selectedRevId, isAdmin, revContent, scenarioId, load, onRefresh])

  const handleStartEdit = useCallback(() => {
    if (!revContent) return
    setEditYaml(revContent.raw_yaml || '')
    setEditing(true)
    setSaveError('')
  }, [revContent])

  const handleCancelEdit = useCallback(() => {
    if (saving) return
    if (editYaml !== (revContent?.raw_yaml || '') &&
        !confirm('Có thay đổi chưa lưu. Hủy?')) return
    setEditing(false)
    setEditYaml('')
    setSaveError('')
  }, [editYaml, revContent, saving])

  const handleSaveEdit = useCallback(async () => {
    if (!editYaml.trim()) {
      setSaveError('YAML rỗng.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const newRev = await userPut(`/v1/scenarios/${scenarioId}`, {
        raw_yaml: editYaml,
      })
      setEditing(false)
      setEditYaml('')
      // Reload detail + select revision mới
      await load()
      setSelectedRevId(newRev.id)
      onRefresh?.()
    } catch (err) {
      // 409 NO_CHANGE: hash trùng revision hiện tại
      if (err.status === 409) {
        setSaveError('Không có thay đổi so với revision hiện tại.')
      } else {
        setSaveError(err.message || 'Save lỗi')
      }
    } finally {
      setSaving(false)
    }
  }, [editYaml, scenarioId, load, onRefresh])

  if (loading) return <div className={s.muted}>Loading…</div>
  if (error) return <div className={s.error}>⚠ {error}</div>
  if (!detail) return null

  const d = detail.definition
  const publishedId = detail.published_revision?.id
  const latestId = detail.latest_revision?.id
  // Builtin chỉ admin sửa được; user scenario owner luôn sửa được
  const canEdit = !d.is_archived && (d.source_type !== 'builtin' || isAdmin)
  const canActivate = isAdmin && selectedRevId && selectedRevId !== publishedId
  const nextVersion = (revisions[0]?.version_no || 0) + 1

  return (
    <div className={s.detailBody}>
      <div className={s.detailHeader}>
        <h3>{d.name}</h3>
        <div className={s.detailActions}>
          {canEdit && !editing && revContent && (
            <button className={s.btnSecondary} onClick={handleStartEdit}>
              ✏️ Edit YAML
            </button>
          )}
          {d.source_type !== 'builtin' && !d.is_archived && !editing && (
            <button className={s.btnDanger} onClick={() => onArchive(d.id)}>
              🗑 Archive
            </button>
          )}
        </div>
      </div>

      <div className={s.metaGrid}>
        <div><span className={s.metaKey}>id:</span> <code>{d.id}</code></div>
        <div><span className={s.metaKey}>source:</span> {d.source_type}</div>
        <div><span className={s.metaKey}>owner:</span> {d.owner_id || '(system)'}</div>
        <div><span className={s.metaKey}>visibility:</span> {d.visibility}</div>
        <div><span className={s.metaKey}>published rev:</span> {publishedId || <em>(chưa publish)</em>}</div>
        <div><span className={s.metaKey}>latest rev:</span> {latestId}</div>
      </div>

      <h4 className={s.sectionTitle}>Revisions</h4>
      <table className={s.revTable}>
        <thead>
          <tr>
            <th>v</th><th>id</th><th>status</th><th>test run</th><th>created_by</th><th>created</th><th></th>
          </tr>
        </thead>
        <tbody>
          {revisions.map(r => (
            <tr
              key={r.id}
              className={selectedRevId === r.id ? s.revRowActive : ''}
              onClick={() => setSelectedRevId(r.id)}
            >
              <td>v{r.version_no}</td>
              <td><code>{r.id}</code></td>
              <td>
                {r.static_validation_status === 'passed' && <span className={s.sPass}>✓ passed</span>}
                {r.static_validation_status === 'failed' && <span className={s.sFail}>✗ failed</span>}
                {r.static_validation_status === 'pending' && <span className={s.sWait}>pending</span>}
              </td>
              <td>{r.last_test_run_status || '—'}</td>
              <td>{r.created_by}</td>
              <td>{new Date(r.created_at).toLocaleString('vi-VN')}</td>
              <td>
                {r.id === publishedId && <span className={s.badgePubTag}>PUB</span>}
                {r.id === latestId && <span className={s.badgeLatestTag}>LATEST</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {revContent && !editing && (
        <>
          <div className={s.revHeader}>
            <h4 className={s.sectionTitle}>
              Revision v{revContent.version_no} content
              {selectedRevId === publishedId && <span className={s.badgePubTag} style={{ marginLeft: 8 }}>ACTIVE</span>}
            </h4>
            {canActivate && revContent.static_validation_status === 'passed' && (
              <button
                className={s.btnSave || s.btnSecondary}
                onClick={handleActivate}
                disabled={publishing}
                title="Set published_revision_id + sync Redis cache"
              >
                {publishing ? 'Activating…' : `✅ Activate v${revContent.version_no}`}
              </button>
            )}
          </div>

          {/* Tab system: Inputs (form) | YAML (text view) */}
          <div className={s.revTabBar}>
            <button
              className={`${s.revTabBtn} ${revTab === 'inputs' ? s.revTabActive : ''}`}
              onClick={() => setRevTab('inputs')}
            >
              📝 Inputs
            </button>
            <button
              className={`${s.revTabBtn} ${revTab === 'yaml' ? s.revTabActive : ''}`}
              onClick={() => setRevTab('yaml')}
            >
              📋 YAML
            </button>
          </div>

          {revTab === 'inputs' && (
            <InputFieldsTab
              scenarioCode={scenarioId}
              versionNo={revContent.version_no}
              onRefresh={refreshRevContent}
            />
          )}

          {revTab === 'yaml' && (
            <pre className={s.yamlView}>{revContent.raw_yaml}</pre>
          )}

          {revContent.static_validation_errors && revContent.static_validation_errors.length > 0 && (
            <div className={s.errorBox}>
              <strong>Validation errors:</strong>
              <ul>
                {revContent.static_validation_errors.map((e, i) => (
                  <li key={i}><code>{e.field}</code>: {e.message}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {editing && (
        <>
          <div className={s.revHeader}>
            <h4 className={s.sectionTitle}>
              ✏️ Edit YAML — sẽ tạo revision v{nextVersion}
            </h4>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className={s.btnCancel || s.btnSecondary}
                onClick={handleCancelEdit}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                className={s.btnSave || s.btnSecondary}
                onClick={handleSaveEdit}
                disabled={saving || !editYaml.trim()}
              >
                {saving ? 'Saving…' : `💾 Save as v${nextVersion}`}
              </button>
            </div>
          </div>
          <YamlEditor
            value={editYaml}
            onChange={setEditYaml}
            disabled={saving}
            scenarioCode={scenarioId}
            versionNo={revContent?.version_no}
          />
          {saveError && <div className={s.errorBox}>⚠ {saveError}</div>}
        </>
      )}
    </div>
  )
}

import { useState, useEffect, useCallback } from 'react'
import InputFieldModal from './InputFieldModal'
import { userGet, userPost, userPut, userDelete } from '../lib/api'
import s from './InputFieldsTab.module.css'

/**
 * Tab Inputs Manager — list + CRUD input fields cho 1 revision.
 *
 * Props:
 *   scenarioCode : string  — vd 'user_hiepqn_check_law_version_qcvn'
 *   versionNo    : number  — vd 17
 *   onRefresh    : () => void  — gọi sau khi mutate để parent reload raw_yaml
 *                                (vì YAML đã được sync ngược từ DB)
 */
export default function InputFieldsTab({ scenarioCode, versionNo, onRefresh }) {
  const [fields, setFields] = useState([])
  const [isDraft, setIsDraft] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editingField, setEditingField] = useState(null)

  const reload = useCallback(async () => {
    if (!scenarioCode || !versionNo) return
    setLoading(true)
    setError('')
    try {
      const data = await userGet(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields`,
      )
      setFields(data.fields || [])
      setIsDraft(!!data.revision_is_draft)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [scenarioCode, versionNo])

  useEffect(() => { reload() }, [reload])

  const handleAddClick = useCallback(() => {
    setEditingField(null)
    setModalOpen(true)
  }, [])

  const handleEditClick = useCallback((field) => {
    setEditingField(field)
    setModalOpen(true)
  }, [])

  const handleSubmit = useCallback(async (body) => {
    if (editingField) {
      // PUT update
      await userPut(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields/${editingField.id}`,
        body,
      )
    } else {
      // POST create
      await userPost(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields`,
        body,
      )
    }
    await reload()
    onRefresh?.()  // parent reload raw_yaml view (đã được DB sync ngược)
  }, [editingField, scenarioCode, versionNo, reload, onRefresh])

  const handleDelete = useCallback(async (field) => {
    if (!confirm(`Xóa field '${field.name}'? Hành động không thể undo.`)) return
    try {
      await userDelete(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields/${field.id}`,
      )
      await reload()
      onRefresh?.()
    } catch (err) {
      alert(`Xóa lỗi: ${err.message}`)
    }
  }, [scenarioCode, versionNo, reload, onRefresh])

  const handleMoveUp = useCallback(async (index) => {
    if (index === 0) return
    const ids = fields.map(f => f.id)
    ;[ids[index - 1], ids[index]] = [ids[index], ids[index - 1]]
    try {
      await userPost(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields/reorder`,
        { ordered_ids: ids },
      )
      await reload()
      onRefresh?.()
    } catch (err) {
      alert(`Reorder lỗi: ${err.message}`)
    }
  }, [fields, scenarioCode, versionNo, reload, onRefresh])

  const handleMoveDown = useCallback(async (index) => {
    if (index >= fields.length - 1) return
    const ids = fields.map(f => f.id)
    ;[ids[index + 1], ids[index]] = [ids[index], ids[index + 1]]
    try {
      await userPost(
        `/v1/scenarios/${scenarioCode}/revisions/${versionNo}/input-fields/reorder`,
        { ordered_ids: ids },
      )
      await reload()
      onRefresh?.()
    } catch (err) {
      alert(`Reorder lỗi: ${err.message}`)
    }
  }, [fields, scenarioCode, versionNo, reload, onRefresh])

  if (loading && fields.length === 0) {
    return <div className={s.muted}>Loading input fields…</div>
  }
  if (error) {
    return <div className={s.errorBox}>⚠ {error}</div>
  }

  return (
    <div className={s.container}>
      <div className={s.header}>
        <div className={s.headerLeft}>
          <span className={s.count}>{fields.length} input fields</span>
          {isDraft ? (
            <span className={s.badgeDraft}>DRAFT — editable</span>
          ) : (
            <span className={s.badgePublished}>PUBLISHED — readonly</span>
          )}
        </div>
        <div className={s.headerRight}>
          {isDraft && (
            <button className={s.btnAdd} onClick={handleAddClick}>
              ➕ Add field
            </button>
          )}
        </div>
      </div>

      {!isDraft && (
        <div className={s.warningBox}>
          ⚠ Revision này đang published — không sửa được. Clone hoặc edit YAML
          để tạo revision mới rồi quản lý fields.
        </div>
      )}

      {fields.length === 0 ? (
        <div className={s.empty}>
          Chưa có input field nào.
          {isDraft && ' Bấm "➕ Add field" để thêm.'}
        </div>
      ) : (
        <table className={s.table}>
          <thead>
            <tr>
              <th style={{ width: 32 }}>#</th>
              <th>Name</th>
              <th>Label</th>
              <th style={{ width: 80 }}>Type</th>
              <th style={{ width: 70 }}>Required</th>
              <th style={{ width: 90 }}>Source</th>
              <th style={{ width: 90 }}>Category</th>
              <th>Description</th>
              <th style={{ width: 140 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f, idx) => (
              <tr key={f.id}>
                <td className={s.cellNum}>{idx + 1}</td>
                <td><code className={s.codeKey}>{f.name}</code></td>
                <td>{f.display_label}</td>
                <td>
                  <span className={`${s.typePill} ${s['type_' + f.field_type]}`}>
                    {f.field_type}
                  </span>
                </td>
                <td className={s.cellCenter}>
                  {f.is_required ? '✓' : ''}
                </td>
                <td className={s.cellMuted}>{f.source}</td>
                <td className={s.cellMuted}>
                  {f.category}
                  {f.secret_ref && (
                    <span
                      className={s.phase2Badge}
                      title={`secret_ref: ${f.secret_ref}`}
                    >🔐</span>
                  )}
                  {f.extraction_hint && (
                    <span
                      className={s.phase2Badge}
                      title={`extraction_hint: ${f.extraction_hint}`}
                    >🤖</span>
                  )}
                </td>
                <td className={s.cellDesc}>
                  {f.description
                    ? (f.description.length > 80
                        ? f.description.slice(0, 80) + '…'
                        : f.description)
                    : <em className={s.dim}>—</em>}
                </td>
                <td className={s.cellActions}>
                  {isDraft && (
                    <>
                      <button
                        className={s.btnIcon}
                        onClick={() => handleMoveUp(idx)}
                        disabled={idx === 0}
                        title="Move up"
                      >▲</button>
                      <button
                        className={s.btnIcon}
                        onClick={() => handleMoveDown(idx)}
                        disabled={idx === fields.length - 1}
                        title="Move down"
                      >▼</button>
                      <button
                        className={s.btnEdit}
                        onClick={() => handleEditClick(f)}
                        title="Edit"
                      >✏️</button>
                      <button
                        className={s.btnDelete}
                        onClick={() => handleDelete(f)}
                        title="Delete"
                      >🗑</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className={s.hintBox}>
        💡 Sau mỗi thay đổi, section <code>inputs:</code> trong YAML của
        revision này tự sync (auto-generated block).
      </div>

      <InputFieldModal
        open={modalOpen}
        field={editingField}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
      />
    </div>
  )
}

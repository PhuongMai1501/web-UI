import { useState, useEffect, useRef, useCallback } from 'react'
import { uploadImage } from '../lib/scenarioImages'
import s from './StepImageHint.module.css'

/**
 * Modal upload ảnh hint cho 1 step của scenario.
 *
 * Props:
 *   - open: boolean — show/hide
 *   - onClose: () => void
 *   - scenarioCode: string — vd "user_hiepqn_npc_dien_login"
 *   - versionNo: number — version_no của revision đang xem (ảnh upload vào rev này)
 *
 * Flow:
 *   1. User chọn file ảnh (PNG/JPG, max 5MB)
 *   2. Preview ảnh + nhập step_index + description
 *   3. Click Upload → POST API → trả CDN URL
 *   4. Hiển thị URL + Copy button → user paste vào YAML editor
 */
export default function StepImageHint({ open, onClose, scenarioCode, versionNo }) {
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [stepIndex, setStepIndex] = useState('')
  const [stepNote, setStepNote] = useState('')
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)        // { id, cdn_url, ... }
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const inputRef = useRef(null)

  // Reset state khi modal đóng/mở
  useEffect(() => {
    if (!open) {
      setFile(null)
      setPreviewUrl('')
      setStepIndex('')
      setStepNote('')
      setUploading(false)
      setResult(null)
      setError('')
      setCopied(false)
    }
  }, [open])

  // Tạo preview URL khi chọn file
  useEffect(() => {
    if (!file) {
      setPreviewUrl('')
      return undefined
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const handleFileChange = useCallback((e) => {
    const f = e.target.files?.[0]
    if (!f) {
      setFile(null)
      return
    }
    // Client-side validation (server cũng check)
    if (!['image/png', 'image/jpeg'].includes(f.type)) {
      setError(`Mime '${f.type}' không hợp lệ. Chỉ chấp nhận PNG/JPG.`)
      setFile(null)
      return
    }
    if (f.size > 5 * 1024 * 1024) {
      setError(`File ${(f.size / 1024 / 1024).toFixed(2)}MB vượt 5MB.`)
      setFile(null)
      return
    }
    setError('')
    setFile(f)
    setResult(null)
  }, [])

  const handleUpload = useCallback(async () => {
    if (!file) {
      setError('Chưa chọn file.')
      return
    }
    if (!scenarioCode || !versionNo) {
      setError('Thiếu scenario_code hoặc version_no.')
      return
    }
    setUploading(true)
    setError('')
    setResult(null)
    try {
      const r = await uploadImage(
        scenarioCode,
        versionNo,
        file,
        stepIndex === '' ? null : Number(stepIndex),
        stepNote.trim() || null,
      )
      setResult(r)
    } catch (err) {
      setError(err.message || 'Upload fail')
    } finally {
      setUploading(false)
    }
  }, [file, scenarioCode, versionNo, stepIndex, stepNote])

  const handleCopy = useCallback(async () => {
    if (!result?.cdn_url) return
    try {
      await navigator.clipboard.writeText(result.cdn_url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copy clipboard fail — anh select thủ công.')
    }
  }, [result])

  const handleReset = useCallback(() => {
    setFile(null)
    setPreviewUrl('')
    setStepIndex('')
    setStepNote('')
    setResult(null)
    setError('')
    setCopied(false)
    if (inputRef.current) inputRef.current.value = ''
  }, [])

  if (!open) return null

  return (
    <div className={s.backdrop} onClick={onClose}>
      <div className={s.modal} onClick={e => e.stopPropagation()}>
        <div className={s.header}>
          <h3>📎 Upload ảnh hint</h3>
          <button className={s.close} onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className={s.body}>
          <div className={s.metaRow}>
            <div className={s.metaCol}>
              <label className={s.label}>Scenario</label>
              <code className={s.code}>{scenarioCode || '(thiếu)'}</code>
            </div>
            <div className={s.metaCol}>
              <label className={s.label}>Revision</label>
              <code className={s.code}>v{versionNo || '(thiếu)'}</code>
            </div>
          </div>

          {!result && (
            <>
              <div className={s.formRow}>
                <label className={s.label}>
                  Step index <span className={s.optional}>(optional)</span>
                </label>
                <input
                  type="number"
                  className={s.input}
                  value={stepIndex}
                  onChange={e => setStepIndex(e.target.value)}
                  placeholder="2"
                  min="0"
                  disabled={uploading}
                />
              </div>

              <div className={s.formRow}>
                <label className={s.label}>
                  Mô tả ngắn <span className={s.optional}>(max 255 ký tự)</span>
                </label>
                <input
                  type="text"
                  className={s.input}
                  value={stepNote}
                  onChange={e => setStepNote(e.target.value.slice(0, 255))}
                  placeholder="vd: Icon menu hamburger ở header"
                  disabled={uploading}
                />
              </div>

              <div className={s.formRow}>
                <label className={s.label}>File ảnh (PNG/JPG, max 5MB)</label>
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className={s.fileInput}
                  onChange={handleFileChange}
                  disabled={uploading}
                />
              </div>

              {previewUrl && (
                <div className={s.previewWrap}>
                  <img src={previewUrl} alt="preview" className={s.preview} />
                  <div className={s.fileInfo}>
                    {file?.name} — {(file?.size / 1024).toFixed(1)} KB
                  </div>
                </div>
              )}
            </>
          )}

          {result && (
            <div className={s.resultBox}>
              <div className={s.resultTitle}>✅ Upload thành công</div>

              <div className={s.resultGrid}>
                <span className={s.resultKey}>Filename:</span>
                <code className={s.resultVal}>{result.filename}</code>

                <span className={s.resultKey}>Size:</span>
                <code className={s.resultVal}>{result.size_bytes} bytes</code>

                <span className={s.resultKey}>SHA256:</span>
                <code className={s.resultVal}>{result.sha256?.slice(0, 16)}…</code>
              </div>

              <label className={s.label} style={{ marginTop: 14 }}>
                CDN URL — paste vào <code>target.image_hint</code> trong YAML:
              </label>
              <div className={s.urlRow}>
                <input
                  className={s.urlInput}
                  value={result.cdn_url}
                  readOnly
                  onFocus={e => e.target.select()}
                />
                <button
                  className={s.btnCopy}
                  onClick={handleCopy}
                >
                  {copied ? '✓ Copied' : '📋 Copy'}
                </button>
              </div>

              <div className={s.snippetWrap}>
                <label className={s.label}>YAML snippet gợi ý:</label>
                <pre className={s.snippet}>
{`target:
  role: link
  text_any: ["..."]
  image_hint: "${result.cdn_url}"
  image_hint_desc: "${stepNote || '<mô tả element>'}"`}
                </pre>
              </div>
            </div>
          )}

          {error && <div className={s.errorBox}>⚠ {error}</div>}
        </div>

        <div className={s.footer}>
          {!result ? (
            <>
              <button
                className={s.btnSecondary}
                onClick={onClose}
                disabled={uploading}
              >
                Hủy
              </button>
              <button
                className={s.btnPrimary}
                onClick={handleUpload}
                disabled={uploading || !file || !scenarioCode || !versionNo}
              >
                {uploading ? 'Uploading…' : '⬆ Upload'}
              </button>
            </>
          ) : (
            <>
              <button
                className={s.btnSecondary}
                onClick={handleReset}
              >
                ⟲ Upload thêm ảnh
              </button>
              <button
                className={s.btnPrimary}
                onClick={onClose}
              >
                ✓ Xong
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

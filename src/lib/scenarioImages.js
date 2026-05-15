// API client cho Visual Hint Image (Phase 1 backend).
// Multipart upload — không dùng userPost (JSON only).

import { API_BASE, USER_ID } from './api'

const ADMIN_TOKEN_KEY = 'chang_admin_token'

function buildHeaders(extra = {}) {
  const h = { 'X-User-Id': USER_ID, ...extra }
  try {
    const tok = localStorage.getItem(ADMIN_TOKEN_KEY)
    if (tok) h['X-Admin-Token'] = tok
  } catch {
    /* ignore */
  }
  return h
}

async function throwIfNotOk(res) {
  if (res.ok) return
  const err = await res.json().catch(() => ({}))
  const e = new Error(`${res.status}: ${err.detail || err.code || res.statusText}`)
  e.status = res.status
  e.body = err
  throw e
}

/**
 * Upload 1 ảnh hint cho 1 revision của scenario.
 *
 * @param {string} scenarioCode  - vd "user_hiepqn_npc_dien_login"
 * @param {number} versionNo     - version_no của revision đã tồn tại
 * @param {File}   file          - File object từ <input type="file">
 * @param {number|null} stepIndex - 0-based step index (optional)
 * @param {string} stepNote      - Mô tả ngắn (max 255 char)
 * @returns {Promise<{id, cdn_url, filename, size_bytes, sha256, ...}>}
 */
export async function uploadImage(scenarioCode, versionNo, file, stepIndex, stepNote) {
  const fd = new FormData()
  fd.append('file', file)
  if (stepIndex !== null && stepIndex !== undefined && stepIndex !== '') {
    fd.append('step_index', String(stepIndex))
  }
  if (stepNote) {
    fd.append('step_note', stepNote)
  }

  const url = `${API_BASE}/v1/scenarios/${encodeURIComponent(scenarioCode)}/revisions/${versionNo}/images`
  const res = await fetch(url, {
    method: 'POST',
    // KHÔNG set Content-Type — browser tự set multipart boundary
    headers: buildHeaders(),
    body: fd,
  })
  await throwIfNotOk(res)
  return res.json()
}

/** List ảnh đã upload cho 1 revision. */
export async function listImages(scenarioCode, versionNo) {
  const url = `${API_BASE}/v1/scenarios/${encodeURIComponent(scenarioCode)}/revisions/${versionNo}/images`
  const res = await fetch(url, { headers: buildHeaders() })
  await throwIfNotOk(res)
  return res.json()
}

/** Xóa 1 ảnh khỏi DB (file MinIO giữ lại — backend chưa GC). */
export async function deleteImage(scenarioCode, versionNo, filename) {
  const url = `${API_BASE}/v1/scenarios/${encodeURIComponent(scenarioCode)}/revisions/${versionNo}/images/${encodeURIComponent(filename)}`
  const res = await fetch(url, { method: 'DELETE', headers: buildHeaders() })
  await throwIfNotOk(res)
  return res.json()
}

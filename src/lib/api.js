// Shared API helper. Dùng X-User-Id header theo Phase 1 mock auth.
// Admin thêm X-Admin-Token (lưu localStorage qua adminToken setter).

export const API_BASE = import.meta.env.VITE_API_BASE || ''
export const USER_ID = import.meta.env.VITE_USER_ID || ''

const ADMIN_TOKEN_KEY = 'chang_admin_token'

export function getAdminToken() {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setAdminToken(token) {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token)
    else localStorage.removeItem(ADMIN_TOKEN_KEY)
  } catch {
    /* ignore quota / disabled storage */
  }
}

function buildHeaders(extra = {}) {
  const h = { 'X-User-Id': USER_ID, ...extra }
  const tok = getAdminToken()
  if (tok) h['X-Admin-Token'] = tok
  return h
}

async function parseError(res) {
  try {
    const err = await res.json()
    return err.detail || err.message || res.statusText
  } catch {
    return res.statusText
  }
}

async function throwIfNotOk(res) {
  if (res.ok) return
  const err = await res.json().catch(() => ({}))
  const e = new Error(`${res.status}: ${err.detail || err.code || res.statusText}`)
  e.status = res.status
  e.body = err
  throw e
}

export async function userGet(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: buildHeaders(),
  })
  if (!res.ok) throw new Error(`${res.status}: ${await parseError(res)}`)
  return res.json()
}

export async function userPost(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  await throwIfNotOk(res)
  return res.status === 204 ? null : res.json()
}

export async function userPut(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'PUT',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  await throwIfNotOk(res)
  return res.json()
}

export async function userDelete(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'DELETE',
    headers: buildHeaders(),
  })
  if (!res.ok) throw new Error(`${res.status}: ${await parseError(res)}`)
}

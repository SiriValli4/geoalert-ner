/**
 * Client for the GeoAlert FastAPI backend (risk, gis, alerts, auth & pilot).
 *
 * Base URL comes from REACT_APP_API_BASE_URL (CRA bakes it in at build time).
 * The backend's CORS_ORIGINS must include this app's origin -- its default,
 * http://localhost:3000, matches `npm start`.
 */

export const API_BASE_URL = (
  process.env.REACT_APP_API_BASE_URL || 'http://localhost:8000/api/v1'
).replace(/\/+$/, '')

const DEFAULT_TIMEOUT_MS = 10_000
const AUTH_STORAGE_KEY = 'geoalert_pilot_auth'

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function getSavedAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function saveAuth(authData) {
  try {
    if (!authData) {
      localStorage.removeItem(AUTH_STORAGE_KEY)
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authData))
    }
  } catch {
    // ignore storage errors
  }
}

function authHeaders(extra = {}) {
  const saved = getSavedAuth()
  if (saved?.access_token) {
    return { ...extra, Authorization: `Bearer ${saved.access_token}` }
  }
  return extra
}

/**
 * POST /auth/login
 */
export async function loginPilot(username, passcode, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, passcode }),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    const data = await res.json()
    saveAuth(data)
    return data
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * GET /auth/pilot-roster
 */
export async function fetchPilotRoster({ signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const res = await fetch(`${API_BASE_URL}/auth/pilot-roster`, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * POST /risk/predict
 */
export async function predictRisk(input, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const res = await fetch(`${API_BASE_URL}/risk/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * GET /gis/layers?layer=...&limit=...
 */
export async function fetchGisLayer(
  layer,
  { limit = 500, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const params = new URLSearchParams({ layer, limit: String(limit) })
    const res = await fetch(`${API_BASE_URL}/gis/layers?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * POST /alerts/dispatch (Protected: requires DISTRICT_OFFICER or SDMA_ADMIN Bearer token)
 */
export async function dispatchAlert(payload, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const res = await fetch(`${API_BASE_URL}/alerts/dispatch`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * GET /hazard-reports
 */
export async function fetchHazardReports({ limit = 100, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const params = new URLSearchParams({ limit: String(limit) })
    const res = await fetch(`${API_BASE_URL}/hazard-reports?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * GET /alerts/history
 */
export async function fetchAlertHistory({ signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)

  try {
    const res = await fetch(`${API_BASE_URL}/alerts/history`, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      const detail = typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`
      throw new ApiError(detail, res.status)
    }
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
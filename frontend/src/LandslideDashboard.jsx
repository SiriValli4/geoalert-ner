/**
 * LandslideDashboard.jsx
 *
 * Emergency operations dashboard for landslide risk monitoring across the
 * North Eastern Region (NER) of India (all 8 states + 10 regional languages).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MapContainer,
  TileLayer,
  GeoJSON,
  Marker,
  Popup,
  Polyline,
  CircleMarker,
  useMap,
} from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet.heat'
import useLiveRiskPolygons from './hooks/useLiveRiskPolygons'
import { riskBandForScore } from './riskBands'
import {
  dispatchAlert,
  fetchAlertHistory,
  fetchGisLayer,
  fetchHazardReports,
  getSavedAuth,
  loginPilot,
  saveAuth,
} from './api/riskApi'
import CitizenReportModal from './components/CitizenReportModal'
import AdminDivisionView from './components/AdminDivisionView'
import { LANGUAGES, TRANSLATIONS } from './i18n/translations'

const NER_CENTER = [26.3, 92.4]
const NER_DEFAULT_ZOOM = 7

const DARK_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const DARK_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'

const RISK_LEVELS = {
  High: { stroke: '#f87171', fill: '#ef4444', badge: 'bg-red-500/20 text-red-300 border-red-500/40' },
  Medium: { stroke: '#fbbf24', fill: '#eab308', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  Low: { stroke: '#4ade80', fill: '#22c55e', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
}

function squarePolygon([lat, lng], halfSize = 0.14) {
  return [
    [
      [lng - halfSize, lat - halfSize],
      [lng + halfSize, lat - halfSize],
      [lng + halfSize, lat + halfSize],
      [lng - halfSize, lat + halfSize],
      [lng - halfSize, lat - halfSize],
    ],
  ]
}

const DISTRICT_SEEDS = [
  { district: 'East Sikkim', state: 'Sikkim', center: [27.33, 88.62], risk_level: 'High', risk_score: 88, conditions: { rainfall_24h_mm: 185, soil_moisture_percent: 82, slope_degree: 38 } },
  { district: 'North Sikkim', state: 'Sikkim', center: [27.51, 88.53], risk_level: 'High', risk_score: 82, conditions: { rainfall_24h_mm: 160, soil_moisture_percent: 78, slope_degree: 44 } },
  { district: 'East Khasi Hills', state: 'Meghalaya', center: [25.57, 91.88], risk_level: 'High', risk_score: 79, conditions: { rainfall_24h_mm: 210, soil_moisture_percent: 80, slope_degree: 32 } },
  { district: 'West Garo Hills', state: 'Meghalaya', center: [25.51, 90.22], risk_level: 'Medium', risk_score: 62, conditions: { rainfall_24h_mm: 115, soil_moisture_percent: 68, slope_degree: 26 } },
  { district: 'Dima Hasao', state: 'Assam', center: [25.17, 93.02], risk_level: 'Medium', risk_score: 58, conditions: { rainfall_24h_mm: 95, soil_moisture_percent: 64, slope_degree: 28 } },
  { district: 'Cachar', state: 'Assam', center: [24.83, 92.78], risk_level: 'Medium', risk_score: 54, conditions: { rainfall_24h_mm: 90, soil_moisture_percent: 61, slope_degree: 22 } },
  { district: 'West Kameng', state: 'Arunachal Pradesh', center: [27.26, 92.4], risk_level: 'Medium', risk_score: 51, conditions: { rainfall_24h_mm: 80, soil_moisture_percent: 58, slope_degree: 35 } },
  { district: 'Papum Pare', state: 'Arunachal Pradesh', center: [27.1, 93.62], risk_level: 'Medium', risk_score: 64, conditions: { rainfall_24h_mm: 120, soil_moisture_percent: 66, slope_degree: 31 } },
  { district: 'Aizawl', state: 'Mizoram', center: [23.73, 92.72], risk_level: 'Medium', risk_score: 46, conditions: { rainfall_24h_mm: 70, soil_moisture_percent: 55, slope_degree: 30 } },
  { district: 'Dhalai', state: 'Tripura', center: [23.85, 91.91], risk_level: 'Medium', risk_score: 49, conditions: { rainfall_24h_mm: 85, soil_moisture_percent: 60, slope_degree: 25 } },
  { district: 'Kohima', state: 'Nagaland', center: [25.67, 94.11], risk_level: 'Low', risk_score: 28, conditions: { rainfall_24h_mm: 35, soil_moisture_percent: 40, slope_degree: 24 } },
  { district: 'Senapati', state: 'Manipur', center: [25.27, 94.02], risk_level: 'Low', risk_score: 22, conditions: { rainfall_24h_mm: 25, soil_moisture_percent: 35, slope_degree: 20 } },
]

export const DEFAULT_RISK_POLYGONS = {
  type: 'FeatureCollection',
  features: DISTRICT_SEEDS.map((d) => ({
    type: 'Feature',
    properties: {
      district: d.district,
      state: d.state,
      risk_level: d.risk_level,
      risk_score: d.risk_score,
      prediction_input: { latitude: d.center[0], longitude: d.center[1], ...d.conditions },
    },
    geometry: { type: 'Polygon', coordinates: squarePolygon(d.center) },
  })),
}

const REPORT_TYPE_META = {
  active_mudslide: { label: 'Active Mudslide', color: '#f97316', symbol: '⚠' },
  blocked_road: { label: 'Blocked Road', color: '#ef4444', symbol: '✕' },
  road_crack: { label: 'Road Crack', color: '#eab308', symbol: '≈' },
  other: { label: 'Other Report', color: '#38bdf8', symbol: '•' },
}

export const DEFAULT_INCIDENT_REPORTS = [
  { id: 'RPT-1042', type: 'active_mudslide', lat: 27.34, lng: 88.6, reporter: 'Field volunteer, Gangtok', description: 'Debris flow across NH10 near the 4th Mile bend, road impassable.', timestamp: '2026-08-28T04:12:00+05:30', verified: true },
  { id: 'RPT-1041', type: 'blocked_road', lat: 25.58, lng: 91.9, reporter: 'District control room, Shillong', description: 'Boulders blocking Shillong-Guwahati road near Nongpoh.', timestamp: '2026-08-28T02:47:00+05:30', verified: true },
  { id: 'RPT-1040', type: 'road_crack', lat: 25.18, lng: 93.0, reporter: 'PWD inspector', description: 'Longitudinal crack widening on hill-cut section, Haflong bypass.', timestamp: '2026-08-27T21:30:00+05:30', verified: false },
  { id: 'RPT-1039', type: 'active_mudslide', lat: 27.5, lng: 88.55, reporter: 'Citizen report (app)', description: 'Slope failure above village access road, North Sikkim.', timestamp: '2026-08-27T19:05:00+05:30', verified: false },
  { id: 'RPT-1038', type: 'blocked_road', lat: 23.75, lng: 92.7, reporter: 'District control room, Aizawl', description: 'Fallen tree and mud across Aizawl-Lunglei highway.', timestamp: '2026-08-27T14:22:00+05:30', verified: true },
]

export const DEFAULT_ROAD_NETWORK = [
  { id: 'ROAD-NH10', name: 'NH10 (Sevoke - Gangtok)', status: 'blocked', coordinates: [[26.9, 88.45], [27.05, 88.5], [27.2, 88.55], [27.33, 88.62]] },
  { id: 'ROAD-SHL-GHY', name: 'Shillong - Guwahati Road', status: 'blocked', coordinates: [[26.14, 91.73], [25.9, 91.8], [25.57, 91.88]] },
  { id: 'ROAD-NH27', name: 'NH27 (Silchar - Haflong)', status: 'at_risk', coordinates: [[24.83, 92.78], [25.0, 92.9], [25.17, 93.02]] },
  { id: 'ROAD-IMP-KHM', name: 'Imphal - Kohima Road', status: 'open', coordinates: [[24.82, 93.94], [25.2, 94.0], [25.67, 94.11]] },
  { id: 'ROAD-AIZ-LGL', name: 'Aizawl - Lunglei Highway', status: 'at_risk', coordinates: [[23.73, 92.72], [23.4, 92.75], [22.88, 92.74]] },
  { id: 'ROAD-NH8-TRP', name: 'NH8 (Agartala - Ambassa - Dharmanagar)', status: 'at_risk', coordinates: [[23.83, 91.28], [23.85, 91.91], [24.37, 92.17]] },
]

export const EVACUATION_CORRIDORS = [
  {
    id: 'EVAC-SIKKIM-1',
    name: 'Melli – Kalimpong – Siliguri Safe Bypass',
    bypassFor: 'NH10 Rangpo Blockage',
    coordinates: [[27.33, 88.62], [27.22, 88.68], [27.06, 88.47], [26.73, 88.43]],
  },
  {
    id: 'EVAC-MEGH-1',
    name: 'Umiam – Jowai – Guwahati Alternate Corridor',
    bypassFor: 'NH6 Nongpoh Blockage',
    coordinates: [[25.57, 91.88], [25.45, 92.20], [25.85, 92.10], [26.14, 91.73]],
  },
  {
    id: 'EVAC-ASSAM-1',
    name: 'Maibang – Lumding Ridge Evacuation Route',
    bypassFor: 'Haflong Hill-Cut Section',
    coordinates: [[25.17, 93.02], [25.30, 93.14], [25.75, 93.17]],
  },
]

export const RELIEF_SHELTERS = [
  { id: 'SHL-1', name: 'Gangtok Indoor Stadium Relief Camp', district: 'East Sikkim', capacity: 850, lat: 27.325, lng: 88.612 },
  { id: 'SHL-2', name: 'Mangan District School Shelter', district: 'North Sikkim', capacity: 450, lat: 27.505, lng: 88.525 },
  { id: 'SHL-3', name: 'NEIGRIHMS Shillong Staging Hub', district: 'East Khasi Hills', capacity: 1200, lat: 25.591, lng: 91.934 },
  { id: 'SHL-4', name: 'Haflong Govt College Safe Zone', district: 'Dima Hasao', capacity: 600, lat: 25.165, lng: 93.015 },
  { id: 'SHL-5', name: 'Ambassa District Relief Hall', district: 'Dhalai (Tripura)', capacity: 500, lat: 23.925, lng: 91.855 },
]

const ROAD_STATUS_STYLE = {
  blocked: { color: '#ef4444', dashArray: '6 5', weight: 5 },
  at_risk: { color: '#f59e0b', dashArray: '2 6', weight: 4 },
  open: { color: '#38bdf8', dashArray: null, weight: 3 },
}

export const DEFAULT_RAINFALL_POINTS = [
  { lat: 27.33, lng: 88.62, intensity: 0.95 },
  { lat: 27.4, lng: 88.58, intensity: 0.8 },
  { lat: 25.57, lng: 91.88, intensity: 0.85 },
  { lat: 25.65, lng: 91.95, intensity: 0.6 },
  { lat: 25.17, lng: 93.02, intensity: 0.55 },
  { lat: 26.14, lng: 91.73, intensity: 0.4 },
  { lat: 23.73, lng: 92.72, intensity: 0.5 },
  { lat: 23.85, lng: 91.91, intensity: 0.52 },
  { lat: 25.67, lng: 94.11, intensity: 0.25 },
  { lat: 27.1, lng: 93.62, intensity: 0.65 },
]

export const DEFAULT_PRIORITY_QUEUE = [
  { id: 'Q-1', name: 'Rangpo - NH10 corridor', type: 'Road', district: 'East Sikkim', riskScore: 91, peopleAtRisk: 1200, status: 'Dispatched', lat: 27.34, lng: 88.6 },
  { id: 'Q-2', name: 'Mawkynrew village cluster', type: 'Village', district: 'East Khasi Hills', riskScore: 84, peopleAtRisk: 3400, status: 'Pending', lat: 25.52, lng: 91.83 },
  { id: 'Q-3', name: 'Chungthang approach road', type: 'Road', district: 'North Sikkim', riskScore: 80, peopleAtRisk: 900, status: 'Pending', lat: 27.5, lng: 88.55 },
  { id: 'Q-4', name: 'Haflong bypass hill-cut', type: 'Road', district: 'Dima Hasao', riskScore: 66, peopleAtRisk: 2100, status: 'Pending', lat: 25.17, lng: 93.02 },
  { id: 'Q-5', name: 'Itanagar - Naharlagun NH415', type: 'Road', district: 'Papum Pare', riskScore: 64, peopleAtRisk: 2800, status: 'Pending', lat: 27.1, lng: 93.62 },
  { id: 'Q-6', name: 'Nongpoh market settlement', type: 'Village', district: 'East Khasi Hills', riskScore: 61, peopleAtRisk: 5200, status: 'Monitoring', lat: 25.9, lng: 91.87 },
  { id: 'Q-7', name: 'Ambassa - Gandacherra stretch', type: 'Road', district: 'Dhalai', riskScore: 49, peopleAtRisk: 1400, status: 'Monitoring', lat: 23.85, lng: 91.91 },
]

const QUICK_PILOT_ACCOUNTS = [
  {
    label: 'Sikkim DDMA Officer',
    username: 'officer.sikkim@sdma.gov.in',
    passcode: 'sikkim2026',
    role: 'DISTRICT_OFFICER',
  },
  {
    label: 'Meghalaya DDMA Officer',
    username: 'officer.meghalaya@sdma.gov.in',
    passcode: 'shillong2026',
    role: 'DISTRICT_OFFICER',
  },
  {
    label: 'Pan-NER SDMA Admin',
    username: 'admin.ner@ndma.gov.in',
    passcode: 'neradmin2026',
    role: 'SDMA_ADMIN',
  },
]

function mapBackendHazardType(hazardType) {
  const normalized = String(hazardType || '').toLowerCase()
  if (normalized === 'road_blockage') return 'blocked_road'
  if (normalized === 'crack') return 'road_crack'
  if (normalized === 'landslide') return 'active_mudslide'
  return 'other'
}

function formatTimeAgo(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime()
  const hrs = diffMs / 3_600_000
  if (hrs < 1) return `${Math.max(1, Math.round(hrs * 60))}m ago`
  if (hrs < 24) return `${Math.round(hrs)}h ago`
  return `${Math.round(hrs / 24)}d ago`
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

function districtPopupHtml(props) {
  const { district, state, risk_level: riskLevel, risk_score: riskScore, risk_source: source, prediction } = props
  const sourceLine =
    source === 'model'
      ? `AI prediction${prediction?.model_type ? ` &middot; ${escapeHtml(prediction.model_type)}` : ''}`
      : source === 'sample'
        ? 'Sample data (risk API unavailable)'
        : ''
  const factors = (prediction?.top_factors || [])
    .map((f) => `<li style="margin:2px 0">${escapeHtml(f.explanation)}</li>`)
    .join('')

  return `<div style="font-family:inherit;max-width:260px">
      <strong>${escapeHtml(district)}</strong><br/>
      <span style="opacity:.75">${escapeHtml(state)}</span><br/>
      Risk level: <strong>${escapeHtml(riskLevel)}</strong> (score ${escapeHtml(riskScore)})
      ${sourceLine ? `<div style="margin-top:4px;font-size:.8em;opacity:.7">${sourceLine}</div>` : ''}
      ${factors ? `<ul style="margin:6px 0 0;padding-left:16px;font-size:.85em">${factors}</ul>` : ''}
    </div>`
}

const CONNECTION_STATUS = {
  live: { dot: 'bg-emerald-400 animate-pulse', label: 'Live AI risk' },
  loading: { dot: 'bg-sky-400 animate-pulse', label: 'Connecting to risk API…' },
  partial: { dot: 'bg-amber-400', label: 'Partial: some districts unavailable' },
  offline: { dot: 'bg-red-500', label: 'Risk API offline' },
  disabled: { dot: 'bg-slate-500', label: 'Sample data' },
}

function formatClock(date) {
  return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
}

function ConnectionStatus({ status, lastUpdated, error, onRefresh }) {
  const meta = CONNECTION_STATUS[status] || CONNECTION_STATUS.disabled
  let detail = null
  if (status === 'offline' || status === 'partial') {
    detail = lastUpdated ? `showing last update ${formatClock(lastUpdated)}` : 'showing sample data'
  } else if (status === 'live' && lastUpdated) {
    detail = `updated ${formatClock(lastUpdated)}`
  }

  return (
    <div className="flex items-center gap-2 text-xs text-slate-400" title={error || undefined}>
      <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
      <span>
        {meta.label}
        {detail && <span className="text-slate-500"> &middot; {detail}</span>}
      </span>
      {status !== 'disabled' && status !== 'loading' && (
        <button
          type="button"
          onClick={onRefresh}
          className="ml-1 rounded-md border border-slate-700 px-2 py-0.5 text-slate-300 hover:border-sky-500 hover:text-sky-300"
        >
          Refresh
        </button>
      )}
    </div>
  )
}

function reportDivIcon(type) {
  const meta = REPORT_TYPE_META[type] || REPORT_TYPE_META.other
  return L.divIcon({
    className: 'landslide-dashboard-report-marker',
    html: `<div style="
        width:26px;height:26px;border-radius:9999px;
        background:${meta.color};border:2px solid rgba(15,23,42,0.9);
        box-shadow:0 0 0 2px rgba(255,255,255,0.65), 0 2px 6px rgba(0,0,0,0.5);
        display:flex;align-items:center;justify-content:center;
        color:#0f172a;font-size:13px;font-weight:700;line-height:1;
      ">${meta.symbol}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14],
  })
}

function shelterDivIcon() {
  return L.divIcon({
    className: 'landslide-dashboard-shelter-marker',
    html: `<div style="
        width:26px;height:26px;border-radius:8px;
        background:#10b981;border:2px solid #064e3b;
        box-shadow:0 0 0 2px rgba(255,255,255,0.7), 0 2px 6px rgba(0,0,0,0.5);
        display:flex;align-items:center;justify-content:center;
        color:#fff;font-size:13px;font-weight:700;line-height:1;
      ">✚</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14],
  })
}

function riskPolygonStyle(feature) {
  const level = RISK_LEVELS[feature?.properties?.risk_level] ? feature.properties.risk_level : 'Low'
  const palette = RISK_LEVELS[level]
  return {
    color: palette.stroke,
    weight: 2,
    fillColor: palette.fill,
    fillOpacity: 0.32,
  }
}

const GEOLOGY_COLORS = [
  '#38bdf8', '#a78bfa', '#f472b6', '#34d399',
  '#fbbf24', '#fb923c', '#60a5fa', '#c084fc',
]

function geologyPolygonStyle(feature) {
  const idx = Number(feature?.properties?.index ?? 0)
  const color = GEOLOGY_COLORS[Math.abs(idx) % GEOLOGY_COLORS.length]
  return {
    color,
    weight: 1.5,
    dashArray: '4 3',
    fillColor: color,
    fillOpacity: 0.14,
  }
}

function landslideHistoryStyle() {
  return {
    color: '#f43f5e',
    weight: 2,
    fillColor: '#e11d48',
    fillOpacity: 0.5,
  }
}

function historyLandslidePopupHtml(props) {
  const title = props.name || 'Historical Landslide'
  const slope = props.slope != null ? `${Number(props.slope).toFixed(1)}°` : 'N/A'
  const elev = props.elevation != null ? `${Math.round(Number(props.elevation))} m` : 'N/A'
  const area = props.area != null ? `${Math.round(Number(props.area)).toLocaleString('en-IN')} m²` : 'N/A'
  return `<div style="font-family:inherit;max-width:250px">
    <strong style="color:#be123c">${escapeHtml(title)}</strong><br/>
    <span style="opacity:.75">${escapeHtml(props.extent || 'Sikkim Inventory')}${props.descriptio ? ` &middot; ${escapeHtml(props.descriptio)}` : ''}</span>
    <div style="margin-top:6px;font-size:.85em;line-height:1.45">
      <div><strong>Geology:</strong> ${escapeHtml(props.geology || 'N/A')}</div>
      <div><strong>Slope:</strong> ${escapeHtml(slope)} &middot; <strong>Elev:</strong> ${escapeHtml(elev)}</div>
      <div><strong>Scar Area:</strong> ${escapeHtml(area)}</div>
    </div>
  </div>`
}

function geologyPopupHtml(props) {
  const area = props.area != null ? `${Number(props.area).toLocaleString('en-IN')} km²` : 'N/A'
  return `<div style="font-family:inherit;max-width:220px">
    <strong>Geological Zone: ${escapeHtml(props.name || 'Unknown')}</strong><br/>
    <span style="font-size:.85em;opacity:.8">Mapped Area: ${escapeHtml(area)}</span>
  </div>`
}

function RainfallHeatLayer({ points, visible }) {
  const map = useMap()

  useEffect(() => {
    if (!visible || !points?.length) return undefined

    const heatLayer = L.heatLayer(
      points.map((p) => [p.lat, p.lng, p.intensity]),
      { radius: 32, blur: 24, maxZoom: 10, minOpacity: 0.25, gradient: { 0.2: '#1d4ed8', 0.5: '#22c55e', 0.75: '#eab308', 1: '#ef4444' } },
    )
    heatLayer.addTo(map)
    return () => {
      map.removeLayer(heatLayer)
    }
  }, [map, points, visible])

  return null
}

function MapSizeSync() {
  const map = useMap()
  useEffect(() => {
    const invalidate = () => map.invalidateSize()
    const id = window.setTimeout(invalidate, 150)
    window.addEventListener('resize', invalidate)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('resize', invalidate)
    }
  }, [map])
  return null
}

function StatCard({ label, value, accentClass }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${accentClass}`}>{value}</p>
    </div>
  )
}

function FilterToggle({ label, description, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg px-2 py-2 hover:bg-slate-800/60">
      <span>
        <span className="block text-sm font-medium text-slate-200">{label}</span>
        {description && <span className="block text-xs text-slate-500">{description}</span>}
      </span>
      <span
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-emerald-500' : 'bg-slate-700'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-0.5'}`}
        />
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

function RiskLegend() {
  return (
    <div className="flex flex-wrap gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs">
      {Object.entries(RISK_LEVELS).map(([level, palette]) => (
        <span key={level} className="flex items-center gap-1.5 text-slate-300">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: palette.fill }} />
          {level}
        </span>
      ))}
      <span className="flex items-center gap-1.5 text-emerald-300">
        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
        Safe Corridor
      </span>
    </div>
  )
}

const STATUS_STYLE = {
  Pending: 'bg-slate-700/60 text-slate-200',
  Dispatched: 'bg-sky-500/20 text-sky-300 border border-sky-500/40',
  Monitoring: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
  Resolved: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
}

function PriorityQueueTable({ items, onLocate, onDispatch, dispatchingId, lastAlert }) {
  const sorted = useMemo(() => [...items].sort((a, b) => b.riskScore - a.riskScore), [items])

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-200">Emergency Priority Queue</h2>
          <span className="text-xs text-slate-500">{sorted.length} locations &middot; sorted by AI risk score</span>
        </div>
        {lastAlert && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200">
            <strong>{lastAlert.alert_id}</strong> sent via <span className="font-mono font-semibold">{lastAlert.channel_used}</span>:{' '}
            <span className="font-mono text-slate-300">{lastAlert.ussd_payload}</span>
            {lastAlert.dispatched_by && (
              <span className="ml-2 text-emerald-300">({lastAlert.dispatched_by})</span>
            )}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">#</th>
              <th className="px-4 py-2 font-medium">Location</th>
              <th className="px-4 py-2 font-medium">District</th>
              <th className="px-4 py-2 font-medium">Risk Score</th>
              <th className="px-4 py-2 font-medium">People at Risk</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {sorted.map((item, i) => {
              const band = riskBandForScore(item.riskScore)
              const isBusy = dispatchingId === item.id
              return (
                <tr key={item.id} className="text-slate-300 hover:bg-slate-800/50">
                  <td className="px-4 py-2 text-slate-500">{i + 1}</td>
                  <td className="px-4 py-2">
                    <span className="font-medium text-slate-100">{item.name}</span>
                    <span className="ml-2 text-xs text-slate-500">{item.type}</span>
                  </td>
                  <td className="px-4 py-2 text-slate-400">{item.district}</td>
                  <td className="px-4 py-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold ${RISK_LEVELS[band].badge}`}>
                      {item.riskScore}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-slate-400">{item.peopleAtRisk.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[item.status] || STATUS_STYLE.Pending}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onLocate?.(item)}
                        className="rounded-md border border-slate-700 px-2 py-1 text-xs font-medium text-slate-300 hover:border-sky-500 hover:text-sky-300"
                      >
                        Locate
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onDispatch?.(item)}
                        className="rounded-md border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/30 disabled:opacity-50"
                      >
                        {isBusy ? 'Sending…' : 'Dispatch'}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function PilotLoginModal({ isOpen, targetTab, onClose, onAuthenticated }) {
  const [username, setUsername] = useState('officer.sikkim@sdma.gov.in')
  const [passcode, setPasscode] = useState('sikkim2026')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (!isOpen) return null

  async function handleSubmit(e) {
    e.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const authData = await loginPilot(username, passcode)
      onAuthenticated(authData, targetTab)
      onClose()
    } catch (err) {
      setError(err.message || 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">NER Responder Role Authentication</h2>
            <p className="text-xs text-slate-400">
              Sign in with SDMA / DDMA credentials to unlock Command &amp; Alert Dispatch
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Quick Pilot Presets (8-State NER Roster)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PILOT_ACCOUNTS.map((acct) => (
              <button
                key={acct.username}
                type="button"
                onClick={() => {
                  setUsername(acct.username)
                  setPasscode(acct.passcode)
                  setError('')
                }}
                className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-sky-300 hover:border-sky-500"
              >
                {acct.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-300">Official Responder ID</label>
            <input
              type="email"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Pilot Passcode</label>
            <input
              type="password"
              required
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {submitting ? 'Authenticating…' : 'Authenticate Role'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function LandslideDashboard({
  riskPolygons = DEFAULT_RISK_POLYGONS,
  incidentReports = DEFAULT_INCIDENT_REPORTS,
  roadNetwork = DEFAULT_ROAD_NETWORK,
  rainfallPoints = DEFAULT_RAINFALL_POINTS,
  priorityQueue = DEFAULT_PRIORITY_QUEUE,
  center = NER_CENTER,
  zoom = NER_DEFAULT_ZOOM,
  liveRisk = true,
  riskRefreshMs = 5 * 60_000,
}) {
  const [lang, setLang] = useState('en')
  const t = TRANSLATIONS[lang] || TRANSLATIONS.en

  const [activeRole, setActiveRole] = useState('officer') // 'officer' | 'admin' | 'citizen'
  const [authSession, setAuthSession] = useState(() => getSavedAuth())
  const [loginModalOpen, setLoginModalOpen] = useState(false)
  const [pendingTab, setPendingTab] = useState('officer')
  const [showRainfall, setShowRainfall] = useState(false)
  const [showRoads, setShowRoads] = useState(true)
  const [showEvacCorridors, setShowEvacCorridors] = useState(true)
  const [showReports, setShowReports] = useState(true)
  const [showHistoricalLandslides, setShowHistoricalLandslides] = useState(true)
  const [showNerGsiPoints, setShowNerGsiPoints] = useState(true)
  const [showGeologyZones, setShowGeologyZones] = useState(false)
  const [historicalLandslides, setHistoricalLandslides] = useState(null)
  const [nerGsiPoints, setNerGsiPoints] = useState(null)
  const [geologyZones, setGeologyZones] = useState(null)
  const [queueItems, setQueueItems] = useState(priorityQueue)
  const [dispatchingId, setDispatchingId] = useState(null)
  const [lastAlert, setLastAlert] = useState(null)
  const [reports, setReports] = useState(incidentReports)
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)
  const mapRef = useRef(null)

  function handleTabChange(nextTab) {
    if (nextTab === 'citizen') {
      setActiveRole('citizen')
      return
    }
    const role = authSession?.user?.role
    const hasAccess =
      nextTab === 'officer'
        ? role === 'DISTRICT_OFFICER' || role === 'SDMA_ADMIN'
        : role === 'SDMA_ADMIN'
    if (hasAccess) {
      setActiveRole(nextTab)
    } else {
      setPendingTab(nextTab)
      setLoginModalOpen(true)
    }
  }

  function handleLogout() {
    saveAuth(null)
    setAuthSession(null)
    setActiveRole('citizen')
  }

  useEffect(() => {
    setQueueItems(priorityQueue)
  }, [priorityQueue])

  useEffect(() => {
    setReports(incidentReports)
  }, [incidentReports])

  useEffect(() => {
    const controller = new AbortController()

    fetchGisLayer('landslides_polygons', { limit: 500, signal: controller.signal })
      .then(setHistoricalLandslides)
      .catch((err) => {
        if (err.name !== 'AbortError') console.warn('Historical landslides layer unavailable:', err.message)
      })

    fetchGisLayer('landslides_points', { limit: 1500, signal: controller.signal })
      .then(setNerGsiPoints)
      .catch((err) => {
        if (err.name !== 'AbortError') console.warn('Pan-NER GSI points layer unavailable:', err.message)
      })

    fetchGisLayer('geology', { limit: 200, signal: controller.signal })
      .then(setGeologyZones)
      .catch((err) => {
        if (err.name !== 'AbortError') console.warn('Geology layer unavailable:', err.message)
      })

    fetchHazardReports({ limit: 100, signal: controller.signal })
      .then((dbRows) => {
        if (!Array.isArray(dbRows) || dbRows.length === 0) return
        const mapped = dbRows.map((row) => ({
          id: `DB-${String(row.id).slice(0, 6).toUpperCase()}`,
          type: mapBackendHazardType(row.hazard_type),
          lat: Number(row.latitude),
          lng: Number(row.longitude),
          reporter: 'Citizen Field Report (PostGIS)',
          description: row.notes || `${row.hazard_type} field submission`,
          timestamp: row.reported_at || row.created_at || new Date().toISOString(),
          verified: row.status === 'verified',
        }))
        setReports((prev) => {
          const existingIds = new Set(mapped.map((m) => m.id))
          return [...mapped, ...prev.filter((p) => !existingIds.has(p.id))]
        })
      })
      .catch((err) => {
        if (err.name !== 'AbortError') console.warn('Persisted hazard reports unavailable:', err.message)
      })

    fetchAlertHistory({ signal: controller.signal })
      .then((historyRows) => {
        if (!Array.isArray(historyRows) || historyRows.length === 0) return
        setLastAlert(historyRows[0])
        const dispatchedLocations = new Set(
          historyRows.map((h) => String(h.location || '').toLowerCase()),
        )
        setQueueItems((prev) =>
          prev.map((row) =>
            dispatchedLocations.has(row.name.toLowerCase())
              ? { ...row, status: 'Dispatched' }
              : row,
          ),
        )
      })
      .catch((err) => {
        if (err.name !== 'AbortError') console.warn('Persisted alert history unavailable:', err.message)
      })

    return () => controller.abort()
  }, [])

  const {
    polygons: displayedRiskPolygons,
    status: riskStatus,
    lastUpdated: riskUpdatedAt,
    error: riskError,
    refresh: refreshRisk,
  } = useLiveRiskPolygons(riskPolygons, { enabled: liveRisk, refreshMs: riskRefreshMs })

  const stats = useMemo(() => {
    const highRiskDistricts = displayedRiskPolygons.features.filter((f) => f.properties.risk_level === 'High').length
    const blockedHighways = roadNetwork.filter((r) => r.status === 'blocked').length
    const activeFieldReports = reports.length
    return { highRiskDistricts, blockedHighways, activeFieldReports }
  }, [displayedRiskPolygons, roadNetwork, reports])

  function handleLocate(item) {
    mapRef.current?.flyTo([item.lat, item.lng], 11, { duration: 0.8 })
  }

  async function handleDispatch(item) {
    if (!authSession?.access_token) {
      setPendingTab('officer')
      setLoginModalOpen(true)
      return
    }
    setDispatchingId(item.id)
    try {
      const res = await dispatchAlert({
        location: item.name,
        district: item.district,
        risk_score: item.riskScore,
        people_at_risk: item.peopleAtRisk,
        language: lang,
      })
      setLastAlert(res)
      setQueueItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, status: 'Dispatched' } : row)),
      )
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        setPendingTab('officer')
        setLoginModalOpen(true)
        return
      }
      const fallbackUssd = `*112*GEO*${lang.toUpperCase()}*${item.riskScore}*${item.name.slice(0, 22)}#`
      setLastAlert({
        alert_id: 'LOCAL-USSD',
        channel_used: 'USSD_FALLBACK',
        ussd_payload: fallbackUssd,
      })
      setQueueItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, status: 'Dispatched' } : row)),
      )
    } finally {
      setDispatchingId(null)
    }
  }

  function handleReportSubmitted(payload) {
    const { apiResponse, savedReport, formValues } = payload
    const detectedClass = apiResponse?.hazard_class || 'other'
    const validType = REPORT_TYPE_META[detectedClass] ? detectedClass : 'other'
    const lat = Number(savedReport?.latitude ?? formValues.latitude) || 27.1774
    const lng = Number(savedReport?.longitude ?? formValues.longitude) || 88.5335

    const newPin = {
      id: savedReport?.id
        ? `DB-${String(savedReport.id).slice(0, 6).toUpperCase()}`
        : `RPT-${Math.floor(1050 + Math.random() * 900)}`,
      type: validType,
      lat,
      lng,
      reporter: `Citizen Upload (${formValues.locationName})`,
      description:
        savedReport?.notes ||
        formValues.notes ||
        `YOLOv8 screened (${apiResponse?.hazard_detected ? detectedClass.replace('_', ' ') : 'no hazard'})`,
      timestamp: savedReport?.reported_at || new Date().toISOString(),
      verified: Boolean(apiResponse?.hazard_detected),
    }

    setReports((prev) => [newPin, ...prev])
    if (activeRole === 'officer') {
      mapRef.current?.flyTo([lat, lng], 11, { duration: 0.8 })
    }
  }

  function handleVerifyReport(reportId) {
    setReports((prev) =>
      prev.map((r) => (r.id === reportId ? { ...r, verified: true } : r)),
    )
  }

  function handleEscalateToQueue(report) {
    const newQueueItem = {
      id: `Q-${Math.floor(10 + Math.random() * 90)}`,
      name: report.description.slice(0, 32),
      type: 'Road',
      district: 'Citizen Escalated',
      riskScore: report.verified ? 89 : 76,
      peopleAtRisk: 1500,
      status: 'Pending',
      lat: report.lat,
      lng: report.lng,
    }
    setQueueItems((prev) => [newQueueItem, ...prev])
    setActiveRole('officer')
  }

  function onEachDistrictFeature(feature, layer) {
    layer.bindPopup(districtPopupHtml(feature.properties))
    layer.on({
      mouseover: (e) => e.target.setStyle({ fillOpacity: 0.55 }),
      mouseout: (e) => e.target.setStyle({ fillOpacity: 0.32 }),
    })
  }

  return (
    <div className="flex h-screen w-full flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap shrink-0 items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/80 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-50">{t.appTitle}</h1>
          <p className="text-xs text-slate-500">{t.appSubtitle}</p>
        </div>

        {/* Role Switcher Tabs */}
        <div className="flex items-center rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs">
          {[
            { id: 'officer', label: t.officerTab },
            { id: 'admin', label: t.adminTab },
            { id: 'citizen', label: t.citizenTab },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${
                activeRole === tab.id
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {/* 10-Language Selector */}
          <select
            aria-label="Select Language"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500 focus:outline-none"
          >
            {LANGUAGES.map((item) => (
              <option key={item.code} value={item.code}>
                🌐 {item.label} ({item.region})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setIsReportModalOpen(true)}
            className="rounded-lg border border-rose-500/60 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-500"
          >
            {t.reportHazardBtn}
          </button>

          {authSession?.user ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs">
              <span className="font-semibold text-emerald-300">{authSession.user.role}</span>
              <span className="hidden text-slate-300 sm:inline">&middot; {authSession.user.state}</span>
              <button
                type="button"
                onClick={handleLogout}
                className="ml-1 text-[11px] text-slate-400 underline hover:text-white"
              >
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPendingTab('officer')
                setLoginModalOpen(true)
              }}
              className="rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30"
            >
              Officer Sign In
            </button>
          )}

          <ConnectionStatus
            status={riskStatus}
            lastUpdated={riskUpdatedAt}
            error={riskError}
            onRefresh={refreshRisk}
          />
        </div>
      </header>

      {/* VIEW 1: ADMIN DIVISION PORTAL */}
      {activeRole === 'admin' && (
        <AdminDivisionView
          riskPolygons={displayedRiskPolygons}
          reports={reports}
          queueItems={queueItems}
          onVerifyReport={handleVerifyReport}
          onEscalateToQueue={handleEscalateToQueue}
        />
      )}

      {/* VIEW 2: CITIZEN PUBLIC PORTAL */}
      {activeRole === 'citizen' && (
        <div className="flex-1 overflow-y-auto bg-slate-950 p-6">
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="rounded-2xl border border-rose-500/40 bg-gradient-to-br from-slate-900 to-rose-950/30 p-6 text-center">
              <h2 className="text-xl font-bold text-white">{t.citizenHeroTitle}</h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-slate-300">
                {t.citizenHeroSub}
              </p>
              <button
                type="button"
                onClick={() => setIsReportModalOpen(true)}
                className="mt-4 rounded-xl bg-rose-600 px-6 py-3 text-sm font-semibold text-white shadow-lg hover:bg-rose-500"
              >
                {t.citizenSnapBtn}
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                {t.advisoriesTitle}
              </h3>
              <div className="mt-3 space-y-3">
                {roadNetwork.map((road) => (
                  <div
                    key={road.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3"
                  >
                    <span className="font-medium text-slate-100">{road.name}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                        road.status === 'blocked'
                          ? 'bg-red-500/20 text-red-300'
                          : road.status === 'at_risk'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {road.status.replace('_', ' ')}
                    </span>
                  </div>
                ))}
                {EVACUATION_CORRIDORS.map((corridor) => (
                  <div
                    key={corridor.id}
                    className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-3"
                  >
                    <div>
                      <span className="font-medium text-emerald-200">{corridor.name}</span>
                      <span className="block text-xs text-slate-400">Bypass for {corridor.bypassFor}</span>
                    </div>
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold uppercase text-emerald-300">
                      {t.safeEvacBadge}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: OFFICER COMMAND DASHBOARD (DEFAULT) */}
      {activeRole === 'officer' && (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-800 bg-slate-900/40 p-4">
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Live Stats</h2>
              <div className="grid grid-cols-1 gap-2">
                <StatCard label={t.highRiskDistricts} value={stats.highRiskDistricts} accentClass="text-red-400" />
                <StatCard label={t.blockedHighways} value={stats.blockedHighways} accentClass="text-amber-400" />
                <StatCard label={t.activeFieldReports} value={stats.activeFieldReports} accentClass="text-sky-400" />
              </div>
            </section>

            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Map Layers</h2>
              <div className="flex flex-col rounded-lg border border-slate-800">
                <FilterToggle
                  label="Rainfall Heatmap Layer"
                  description="24h rainfall intensity"
                  checked={showRainfall}
                  onChange={setShowRainfall}
                />
                <FilterToggle
                  label="Road Connectivity Network"
                  description="Highways & access roads"
                  checked={showRoads}
                  onChange={setShowRoads}
                />
                <FilterToggle
                  label="Evacuation Corridors & Shelters"
                  description="Safe bypass routes & relief camps"
                  checked={showEvacCorridors}
                  onChange={setShowEvacCorridors}
                />
                <FilterToggle
                  label="Citizen Reports"
                  description="Crowdsourced incident pins"
                  checked={showReports}
                  onChange={setShowReports}
                />
                <FilterToggle
                  label="Pan-NER GSI Landslide Points"
                  description={
                    nerGsiPoints
                      ? `${nerGsiPoints.count} historical points (all 8 states)`
                      : 'GSI pan-NER catalogue'
                  }
                  checked={showNerGsiPoints}
                  onChange={setShowNerGsiPoints}
                />
                <FilterToggle
                  label="Historical Landslide Scars"
                  description={
                    historicalLandslides
                      ? `${historicalLandslides.count} mapped Sikkim failures`
                      : 'PostGIS inventory polygons'
                  }
                  checked={showHistoricalLandslides}
                  onChange={setShowHistoricalLandslides}
                />
                <FilterToggle
                  label="Sikkim Geology Zones"
                  description={
                    geologyZones
                      ? `${geologyZones.count} lithological formations`
                      : 'PostGIS geological polygons'
                  }
                  checked={showGeologyZones}
                  onChange={setShowGeologyZones}
                />
              </div>
              <button
                type="button"
                onClick={() => mapRef.current?.flyTo([27.33, 88.61], 10, { duration: 0.8 })}
                className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-sky-300 hover:border-sky-500 hover:bg-slate-800"
              >
                Zoom to Sikkim GIS Inventory
              </button>
            </section>

            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Risk Legend</h2>
              <RiskLegend />
            </section>
          </aside>

          <main className="flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
              <MapContainer
                ref={mapRef}
                center={center}
                zoom={zoom}
                className="h-full w-full"
                style={{ background: '#0f172a' }}
              >
                <TileLayer url={DARK_TILE_URL} attribution={DARK_TILE_ATTRIBUTION} />

                <GeoJSON
                  key={`${displayedRiskPolygons.features.length}-${riskStatus}-${riskUpdatedAt?.getTime() ?? 0}`}
                  data={displayedRiskPolygons}
                  style={riskPolygonStyle}
                  onEachFeature={onEachDistrictFeature}
                />

                {showGeologyZones && geologyZones?.features?.length > 0 && (
                  <GeoJSON
                    key={`geology-${geologyZones.count}`}
                    data={geologyZones}
                    style={geologyPolygonStyle}
                    onEachFeature={(feature, layer) => {
                      layer.bindPopup(geologyPopupHtml(feature.properties))
                    }}
                  />
                )}

                {showHistoricalLandslides && historicalLandslides?.features?.length > 0 && (
                  <GeoJSON
                    key={`hist-landslides-${historicalLandslides.count}`}
                    data={historicalLandslides}
                    style={landslideHistoryStyle}
                    onEachFeature={(feature, layer) => {
                      layer.bindPopup(historyLandslidePopupHtml(feature.properties))
                      layer.on({
                        mouseover: (e) => e.target.setStyle({ fillOpacity: 0.8, weight: 3 }),
                        mouseout: (e) => e.target.setStyle({ fillOpacity: 0.5, weight: 2 }),
                      })
                    }}
                  />
                )}

                {showNerGsiPoints &&
                  nerGsiPoints?.features?.map((feat, idx) => {
                    const coords = feat?.geometry?.coordinates
                    if (!Array.isArray(coords) || coords.length < 2) return null
                    const props = feat.properties || {}
                    return (
                      <CircleMarker
                        key={`gsi-pt-${idx}`}
                        center={[coords[1], coords[0]]}
                        radius={4}
                        pathOptions={{ color: '#fb7185', fillColor: '#e11d48', fillOpacity: 0.75, weight: 1 }}
                      >
                        <Popup>
                          <strong style={{ color: '#be123c' }}>GSI Historical Landslide</strong>
                          <br />
                          <span style={{ fontSize: '0.85em' }}>
                            {props.state || props.STATE || 'NER'} &middot; {props.district || props.DISTRICT || 'District'}
                          </span>
                        </Popup>
                      </CircleMarker>
                    )
                  })}

                {showRoads &&
                  roadNetwork.map((road) => (
                    <Polyline
                      key={road.id}
                      positions={road.coordinates}
                      pathOptions={ROAD_STATUS_STYLE[road.status] || ROAD_STATUS_STYLE.open}
                    >
                      <Popup>
                        <strong>{road.name}</strong>
                        <br />
                        Status: {road.status.replace('_', ' ')}
                      </Popup>
                    </Polyline>
                  ))}

                {showEvacCorridors &&
                  EVACUATION_CORRIDORS.map((corridor) => (
                    <Polyline
                      key={corridor.id}
                      positions={corridor.coordinates}
                      pathOptions={{ color: '#10b981', weight: 4, dashArray: '8 6' }}
                    >
                      <Popup>
                        <strong style={{ color: '#059669' }}>Safe Evacuation Corridor</strong>
                        <br />
                        <strong>{corridor.name}</strong>
                        <br />
                        <span style={{ fontSize: '0.85em' }}>Bypass for: {corridor.bypassFor}</span>
                      </Popup>
                    </Polyline>
                  ))}

                {showEvacCorridors &&
                  RELIEF_SHELTERS.map((shelter) => (
                    <Marker key={shelter.id} position={[shelter.lat, shelter.lng]} icon={shelterDivIcon()}>
                      <Popup>
                        <strong style={{ color: '#059669' }}>Relief Shelter</strong>
                        <br />
                        <strong>{shelter.name}</strong>
                        <br />
                        <span style={{ fontSize: '0.85em' }}>
                          {shelter.district} &middot; Capacity: {shelter.capacity} beds
                        </span>
                      </Popup>
                    </Marker>
                  ))}

                {showReports &&
                  reports.map((report) => (
                    <Marker key={report.id} position={[report.lat, report.lng]} icon={reportDivIcon(report.type)}>
                      <Popup>
                        <div className="space-y-1">
                          <strong>{(REPORT_TYPE_META[report.type] || REPORT_TYPE_META.other).label}</strong>
                          <p style={{ margin: 0 }}>{report.description}</p>
                          <p style={{ margin: 0, opacity: 0.7, fontSize: '0.8em' }}>
                            {report.reporter} &middot; {formatTimeAgo(report.timestamp)}
                            {report.verified ? ' ✓ verified' : ' (unverified)'}
                          </p>
                        </div>
                      </Popup>
                    </Marker>
                  ))}

                <RainfallHeatLayer points={rainfallPoints} visible={showRainfall} />
                <MapSizeSync />
              </MapContainer>
            </div>

            <div className="h-64 shrink-0 border-t border-slate-800 bg-slate-900/90">
              <PriorityQueueTable
                items={queueItems}
                onLocate={handleLocate}
                onDispatch={handleDispatch}
                dispatchingId={dispatchingId}
                lastAlert={lastAlert}
              />
            </div>
          </main>
        </div>
      )}

      <CitizenReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        onReportSubmitted={handleReportSubmitted}
        t={t}
      />

      <PilotLoginModal
        isOpen={loginModalOpen}
        targetTab={pendingTab}
        onClose={() => setLoginModalOpen(false)}
        onAuthenticated={(authData, tab) => {
          setAuthSession(authData)
          setActiveRole(tab || 'officer')
        }}
      />
    </div>
  )
}
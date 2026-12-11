import { useState } from 'react'
import {
  createOfficeLocation,
  deleteOfficeLocation,
  updateOfficeLocation,
} from '../../../api/organization.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import {
  ConfirmDialog,
  ErrorMessage,
  FormField,
  StatusBadge,
} from '../../../components/common/index.js'
import '../organization.css'
import '../users.css'

// สเกลจำลองสำหรับแผนที่ทดสอบปักหมุด (อิงจาก organization.html)
const BASE_LAT = 13.736717
const BASE_LNG = 100.561248
const DEG_PER_PERCENT_LAT = 0.00009
const DEG_PER_PERCENT_LNG = 0.000095
const METERS_PER_PIXEL = 2.2

function calcHaversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const earthRadius = 6371000
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

function coordsToPercent(lat, lng) {
  const numLat = Number(lat)
  const numLng = Number(lng)
  if (Number.isNaN(numLat) || Number.isNaN(numLng)) return { x: 50, y: 50 }
  const x = Math.min(88, Math.max(12, 50 + (numLng - BASE_LNG) / DEG_PER_PERCENT_LNG))
  const y = Math.min(86, Math.max(14, 50 - (numLat - BASE_LAT) / DEG_PER_PERCENT_LAT))
  return { x, y }
}

function buildFormFromLocation(location, fallbackCompanyId) {
  if (!location) {
    return {
      company_id: fallbackCompanyId ? String(fallbackCompanyId) : '',
      name: '',
      wifi_name: '',
      wifi_ip: '',
      latitude: '',
      longitude: '',
      radius_m: '',
    }
  }
  return {
    company_id: String(location.company_id),
    name: location.name || '',
    wifi_name: location.wifi_name || '',
    wifi_ip: location.wifi_ip || '',
    latitude: String(location.latitude ?? ''),
    longitude: String(location.longitude ?? ''),
    radius_m: String(location.radius_m ?? ''),
  }
}

/**
 * แท็บ 2: จุด Check-in — Wi-Fi IP + GPS Map Pin + รัศมี (OFFICE_LOCATION — ORG-04)
 * อิงจาก organization.html และ er-diagram.md (เพิ่มฟิลด์ wifi_name เป็นป้ายกำกับ)
 */
export default function CheckinLocationsTab({ companies, locations, onChanged }) {
  const { t } = useLang()
  const defaultCompanyId = companies[0]?.id || ''
  const [selectedId, setSelectedId] = useState(locations[0]?.id ?? null)
  const [form, setForm] = useState(() => buildFormFromLocation(locations[0], defaultCompanyId))
  const [simPinMode, setSimPinMode] = useState(false)
  const [empPinCoords, setEmpPinCoords] = useState({ lat: 13.73698, lng: 100.56152 })
  const [saving, setSaving] = useState(false)
  const [geoLoading, setGeoLoading] = useState(false)
  const [error, setError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = error?.errors || {}
  const radiusValue = Number(form.radius_m) || 0
  const officePos = coordsToPercent(form.latitude || BASE_LAT, form.longitude || BASE_LNG)
  const empPos = coordsToPercent(empPinCoords.lat, empPinCoords.lng)

  const distanceMeters =
    form.latitude && form.longitude
      ? calcHaversineMeters(
          Number(form.latitude),
          Number(form.longitude),
          empPinCoords.lat,
          empPinCoords.lng,
        )
      : null

  const isWithinRadius = distanceMeters !== null && radiusValue > 0 && distanceMeters <= radiusValue
  const circleDiameterPx = Math.min(260, Math.max(40, Math.round((radiusValue / METERS_PER_PIXEL) * 2)))

  function selectLocation(loc) {
    setSelectedId(loc.id)
    setForm(buildFormFromLocation(loc, defaultCompanyId))
    setError(null)
  }

  function handleResetNew() {
    setSelectedId(null)
    setForm(buildFormFromLocation(null, defaultCompanyId))
    setError(null)
  }

  function handleMapClick(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    const pctX = Math.min(92, Math.max(8, ((event.clientX - rect.left) / rect.width) * 100))
    const pctY = Math.min(90, Math.max(10, ((event.clientY - rect.top) / rect.height) * 100))
    const nextLat = Number((BASE_LAT + (50 - pctY) * DEG_PER_PERCENT_LAT).toFixed(6))
    const nextLng = Number((BASE_LNG + (pctX - 50) * DEG_PER_PERCENT_LNG).toFixed(6))

    if (simPinMode) {
      setEmpPinCoords({ lat: nextLat, lng: nextLng })
    } else {
      setForm((prev) => ({
        ...prev,
        latitude: String(nextLat),
        longitude: String(nextLng),
      }))
    }
  }

  function handleUseCurrentGps() {
    if (!navigator.geolocation) {
      setError({
        code: 'GEOLOCATION_UNSUPPORTED',
        message: t('organization.geoUnsupportedMsg'),
      })
      return
    }
    setGeoLoading(true)
    setError(null)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((prev) => ({
          ...prev,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        }))
        setGeoLoading(false)
      },
      () => {
        setError({
          code: 'GEOLOCATION_DENIED',
          message: t('organization.geoDeniedMsg'),
        })
        setGeoLoading(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const payload = {
        company_id: form.company_id ? Number(form.company_id) : null,
        name: form.name,
        wifi_name: form.wifi_name,
        wifi_ip: form.wifi_ip,
        latitude: form.latitude,
        longitude: form.longitude,
        radius_m: form.radius_m ? Number(form.radius_m) : null,
      }
      const response = selectedId
        ? await updateOfficeLocation(selectedId, payload)
        : await createOfficeLocation(payload)
      if (response?.data?.id) {
        setSelectedId(response.data.id)
      }
      onChanged(response?.message || t('organization.locSaveSuccess'))
    } catch (err) {
      setError(err)
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setSaving(true)
    setError(null)
    try {
      const response = await deleteOfficeLocation(deleteTarget.id)
      if (selectedId === deleteTarget.id) {
        handleResetNew()
      }
      setDeleteTarget(null)
      onChanged(response?.message || t('organization.locDeleteSuccess'))
    } catch (err) {
      setError(err)
      setDeleteTarget(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid-2">
      {/* Left: Check-in Form & Locations List */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">{t('organization.locFormTitle')}</h3>
            <div className="mut">
              {t('organization.locFormSubtitle')}
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetNew}>
            {t('organization.newLocBtn')}
          </button>
        </div>

        {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

        <form onSubmit={handleSubmit} noValidate>
          <div className="org-form-grid">
            <FormField
              label={t('organization.locNameLabel')}
              htmlFor="loc-name"
              required
              error={fieldErrors.name}
            >
              <input
                id="loc-name"
                type="text"
                className="input-control"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder={t('organization.locNamePlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </FormField>

            <FormField
              label={t('organization.companyBranchLabel')}
              htmlFor="loc-company"
              required
              error={fieldErrors.company_id}
            >
              <select
                id="loc-company"
                className="input-control"
                value={form.company_id}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, company_id: event.target.value }))
                }
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.company_id)}
              >
                <option value="">{t('organization.selectCompanyOption')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} — {c.branch}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField
              label={t('organization.wifiNameLabel')}
              htmlFor="loc-wifi-name"
              helperText={t('organization.wifiNameHelper')}
              error={fieldErrors.wifi_name}
            >
              <input
                id="loc-wifi-name"
                type="text"
                className="input-control"
                value={form.wifi_name}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, wifi_name: event.target.value }))
                }
                placeholder={t('organization.wifiNamePlaceholder')}
                disabled={saving}
              />
            </FormField>

            <FormField
              label={t('organization.wifiIpLabel')}
              htmlFor="loc-wifi-ip"
              required
              error={fieldErrors.wifi_ip}
            >
              <input
                id="loc-wifi-ip"
                type="text"
                className="input-control"
                value={form.wifi_ip}
                onChange={(event) => setForm((prev) => ({ ...prev, wifi_ip: event.target.value }))}
                placeholder={t('organization.wifiIpPlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.wifi_ip)}
              />
            </FormField>

            <div className="org-field--full">
              <FormField
                label={t('organization.radiusLabel')}
                htmlFor="loc-radius"
                required
                error={fieldErrors.radius_m}
              >
                <div className="org-range-row">
                  <input
                    aria-label={t('organization.radiusSliderAria')}
                    type="range"
                    min="30"
                    max="500"
                    step="10"
                    value={Math.min(500, Math.max(30, radiusValue || 30))}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, radius_m: event.target.value }))
                    }
                    disabled={saving}
                  />
                  <input
                    id="loc-radius"
                    type="number"
                    min="10"
                    max="5000"
                    className="input-control org-range-num"
                    value={form.radius_m}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, radius_m: event.target.value }))
                    }
                    placeholder={t('organization.metersUnit')}
                    disabled={saving}
                    aria-invalid={Boolean(fieldErrors.radius_m)}
                  />
                </div>
              </FormField>
            </div>

            <FormField
              label={t('organization.latLabel')}
              htmlFor="loc-lat"
              required
              error={fieldErrors.latitude}
            >
              <input
                id="loc-lat"
                type="text"
                className="input-control"
                value={form.latitude}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, latitude: event.target.value }))
                }
                placeholder={t('organization.latPlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.latitude)}
              />
            </FormField>

            <FormField
              label={t('organization.lngLabel')}
              htmlFor="loc-lng"
              required
              error={fieldErrors.longitude}
            >
              <input
                id="loc-lng"
                type="text"
                className="input-control"
                value={form.longitude}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, longitude: event.target.value }))
                }
                placeholder={t('organization.lngPlaceholder')}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.longitude)}
              />
            </FormField>
          </div>

          <div className="org-form-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleUseCurrentGps}
              disabled={saving || geoLoading}
            >
              {geoLoading ? t('organization.fetchingGps') : t('organization.useCurrentGpsBtn')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? t('organization.savingBtn') : selectedId ? t('organization.saveEditLocBtn') : t('organization.saveNewLocBtn')}
            </button>
          </div>
        </form>

        <div className="loc-list-wrap">
          <div className="loc-list-heading">{t('organization.locListHeading', { count: locations.length })}</div>
          {locations.map((loc) => (
            <div
              key={loc.id}
              className={`loc-item ${selectedId === loc.id ? 'loc-item--selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => selectLocation(loc)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  selectLocation(loc)
                }
              }}
            >
              <div>
                <div className="loc-item__title">{loc.name}</div>
                <div className="loc-item__meta">
                  IP: <span className="mono">{loc.wifi_ip}</span>
                  {loc.wifi_name ? ` · Wi-Fi: ${loc.wifi_name}` : ''} · {t('organization.radiusMetersShort', { radius: loc.radius_m })}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={(event) => {
                  event.stopPropagation()
                  setDeleteTarget(loc)
                }}
              >
                {t('organization.deleteBtn')}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Interactive GPS Pin & Geofence Range Map */}
      <div className="sub-card">
        <div className="card-head">
          <div>
            <h3 className="h3">{t('organization.mapTitle')}</h3>
            <div className="mut">
              {simPinMode
                ? t('organization.mapSimSubtitle')
                : t('organization.mapPinSubtitle')}
            </div>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${simPinMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSimPinMode((prev) => !prev)}
          >
            {simPinMode ? t('organization.backToOfficePinBtn') : t('organization.testEmpPinBtn')}
          </button>
        </div>

        <div
          className="map-canvas"
          onClick={handleMapClick}
          role="region"
          aria-label={t('organization.mapRegionAria')}
        >
          <div className="map-road-h" style={{ top: '34%' }} />
          <div className="map-road-h" style={{ top: '72%' }} />
          <div className="map-road-v" style={{ left: '28%' }} />
          <div className="map-road-v" style={{ left: '66%' }} />
          <div className="map-label" style={{ top: 12, left: 12 }}>
            {t('organization.mapGridLabel')}
          </div>
          <div className="map-label" style={{ bottom: 10, right: 10 }}>
            {t('organization.mapScaleLabel', { meters: METERS_PER_PIXEL })}
          </div>

          <div
            className="geofence-circle"
            style={{
              left: `${officePos.x}%`,
              top: `${officePos.y}%`,
              width: `${circleDiameterPx}px`,
              height: `${circleDiameterPx}px`,
            }}
          />

          <div
            className="office-pin"
            style={{ left: `${officePos.x}%`, top: `${officePos.y}%` }}
          >
            <div className="office-pin-tag">
              {form.name || t('organization.defaultPinName')} ({radiusValue || 0} m)
            </div>
            <svg width="26" height="32" viewBox="0 0 24 30" fill="none" aria-hidden="true">
              <path
                className="office-pin-svg"
                d="M12 0C5.37 0 0 5.37 0 12c0 8.25 12 18 12 18s12-9.75 12-18C24 5.37 18.63 0 12 0z"
                fill="currentColor"
              />
              <circle className="office-pin-dot" cx="12" cy="11" r="4.5" fill="currentColor" />
            </svg>
          </div>

          <div
            className={`emp-pin ${isWithinRadius ? 'emp-pin--pass' : 'emp-pin--fail'}`}
            style={{ left: `${empPos.x}%`, top: `${empPos.y}%` }}
            title={t('organization.empPinTitle')}
          />
        </div>

        <div className="haversine-bar">
          <div>
            <div className="haversine-bar__title">{t('organization.haversineTitle')}</div>
            <div className="mut">{t('organization.haversineSubtitle')}</div>
          </div>
          {distanceMeters !== null && radiusValue > 0 ? (
            <StatusBadge
              variant={isWithinRadius ? 'success' : 'danger'}
              label={t('organization.haversineBadge', {
                status: isWithinRadius ? t('organization.haversinePass') : t('organization.haversineOutOfRange'),
                distance: distanceMeters,
                radius: radiusValue,
              })}
              showDot={false}
            />
          ) : (
            <StatusBadge variant="neutral" label={t('organization.specifyCoordsRadius')} showDot={false} />
          )}
        </div>

        <div className="map-footnote">
          {t('organization.mapFootnotePrefix')} <strong>{t('organization.mapFootnoteWifiIp')}</strong>{' '}
          {t('organization.mapFootnoteMid')} <strong>{t('organization.mapFootnoteHaversine')}</strong>{' '}
          {t('organization.mapFootnoteSuffix')}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('organization.deleteLocTitle', { name: deleteTarget?.name || '' })}
        description={t('organization.deleteLocDesc')}
        confirmLabel={t('organization.confirmDeleteLoc')}
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

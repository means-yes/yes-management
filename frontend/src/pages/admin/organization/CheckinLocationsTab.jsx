import { useState } from 'react'
import {
  createOfficeLocation,
  deleteOfficeLocation,
  updateOfficeLocation,
} from '../../../api/organization.js'
import { watchBestPosition } from '../../../api/attendance.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { ConfirmDialog,
  ErrorMessage,
  FormField,
  StatusBadge, SelectDropdown } from '../../../components/common/index.js'
import AddressPinSearch from './AddressPinSearch.jsx'
import CheckinTestPanel from './CheckinTestPanel.jsx'
import GoogleMapPicker from './GoogleMapPicker.jsx'
import '../organization.css'
import '../users.css'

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

function buildFormFromLocation(location, fallbackCompanyId) {
  if (!location) {
    return {
      company_id: fallbackCompanyId ? String(fallbackCompanyId) : '',
      name: '',
      wifi_name: '',
      wifi_ip: '',
      require_ip: true,
      latitude: '',
      longitude: '',
      require_gps: true,
      radius_m: '',
    }
  }
  return {
    company_id: String(location.company_id),
    name: location.name || '',
    wifi_name: location.wifi_name || '',
    wifi_ip: location.wifi_ip || '',
    // สวิตช์ตรวจรายจุด (15 ธ.ค. 2569) · ข้อมูลเก่าที่ไม่มีค่าถือว่าเปิด
    require_ip: location.require_ip !== false,
    latitude: String(location.latitude ?? ''),
    longitude: String(location.longitude ?? ''),
    require_gps: location.require_gps !== false,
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
  // ตำแหน่งมือถือพนักงานทดสอบ (ไม่บันทึกลงฐานข้อมูล) ได้จากคลิก/ลากบนแผนที่ หรือ GPS ของเครื่องนี้
  const [empPinCoords, setEmpPinCoords] = useState(null)
  const [empAccuracy, setEmpAccuracy] = useState(null)
  const [saving, setSaving] = useState(false)
  const [geoLoading, setGeoLoading] = useState(null)
  const [error, setError] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const fieldErrors = error?.errors || {}
  const radiusValue = Number(form.radius_m) || 0
  const officeLat = Number(form.latitude)
  const officeLng = Number(form.longitude)
  const hasOfficeCoords =
    form.latitude !== '' && form.longitude !== '' && !Number.isNaN(officeLat) && !Number.isNaN(officeLng)

  const distanceMeters =
    hasOfficeCoords && empPinCoords
      ? calcHaversineMeters(officeLat, officeLng, empPinCoords.lat, empPinCoords.lng)
      : null

  const isWithinRadius = distanceMeters !== null && radiusValue > 0 && distanceMeters <= radiusValue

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

  // target: 'office' = หมุดจุด Check-in (เติม Lat/Lng ในฟอร์ม), 'employee' = หมุดมือถือทดสอบ
  function applyPin(target, lat, lng, accuracy = null) {
    const nextLat = Number(lat.toFixed(6))
    const nextLng = Number(lng.toFixed(6))
    if (target === 'employee') {
      setEmpPinCoords({ lat: nextLat, lng: nextLng })
      setEmpAccuracy(accuracy)
    } else {
      setForm((prev) => ({
        ...prev,
        latitude: String(nextLat),
        longitude: String(nextLng),
      }))
    }
  }

  // ปักหมุดจุด Check-in จากปุ่มหมุดสำนักงานหรือผลค้นหาที่อยู่ (ยังไม่บันทึก ต้องกดบันทึกในฟอร์ม)
  function handleAddressSelect({ lat, lng, name }) {
    setSimPinMode(false)
    applyPin('office', lat, lng)
    if (name) {
      setForm((prev) => (prev.name.trim() ? prev : { ...prev, name }))
    }
  }

  function handleUseCurrentGps(target) {
    if (!navigator.geolocation) {
      setError({
        code: 'GEOLOCATION_UNSUPPORTED',
        message: t('organization.geoUnsupportedMsg'),
      })
      return
    }
    setGeoLoading(target)
    setError(null)
    // เก็บพิกัดต่อเนื่องแล้วเลือกค่าที่แม่นที่สุด ไม่ใช้ค่าแรกซึ่งมักคลาดเคลื่อนมาก (ดู watchBestPosition)
    watchBestPosition()
      .then((best) => {
        applyPin(target, best.latitude, best.longitude, Math.round(best.accuracy))
      })
      .catch((geoError) => {
        const isTimeout = geoError?.code === 3
        setError({
          code: isTimeout ? 'GEOLOCATION_TIMEOUT' : 'GEOLOCATION_DENIED',
          message: isTimeout ? t('organization.geoTimeoutMsg') : t('organization.geoDeniedMsg'),
        })
      })
      .finally(() => setGeoLoading(null))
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
        wifi_ip: form.require_ip ? form.wifi_ip.trim() || null : null,
        require_ip: form.require_ip,
        latitude: form.latitude === '' ? null : form.latitude,
        longitude: form.longitude === '' ? null : form.longitude,
        require_gps: form.require_gps,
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
    <div className="grid-2 loc-grid">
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
              <SelectDropdown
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
              </SelectDropdown>
            </FormField>

            {/* สวิตช์ตรวจรายจุด: ปิดข้อใด ช่องของข้อนั้นไม่บังคับ · ปิดทั้งคู่ = check in ได้จากทุกที่
                วางก่อนช่อง Wi-Fi / IP / พิกัด เพราะเป็นตัวกำหนดว่าช่องใดต้องกรอก (จัดเรียงใหม่ 17 ธ.ค. 2569) */}
            <div className="org-field--full org-check-switches" role="group" aria-label={t('organization.checkSwitchesLabel')}>
              <span className="org-check-switches__title">{t('organization.checkSwitchesLabel')}</span>
              <label className="org-check-switch">
                <input
                  type="checkbox"
                  checked={form.require_ip}
                  onChange={(event) => setForm((prev) => ({ ...prev, require_ip: event.target.checked }))}
                  disabled={saving}
                />
                <span>{t('organization.requireIpLabel')}</span>
              </label>
              <label className="org-check-switch">
                <input
                  type="checkbox"
                  checked={form.require_gps}
                  onChange={(event) => setForm((prev) => ({ ...prev, require_gps: event.target.checked }))}
                  disabled={saving}
                />
                <span>{t('organization.requireGpsLabel')}</span>
              </label>
              {!form.require_ip && !form.require_gps && (
                <p className="org-check-switches__warn" role="note">{t('organization.bothChecksOffWarn')}</p>
              )}
            </div>

            {/* ชื่อ Wi-Fi คู่กับ IP ในแถวเดียวกัน · ปิดตรวจ IP แล้วช่องชื่อ Wi-Fi ขยายเต็มแถว ไม่เหลือที่ว่างครึ่งแถว */}
            <div className={form.require_ip ? undefined : 'org-field--full'}>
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
            </div>

            {/* ช่อง IP แสดงเฉพาะเมื่อเปิดตรวจ IP สาธารณะ · ปิดแล้วไม่ส่ง IP (ค่าที่พิมพ์ไว้ยังอยู่ในฟอร์ม ติ๊กกลับได้) */}
            {form.require_ip && (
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
            )}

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
              required={form.require_gps}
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
              required={form.require_gps}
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

            {/* คำแนะนำเดียวใต้แถว Lat / Lng (เดิมอยู่ใต้ Latitude ช่องเดียว ทำให้สองช่องสูงไม่เท่ากัน) */}
            <p className="org-field--full form-field__helper org-coords-hint">
              {form.require_gps ? t('organization.coordsHint') : t('organization.gpsOffHelper')}
            </p>
          </div>

          <div className="org-form-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleUseCurrentGps('office')}
              disabled={saving || Boolean(geoLoading)}
            >
              {geoLoading === 'office' ? t('organization.fetchingGps') : t('organization.useCurrentGpsBtn')}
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
                  IP:{' '}
                  {loc.require_ip !== false ? <span className="mono">{loc.wifi_ip}</span> : t('organization.checkOff')}
                  {loc.wifi_name ? ` · Wi-Fi: ${loc.wifi_name}` : ''} · GPS:{' '}
                  {loc.require_gps !== false ? t('organization.radiusMetersShort', { radius: loc.radius_m }) : t('organization.checkOff')}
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
        </div>

        {/* ปุ่มโหมดทดสอบอยู่แถวเดียวกับปุ่มปักหมุดสำนักงาน (เดิมอยู่หัวการ์ดและตกบรรทัดแยก เหลือที่ว่างมาก) */}
        <AddressPinSearch
          onSelect={handleAddressSelect}
          disabled={saving}
          actions={
            <>
              <button
                type="button"
                className={`btn btn-sm ${simPinMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setSimPinMode((prev) => !prev)}
              >
                {simPinMode ? t('organization.backToOfficePinBtn') : t('organization.testEmpPinBtn')}
              </button>
              {simPinMode && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleUseCurrentGps('employee')}
                  disabled={Boolean(geoLoading)}
                >
                  {geoLoading === 'employee' ? t('organization.fetchingGps') : t('organization.useDeviceGpsTestBtn')}
                </button>
              )}
            </>
          }
        />

        <GoogleMapPicker
          office={hasOfficeCoords ? { lat: officeLat, lng: officeLng } : null}
          radius={radiusValue}
          employee={empPinCoords}
          employeePass={isWithinRadius}
          officeLabel={`${form.name || t('organization.defaultPinName')} (${radiusValue || 0} m)`}
          mode={simPinMode ? 'employee' : 'office'}
          onPick={applyPin}
        />

        <div className="haversine-bar">
          <div>
            <div className="haversine-bar__title">{t('organization.haversineTitle')}</div>
            <div className="mut">
              {t('organization.haversineSubtitle')}
              {empAccuracy !== null && ` · ${t('organization.gpsAccuracy', { meters: empAccuracy })}`}
            </div>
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
            <StatusBadge
              variant="neutral"
              label={
                hasOfficeCoords && radiusValue > 0
                  ? t('organization.empPinNotSet')
                  : t('organization.specifyCoordsRadius')
              }
              showDot={false}
            />
          )}
        </div>

        <div className="map-footnote">
          {t('organization.mapFootnotePrefix')} <strong>{t('organization.mapFootnoteWifiIp')}</strong>{' '}
          {t('organization.mapFootnoteMid')} <strong>{t('organization.mapFootnoteHaversine')}</strong>{' '}
          {t('organization.mapFootnoteSuffix')}
        </div>

        {/* เครื่องมือทดสอบ check in / check out แบบไม่บันทึก ใช้หมุดจำลองด้านบนหรือ GPS ของเครื่องนี้ */}
        <CheckinTestPanel companyId={form.company_id || defaultCompanyId} simulatedPin={empPinCoords} />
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

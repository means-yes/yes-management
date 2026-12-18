import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../../contexts/languageContextValue.js'
import LeafletMapPicker from './LeafletMapPicker.jsx'

// คีย์ Google Maps JavaScript API (ใช้โควตาฟรีรายเดือนของ Google) ไม่ใช่ความลับแต่ต้องจำกัด HTTP referrer ใน Google Cloud
// ถ้าเว้นว่าง หน้าจอจะใช้ OpenStreetMap ผ่าน Leaflet แทน (ฟรี ไม่ต้องใช้คีย์ คลิก/ลากปักหมุดได้เหมือนกัน)
const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''

// จุดกึ่งกลางแผนที่ตอนยังไม่มีพิกัด (ใช้แสดงผลเท่านั้น ไม่ใช่ค่ากติกา)
const DEFAULT_CENTER = { lat: 13.736717, lng: 100.561248 }
const DEFAULT_ZOOM = 17

let loaderPromise = null

function loadGoogleMaps(apiKey, language) {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google.maps)
  if (loaderPromise) return loaderPromise
  loaderPromise = new Promise((resolve, reject) => {
    const callbackName = '__yesGoogleMapsReady'
    window[callbackName] = () => {
      delete window[callbackName]
      resolve(window.google.maps)
    }
    const script = document.createElement('script')
    const params = new URLSearchParams({
      key: apiKey,
      v: 'weekly',
      loading: 'async',
      callback: callbackName,
      language,
      region: 'TH',
    })
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`
    script.async = true
    script.onerror = () => {
      loaderPromise = null
      script.remove()
      reject(new Error('GOOGLE_MAPS_LOAD_FAILED'))
    }
    document.head.appendChild(script)
  })
  return loaderPromise
}

function toLatLng(point) {
  if (!point) return null
  const lat = Number(point.lat)
  const lng = Number(point.lng)
  if (point.lat === '' || point.lng === '' || Number.isNaN(lat) || Number.isNaN(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

function readCssColor(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/**
 * แผนที่ Google Maps สำหรับปักหมุดจุด Check-in + วงกลมรัศมี + หมุดมือถือทดสอบ
 * - มี VITE_GOOGLE_MAPS_API_KEY: Maps JavaScript API คลิก/ลากหมุดได้ วงกลมรัศมีเป็นเมตรจริง
 * - ไม่มีคีย์หรือโหลดไม่สำเร็จ: OpenStreetMap ผ่าน Leaflet (LeafletMapPicker) ฟรีและปักหมุดได้
 */
export default function GoogleMapPicker({
  office,
  radius,
  employee,
  employeePass,
  officeLabel,
  // false = แผนที่สำหรับดูและทดสอบ ลากหมุดจุด Check-in ไม่ได้ (หน้าแท็บจุด Check-in · 18 ธ.ค. 2569)
  officeDraggable = true,
  mode,
  onPick,
}) {
  const { t, lang } = useLang()
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const officeMarkerRef = useRef(null)
  const empMarkerRef = useRef(null)
  const circleRef = useRef(null)
  const onPickRef = useRef(onPick)
  const modeRef = useRef(mode)
  const [status, setStatus] = useState(GOOGLE_MAPS_API_KEY ? 'loading' : 'osm')

  const officePoint = toLatLng(office)
  const empPoint = toLatLng(employee)

  useEffect(() => {
    onPickRef.current = onPick
    modeRef.current = mode
  }, [onPick, mode])

  // โหลด Maps JavaScript API และสร้างแผนที่ครั้งเดียว
  useEffect(() => {
    if (!GOOGLE_MAPS_API_KEY) return undefined
    let cancelled = false
    // Google เรียก gm_authFailure เมื่อคีย์ผิด ไม่ได้เปิด API หรือ referrer ไม่ได้รับอนุญาต
    window.gm_authFailure = () => {
      if (!cancelled) setStatus('error')
    }

    loadGoogleMaps(GOOGLE_MAPS_API_KEY, lang === 'en' ? 'en' : 'th')
      .then(async (maps) => {
        if (cancelled || !containerRef.current) return
        const { Map, Circle } = await maps.importLibrary('maps')
        const { Marker } = await maps.importLibrary('marker')
        if (cancelled || !containerRef.current) return

        const map = new Map(containerRef.current, {
          center: DEFAULT_CENTER,
          zoom: DEFAULT_ZOOM,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          clickableIcons: false,
          gestureHandling: 'cooperative',
        })

        const officeMarker = new Marker({ map: null, draggable: true })
        officeMarker.addListener('dragend', (event) => {
          onPickRef.current?.('office', event.latLng.lat(), event.latLng.lng())
        })

        const empMarker = new Marker({
          map: null,
          draggable: true,
          icon: {
            path: maps.SymbolPath.CIRCLE,
            scale: 8,
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 3,
          },
        })
        empMarker.addListener('dragend', (event) => {
          onPickRef.current?.('employee', event.latLng.lat(), event.latLng.lng())
        })

        const circle = new Circle({
          map: null,
          clickable: false,
          strokeColor: readCssColor('--color-secondary-2', '#1f6feb'),
          strokeOpacity: 0.9,
          strokeWeight: 2,
          fillColor: readCssColor('--color-secondary-2', '#1f6feb'),
          fillOpacity: 0.12,
        })

        map.addListener('click', (event) => {
          onPickRef.current?.(modeRef.current, event.latLng.lat(), event.latLng.lng())
        })

        mapRef.current = map
        officeMarkerRef.current = officeMarker
        empMarkerRef.current = empMarker
        circleRef.current = circle
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })

    return () => {
      cancelled = true
      window.gm_authFailure = undefined
    }
    // โหลดครั้งเดียวตอน mount ภาษาที่ใช้คือภาษาตอนเปิดหน้า
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const officeLat = officePoint?.lat
  const officeLng = officePoint?.lng
  const empLat = empPoint?.lat
  const empLng = empPoint?.lng

  // อัปเดตหมุดจุด Check-in และวงกลมรัศมี
  useEffect(() => {
    if (status !== 'ready') return
    const map = mapRef.current
    const marker = officeMarkerRef.current
    const circle = circleRef.current
    if (officeLat === undefined) {
      marker.setMap(null)
      circle.setMap(null)
      return
    }
    const position = { lat: officeLat, lng: officeLng }
    marker.setPosition(position)
    marker.setTitle(officeLabel)
    marker.setDraggable(officeDraggable)
    marker.setMap(map)
    circle.setCenter(position)
    circle.setRadius(Math.max(0, Number(radius) || 0))
    circle.setMap(Number(radius) > 0 ? map : null)
    const bounds = map.getBounds()
    if (!bounds || !bounds.contains(position)) map.panTo(position)
  }, [status, officeLat, officeLng, radius, officeLabel, officeDraggable])

  // อัปเดตหมุดมือถือทดสอบ (สีเขียว = อยู่ในรัศมี, สีแดง = นอกรัศมี)
  useEffect(() => {
    if (status !== 'ready') return
    const map = mapRef.current
    const marker = empMarkerRef.current
    if (empLat === undefined) {
      marker.setMap(null)
      return
    }
    const position = { lat: empLat, lng: empLng }
    const fillColor = employeePass
      ? readCssColor('--color-success', '#16a34a')
      : readCssColor('--color-primary', '#F11712')
    marker.setIcon({ ...marker.getIcon(), fillColor })
    marker.setPosition(position)
    marker.setTitle(t('organization.empPinTitle'))
    marker.setMap(map)
    const bounds = map.getBounds()
    if (!bounds || !bounds.contains(position)) map.panTo(position)
  }, [status, empLat, empLng, employeePass, t])

  // ขนาดวงกลมใหญ่ขึ้นตามรัศมี ปรับ zoom ให้เห็นทั้งวงเมื่อรัศมีเปลี่ยน
  useEffect(() => {
    if (status !== 'ready' || officeLat === undefined || !(Number(radius) > 0)) return
    const bounds = circleRef.current.getBounds()
    if (bounds && !mapRef.current.getBounds()?.contains(bounds.getNorthEast())) {
      mapRef.current.fitBounds(bounds, 24)
    }
  }, [status, officeLat, officeLng, radius])

  const googleMapsLink = officePoint
    ? `https://www.google.com/maps/search/?api=1&query=${officePoint.lat},${officePoint.lng}`
    : null

  // ไม่มีคีย์หรือโหลด Google ไม่สำเร็จ: ใช้ OpenStreetMap ผ่าน Leaflet (ฟรี คลิก/ลากปักหมุดได้)
  if (status === 'osm' || status === 'error') {
    return (
      <div>
        <LeafletMapPicker
          office={officePoint}
          radius={radius}
          employee={empPoint}
          employeePass={employeePass}
          officeLabel={officeLabel}
          officeDraggable={officeDraggable}
          mode={mode}
          onPick={onPick}
        />
        <div className="gmap-note">
          {status === 'error' ? t('organization.mapLoadError') : t('organization.mapOsmNote')}
          {googleMapsLink && (
            <>
              {' '}
              <a href={googleMapsLink} target="_blank" rel="noopener noreferrer">
                {t('organization.openInGoogleMaps')}
              </a>
            </>
          )}
        </div>
      </div>
    )
  }
  return (
    <div>
      <div className="gmap-frame">
        <div ref={containerRef} className="gmap-canvas" role="region" aria-label={t('organization.mapRegionAria')} />
        {status === 'loading' && <div className="gmap-loading">{t('organization.mapLoading')}</div>}
      </div>
      {googleMapsLink && (
        <div className="gmap-note">
          <a href={googleMapsLink} target="_blank" rel="noopener noreferrer">
            {t('organization.openInGoogleMaps')}
          </a>
        </div>
      )}
    </div>
  )
}

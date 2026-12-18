import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useLang } from '../../../contexts/languageContextValue.js'

// จุดกึ่งกลางแผนที่ตอนยังไม่มีพิกัด (ใช้แสดงผลเท่านั้น ไม่ใช่ค่ากติกา)
const DEFAULT_CENTER = [13.736717, 100.561248]
const DEFAULT_ZOOM = 17

// ใช้ divIcon แทนไอคอนรูปภาพของ Leaflet เพื่อไม่ต้องพึ่งไฟล์รูปที่ Vite หา path ไม่เจอ
const officeIcon = L.divIcon({
  className: 'osm-pin osm-pin--office',
  html: '<span></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
})

function empIcon(pass) {
  return L.divIcon({
    className: `osm-pin osm-pin--emp ${pass ? 'osm-pin--pass' : 'osm-pin--fail'}`,
    html: '<span></span>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  })
}

function readCssColor(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/**
 * แผนที่ OpenStreetMap ผ่าน Leaflet (ฟรี ไม่ต้องใช้ API key)
 * คลิก/ลากหมุดจุด Check-in หรือหมุดมือถือทดสอบได้ และวงกลมรัศมีเป็นเมตรจริง
 * ใช้เมื่อไม่ได้ตั้ง VITE_GOOGLE_MAPS_API_KEY หรือโหลด Google Maps ไม่สำเร็จ
 */
export default function LeafletMapPicker({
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
  const { t } = useLang()
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const officeMarkerRef = useRef(null)
  const empMarkerRef = useRef(null)
  const circleRef = useRef(null)
  const onPickRef = useRef(onPick)
  const modeRef = useRef(mode)

  useEffect(() => {
    onPickRef.current = onPick
    modeRef.current = mode
  }, [onPick, mode])

  // สร้างแผนที่ครั้งเดียวตอน mount
  useEffect(() => {
    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      scrollWheelZoom: false,
    })
    // นโยบายการใช้ tile ของ OpenStreetMap กำหนดให้แสดงเครดิตเสมอ
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)

    const color = readCssColor('--color-secondary-2', '#4C74FF')
    circleRef.current = L.circle(DEFAULT_CENTER, {
      radius: 0,
      color,
      weight: 2,
      dashArray: '6 4',
      fillColor: color,
      fillOpacity: 0.14,
      interactive: false,
    })

    officeMarkerRef.current = L.marker(DEFAULT_CENTER, { icon: officeIcon, draggable: true })
    officeMarkerRef.current.on('dragend', (event) => {
      const { lat, lng } = event.target.getLatLng()
      onPickRef.current?.('office', lat, lng)
    })

    empMarkerRef.current = L.marker(DEFAULT_CENTER, { icon: empIcon(false), draggable: true })
    empMarkerRef.current.on('dragend', (event) => {
      const { lat, lng } = event.target.getLatLng()
      onPickRef.current?.('employee', lat, lng)
    })

    map.on('click', (event) => {
      onPickRef.current?.(modeRef.current, event.latlng.lat, event.latlng.lng)
    })

    mapRef.current = map
    // แผนที่อยู่ใน grid ที่อาจยังวัดขนาดไม่เสร็จตอน mount ให้คำนวณขนาดใหม่อีกครั้ง
    const timer = setTimeout(() => map.invalidateSize(), 0)

    return () => {
      clearTimeout(timer)
      map.remove()
      mapRef.current = null
    }
  }, [])

  const officeLat = office?.lat
  const officeLng = office?.lng
  const empLat = employee?.lat
  const empLng = employee?.lng
  const radiusMeters = Math.max(0, Number(radius) || 0)

  // หมุดจุด Check-in และวงกลมรัศมี
  useEffect(() => {
    const map = mapRef.current
    const marker = officeMarkerRef.current
    const circle = circleRef.current
    if (!map) return
    if (officeLat === undefined) {
      marker.remove()
      circle.remove()
      return
    }
    const position = [officeLat, officeLng]
    marker.setLatLng(position).addTo(map)
    // dragging ของ marker มีหลังเพิ่มลงแผนที่แล้วเท่านั้น
    if (officeDraggable) marker.dragging?.enable()
    else marker.dragging?.disable()
    marker.bindTooltip(officeLabel, { permanent: true, direction: 'top', offset: [0, -26] })
    circle.setLatLng(position).setRadius(radiusMeters)
    if (radiusMeters > 0) {
      circle.addTo(map)
      const circleBounds = circle.getBounds()
      if (!map.getBounds().contains(circleBounds)) map.fitBounds(circleBounds, { padding: [24, 24] })
    } else {
      circle.remove()
      if (!map.getBounds().contains(position)) map.panTo(position)
    }
  }, [officeLat, officeLng, radiusMeters, officeLabel, officeDraggable])

  // หมุดมือถือทดสอบ (เขียว = อยู่ในรัศมี, แดง = นอกรัศมี)
  useEffect(() => {
    const map = mapRef.current
    const marker = empMarkerRef.current
    if (!map) return
    if (empLat === undefined) {
      marker.remove()
      return
    }
    const position = [empLat, empLng]
    marker.setIcon(empIcon(employeePass)).setLatLng(position).addTo(map)
    marker.bindTooltip(t('organization.empPinTitle'), { direction: 'top', offset: [0, -10] })
    if (!map.getBounds().contains(position)) map.panTo(position)
  }, [empLat, empLng, employeePass, t])

  return (
    <div className="gmap-frame">
      <div
        ref={containerRef}
        className={`gmap-canvas osm-map ${mode === 'employee' ? 'osm-map--employee' : ''}`}
        role="region"
        aria-label={t('organization.mapRegionAria')}
      />
    </div>
  )
}

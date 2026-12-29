import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../contexts/languageContextValue.js'
import OrgChartPage from '../../pages/personal/OrgChartPage.jsx'
import { isMobileViewport } from '../../utils/viewport.js'

/**
 * การ์ดโครงสร้างองค์กรใน Dashboard: แสดงแผนผังตัวเดียวกับหน้า /admin/org-chart อย่างเดียว ไม่มีเครื่องมือแก้ไข (ผู้ใช้สั่ง 30 ธ.ค. 2569)
 * โหลดแยกจาก API Dashboard หลัก จึงไม่ชะลอ KPI และไม่ทำให้หน้า Dashboard พังหากโหลดไม่สำเร็จ
 */
export default function OrgChartCard({ companyId = '' }) {
  const { t } = useLang()
  // มือถือเริ่มแบบปิดทุกครั้งที่เปิดหน้า (ผู้ใช้สั่ง 30 ธ.ค. 2569)
  const [open, setOpen] = useState(() => !isMobileViewport())
  const toggleLabel = open ? t('orgChart.closeCard') : t('orgChart.openCard')

  // ปุ่มพับทีมมาจากแผนผัง จึงให้แผนผังเป็นผู้วางหัวการ์ด เพื่อให้ปุ่มทั้งหมดอยู่แถวเดียวกัน
  const renderHeader = (collapseButton) => (
    <div className="dash-card__head">
      <h2 className="dash-card__title">{t('orgChart.summaryTitle')}</h2>
      <div className="orgc-embed-actions">
        {open && collapseButton}
        <Link to="/admin/org-chart" className="orgc-btn">
          {t('orgChart.summaryViewAll')} →
        </Link>
        <button
          type="button"
          className="orgc-btn orgc-embed-toggle"
          aria-expanded={open}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => setOpen((value) => !value)}
        >
          <span>{toggleLabel}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>
    </div>
  )

  return (
    <section className="dash-card" aria-label={t('orgChart.summaryTitle')}>
      {/* key: เปลี่ยนบริษัทที่ตัวกรองของ Dashboard แล้วเริ่มแผนผังของบริษัทนั้นใหม่ */}
      <OrgChartPage key={companyId} embedded open={open} renderHeader={renderHeader} initialCompanyId={companyId} />
    </section>
  )
}

import { useState } from 'react'
import { testCheckinPoint, watchBestPosition } from '../../../api/attendance.js'
import { useLang } from '../../../contexts/languageContextValue.js'
import { ErrorMessage, StatusBadge } from '../../../components/common/index.js'

/** ผลตรวจรายข้อ: true = ผ่าน · false = ไม่ผ่าน · null = จุดนั้นปิดการตรวจข้อนี้ */
function CheckCell({ value, passLabel, failLabel, offLabel }) {
  if (value === null || value === undefined) return <StatusBadge variant="neutral" label={offLabel} showDot={false} />
  return <StatusBadge variant={value ? 'success' : 'danger'} label={value ? passLabel : failLabel} showDot={false} />
}

/** ผลรวมของ check in / check out ถ้ากดจริงตอนนี้ */
function OutcomeRow({ label, outcome, extra }) {
  const { t } = useLang()
  if (!outcome) return null
  return (
    <div className="ctp-outcome">
      <div className="ctp-outcome__head">
        <span className="ctp-outcome__label">{label}</span>
        <StatusBadge
          variant={outcome.pass ? 'success' : 'danger'}
          label={outcome.pass ? t('organization.testWouldPass') : t('organization.testWouldFail')}
          showDot={false}
        />
      </div>
      {!outcome.pass && (
        <p className="ctp-outcome__msg">
          <span className="mono">{outcome.code}</span> · {outcome.message}
        </p>
      )}
      {extra && <p className="ctp-outcome__msg">{extra}</p>}
    </div>
  )
}

/**
 * เครื่องมือทดสอบ check in / check out แบบไม่บันทึกข้อมูล (15 ธ.ค. 2569 · SA, Admin, HR)
 * ส่งพิกัด (GPS ของเครื่องนี้ หรือหมุดจำลองบนแผนที่) ไปให้ Backend ตรวจด้วยตรรกะเดียวกับการลงเวลาจริง
 * IP ที่ใช้คือ IP จริงที่เซิร์ฟเวอร์เห็นเสมอ จึงต้องเปิดหน้านี้จากเครือข่ายที่ต้องการทดสอบ
 * ผลอ้างอิงค่าที่บันทึกแล้วในฐานข้อมูล (ไม่ใช่ค่าที่ยังไม่บันทึกในฟอร์ม)
 */
export default function CheckinTestPanel({ companyId, simulatedPin }) {
  const { t } = useLang()
  const [running, setRunning] = useState(null)
  const [result, setResult] = useState(null)
  const [source, setSource] = useState(null)
  const [error, setError] = useState(null)

  async function run(mode) {
    setRunning(mode)
    setError(null)
    try {
      let coords = { latitude: null, longitude: null }
      let usedSource = { mode, accuracy: null }
      if (mode === 'device') {
        const best = await watchBestPosition()
        coords = { latitude: best.latitude, longitude: best.longitude }
        usedSource = { mode, accuracy: Math.round(best.accuracy) }
      } else if (mode === 'pin' && simulatedPin) {
        coords = { latitude: simulatedPin.lat, longitude: simulatedPin.lng }
      }
      const data = await testCheckinPoint({ ...coords, company_id: companyId })
      setResult(data)
      setSource(usedSource)
    } catch (err) {
      // ข้อผิดพลาดจาก geolocation มีแค่ code ตัวเลข จึงแปลงเป็นข้อความที่อ่านเข้าใจ
      if (typeof err?.code === 'number') {
        setError({ code: 'GEOLOCATION_ERROR', message: err.code === 1 ? t('organization.geoDeniedMsg') : t('organization.geoTimeoutMsg') })
      } else {
        setError(err)
      }
    } finally {
      setRunning(null)
    }
  }

  const busy = Boolean(running)
  const sourceText = source
    ? source.mode === 'device'
      ? t('organization.testSourceDevice', { accuracy: source.accuracy ?? '-' })
      : source.mode === 'pin'
        ? t('organization.testSourcePin')
        : t('organization.testSourceNone')
    : ''

  return (
    <section className="ctp" aria-label={t('organization.testTitle')}>
      <div className="ctp__head">
        <div>
          <h4 className="ctp__title">{t('organization.testTitle')}</h4>
          <p className="mut">{t('organization.testSubtitle')}</p>
        </div>
      </div>

      <div className="ctp__actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => run('device')} disabled={busy || !companyId}>
          {running === 'device' ? t('organization.fetchingGps') : t('organization.testWithDeviceBtn')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => run('pin')}
          disabled={busy || !companyId || !simulatedPin}
          title={simulatedPin ? undefined : t('organization.testPinHint')}
        >
          {running === 'pin' ? t('organization.testRunning') : t('organization.testWithPinBtn')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => run('none')} disabled={busy || !companyId}>
          {running === 'none' ? t('organization.testRunning') : t('organization.testWithoutGpsBtn')}
        </button>
      </div>
      {!companyId && <p className="mut">{t('organization.testSelectCompany')}</p>}

      {error && <ErrorMessage error={error} showCode onDismiss={() => setError(null)} />}

      {result && (
        <div className="ctp__result" aria-live="polite">
          <dl className="ctp__facts">
            <div>
              <dt>{t('organization.testServerTime')}</dt>
              <dd className="mono">{result.server_time}</dd>
            </div>
            <div>
              <dt>{t('organization.testIpSeen')}</dt>
              <dd className="mono">{result.ip || '-'}</dd>
            </div>
            <div>
              <dt>{t('organization.testCoords')}</dt>
              <dd>
                <span className="mono">
                  {result.latitude != null ? `${Number(result.latitude).toFixed(6)}, ${Number(result.longitude).toFixed(6)}` : '-'}
                </span>{' '}
                · {sourceText}
              </dd>
            </div>
          </dl>

          <div className="ctp__table-wrap">
            <table className="ctp__table">
              <thead>
                <tr>
                  <th scope="col">{t('organization.testColPoint')}</th>
                  <th scope="col">{t('organization.testColIp')}</th>
                  <th scope="col">{t('organization.testColGps')}</th>
                  <th scope="col">{t('organization.testColResult')}</th>
                </tr>
              </thead>
              <tbody>
                {result.locations.length === 0 && (
                  <tr>
                    <td colSpan={4} className="mut">{t('organization.testNoPoints')}</td>
                  </tr>
                )}
                {result.locations.map((loc) => (
                  <tr key={loc.id}>
                    <td>{loc.name}</td>
                    <td>
                      <CheckCell
                        value={loc.ip_match}
                        passLabel={t('organization.testIpMatch')}
                        failLabel={t('organization.testIpMismatch')}
                        offLabel={t('organization.checkOff')}
                      />
                    </td>
                    <td>
                      <CheckCell
                        value={loc.inside_radius}
                        passLabel={t('organization.testInside')}
                        failLabel={t('organization.testOutside')}
                        offLabel={t('organization.checkOff')}
                      />
                      <div className="mut">
                        {loc.distance_m != null
                          ? t('organization.testDistance', { distance: loc.distance_m, radius: loc.radius_m })
                          : t('organization.testNoDistance')}
                      </div>
                    </td>
                    <td>
                      <StatusBadge
                        variant={loc.pass ? 'success' : 'danger'}
                        label={loc.pass ? t('organization.haversinePass') : t('organization.testFail')}
                        showDot={false}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <OutcomeRow label={t('organization.testLocationOutcome')} outcome={result.location} />
          <OutcomeRow
            label={t('organization.testCheckInOutcome')}
            outcome={result.check_in}
            extra={
              result.check_in?.pass && result.check_in?.status_if_now
                ? t('organization.testStatusIfNow', { status: t(`attendance.status.${result.check_in.status_if_now}`) })
                : null
            }
          />
          <OutcomeRow
            label={t('organization.testCheckOutOutcome')}
            outcome={result.check_out}
            extra={
              result.check_out?.pass
                ? result.check_out.early_leave
                  ? t('organization.testEarlyLeave', { time: result.check_out.work_end })
                  : t('organization.testNormalLeave', { time: result.check_out.work_end })
                : null
            }
          />
          <p className="mut">{t('organization.testFootnote')}</p>
        </div>
      )}
    </section>
  )
}

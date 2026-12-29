// ชิ้นส่วนของหน้ารายงาน (Feature 13) ใช้ทั้งตัวอย่างบนหน้าจอและ PDF
export const DASH = '–'

export function Dot({ tone }) {
  return <i className={`rpt-dot rpt-tone--${tone}`} />
}

export function Chip({ tone, children }) {
  return (
    <span className="rpt-chip">
      <Dot tone={tone} />
      {children}
    </span>
  )
}

/** แถบสัดส่วน · parts: [[tone, จำนวน]] · tone ว่าง = พื้นที่ที่เหลือ */
export function Bar({ parts }) {
  return (
    <div className="rpt-bar">
      {parts.filter(([, value]) => value > 0).map(([tone, value], index) => (
        <i key={tone ?? `rest-${index}`} className={tone ? `rpt-tone--${tone}` : undefined} style={{ flexGrow: value }} />
      ))}
    </div>
  )
}

/** แถบค่าเทียบกับค่าเต็ม พร้อมข้อความท้ายแถบ */
export function Meter({ value, max, tone = 'ok', label }) {
  return (
    <div className="rpt-meter">
      <Bar parts={[[tone, Math.min(value, max)], [null, Math.max(0, max - value)]]} />
      <span>{label}</span>
    </div>
  )
}

export function Legend({ items }) {
  return (
    <div className="rpt-legend">
      {items.map(([tone, label]) => (
        <span key={label}>
          <Dot tone={tone} />
          {label}
        </span>
      ))}
    </div>
  )
}

export function Person({ person, detail }) {
  return (
    <div className="rpt-person">
      <span className="rpt-avatar">{person.name.replace(/^[เแโใไ]/, '')[0]}</span>
      <div>
        <b>{person.name}</b>
        <span className="rpt-code">{detail ?? person.code}</span>
      </div>
    </div>
  )
}

export function PersonLine({ person }) {
  return (
    <>
      <b>{person.name}</b> <span className="rpt-code">{person.code}</span>
    </>
  )
}

/** items: [{ label, value, unit, tone, note }] */
export function Kpis({ items }) {
  return (
    <div className="rpt-kpis" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map(({ label, value, unit, tone, note }) => (
        <div key={label} className="rpt-kpi">
          <span>
            {tone && <Dot tone={tone} />}
            {label}
          </span>
          <b>
            {value} <small>{unit}</small>
          </b>
          {note && <em>{note}</em>}
        </div>
      ))}
    </div>
  )
}

/** กราฟแท่งขนาดเล็ก · bars: [{ key, value, height, label }] แท่งสุดท้ายคือเดือนของรายงาน */
export function MiniBars({ title, tone, bars }) {
  return (
    <div className="rpt-mini">
      {title && (
        <span>
          <Dot tone={tone} />
          {title}
        </span>
      )}
      <div>
        {bars.map((bar, index) => (
          <p key={bar.key}>
            <b>{bar.value}</b>
            <i className={`rpt-tone--${tone}${index === bars.length - 1 ? '' : ' rpt-mini__past'}`} style={{ height: bar.height }} />
            <small>{bar.label}</small>
          </p>
        ))}
      </div>
    </div>
  )
}

function Table({ block, from, to }) {
  return (
    <table className={block.tableClass}>
      <thead>
        <tr>
          {block.heads.map((head) => (
            <th key={head.key ?? head.label} className={head.className} style={head.width ? { width: head.width } : undefined}>
              {head.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {block.rows.slice(from, to).map((cells, rowIndex) => (
          <tr key={from + rowIndex}>
            {cells.length === 1 && block.heads.length > 1 ? (
              <td colSpan={block.heads.length}>{cells[0]}</td>
            ) : (
              cells.map((cell, index) => (
                <td key={block.heads[index].key ?? block.heads[index].label} className={cell?.off ? 'rpt-off' : block.heads[index].className}>
                  {cell?.off ? null : cell}
                </td>
              ))
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** block เดียวของรายงาน · node = เนื้อหาคงที่ · rows = ตารางที่แสดงเฉพาะแถว from ถึง to */
export function ReportBlock({ block, from = 0, to }) {
  const body = block.rows ? <Table block={block} from={from} to={to} /> : block.node
  if (!block.title) {
    return <div data-block={block.key}>{body}</div>
  }
  return (
    <section className="rpt-card" data-block={block.key}>
      <div className="rpt-card__head">
        <h2>{block.title}</h2>
        {block.extra}
      </div>
      {body}
    </section>
  )
}

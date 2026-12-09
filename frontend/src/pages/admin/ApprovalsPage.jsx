// หน้ารออนุมัติ (Feature 7) · ใบลาและคำขอแก้เวลาอนุมัติได้เฉพาะ Super admin · คำขอทรัพย์สินรอ Feature 10
import { useEffect, useState } from "react";
import { approvalsApi, openAttachment } from "../../api/approvals.js";
import {
  ConfirmDialog,
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { useAuth } from "../../contexts/authContextValue.js";
import { formatDate, formatTime, STATUS_LABELS } from "../attendanceFormat.js";
import { Kpi, Toast } from "../attendanceShared.jsx";

const TYPE_LABELS = { leave: "ใบลา", time_correction: "ขอแก้เวลา" };
const REQUEST_STATUS = {
  pending: { label: "รออนุมัติ", variant: "info" },
  need_reason: { label: "รอพนักงานชี้แจง", variant: "warning" },
  approved: { label: "อนุมัติแล้ว", variant: "success" },
  rejected: { label: "ไม่อนุมัติ", variant: "danger" },
};
const PERIOD_LABELS = { full: "เต็มวัน", am: "ครึ่งเช้า", pm: "ครึ่งบ่าย" };
const HISTORY_LABELS = {
  approve: "อนุมัติ",
  reject: "ปฏิเสธ",
  ask_reason: "ขอเหตุผลเพิ่ม",
};

const ACTIONS = {
  approve: {
    title: "อนุมัติคำขอ",
    confirm: "อนุมัติ",
    variant: "primary",
    requireReason: false,
    label: "ความเห็น (ไม่บังคับ)",
  },
  reject: {
    title: "ปฏิเสธคำขอ",
    confirm: "ปฏิเสธ",
    variant: "danger",
    requireReason: true,
    label: "เหตุผลที่ปฏิเสธ",
  },
  askReason: {
    title: "ขอเหตุผลเพิ่ม",
    confirm: "ส่งคำขอ",
    variant: "primary",
    requireReason: true,
    label: "สิ่งที่ต้องการให้ชี้แจง",
  },
};

function RequestStatus({ status }) {
  const s = REQUEST_STATUS[status] ?? { label: status, variant: "neutral" };
  return <StatusBadge variant={s.variant} label={s.label} />;
}

function summaryOf(item) {
  const d = item.detail;
  if (item.type === "leave") {
    const range =
      d.start_date === d.end_date
        ? formatDate(d.start_date)
        : `${formatDate(d.start_date)} – ${formatDate(d.end_date)}`;
    return `${d.leave_type_name} · ${range} · ${PERIOD_LABELS[d.period] ?? d.period} · ${d.total_days} วัน`;
  }
  return `${formatDate(d.work_date)} · ${formatTime(d.current_check_in)}–${formatTime(d.current_check_out)} → ${
    d.new_check_in ? formatTime(d.new_check_in) : "คงเดิม"
  }–${d.new_check_out ? formatTime(d.new_check_out) : "คงเดิม"}`;
}

export default function ApprovalsPage() {
  const { role } = useAuth();
  const isSuperAdmin = role === "SA";

  const [filters, setFilters] = useState({
    type: "",
    status: "pending",
    month: "",
  });
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState(null);

  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState(null);
  const [action, setAction] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    let cancelled = false;
    async function fetchRows() {
      setLoading(true);
      setError(null);
      try {
        const res = await approvalsApi.list(filters);
        if (!cancelled) {
          setRows(res.data ?? []);
          setMeta(res.meta);
        }
      } catch (e) {
        if (!cancelled) setError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchRows();
    return () => {
      cancelled = true;
    };
  }, [filters, refreshKey, isSuperAdmin]);

  useEffect(() => {
    if (!selected) return undefined;
    let cancelled = false;
    approvalsApi
      .show(selected.type, selected.id)
      .then((res) => {
        if (!cancelled) {
          setDetail(res.data);
          setDetailError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setDetailError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  async function confirmAction(comment) {
    const fn = {
      approve: approvalsApi.approve,
      reject: approvalsApi.reject,
      askReason: approvalsApi.askReason,
    }[action];
    setSaving(true);
    try {
      const res = await fn(detail.type, detail.id, comment);
      setToast({
        type: "success",
        message: `${res.message} · ${detail.employee.name}`,
      });
      setDetail(res.data);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setToast(null);
      setDetailError(e);
    } finally {
      setSaving(false);
      setAction(null);
    }
  }

  const setFilter = (key) => (e) =>
    setFilters({ ...filters, [key]: e.target.value });

  if (!isSuperAdmin) {
    return (
      <div className="att-page">
        <header className="att-header">
          <div>
            <h1 className="att-header__title">รออนุมัติ</h1>
            <p className="att-header__sub">
              ใบลาและคำขอแก้เวลาอนุมัติได้เฉพาะ Super admin
            </p>
          </div>
        </header>
        <section className="att-card">
          คำขอทรัพย์สินที่ HR และ Admin อนุมัติได้จะแสดงที่หน้านี้เมื่อเปิดใช้
          Feature 10 ทรัพย์สิน
        </section>
      </div>
    );
  }

  const columns = [
    {
      key: "type",
      label: "ประเภท",
      render: (r) => (
        <StatusBadge
          variant="neutral"
          showDot={false}
          label={TYPE_LABELS[r.type]}
        />
      ),
    },
    {
      key: "employee",
      label: "พนักงาน",
      render: (r) => (
        <div className="att-cell">
          <span className="att-cell__main">
            {r.employee.name}
            {r.employee.is_own && (
              <>
                {" "}
                <StatusBadge
                  variant="warning"
                  showDot={false}
                  label="คำขอของท่าน"
                />
              </>
            )}
          </span>
          <span className="att-cell__sub">
            {r.employee.employee_code} · {r.employee.team ?? "ไม่มีทีม"} ·{" "}
            {r.employee.company}
          </span>
        </div>
      ),
    },
    {
      key: "summary",
      label: "รายละเอียด",
      render: (r) => <span className="att-note">{summaryOf(r)}</span>,
    },
    {
      key: "deadline",
      label: "กำหนดอนุมัติ",
      render: (r) => {
        const overdue =
          r.is_open && r.deadline && meta && r.deadline < meta.server_date;
        return r.deadline ? (
          <StatusBadge
            variant={overdue ? "danger" : "neutral"}
            showDot={overdue}
            label={`${formatDate(r.deadline)}${overdue ? " (เลยกำหนด)" : ""}`}
          />
        ) : (
          "-"
        );
      },
    },
    {
      key: "status",
      label: "สถานะ",
      render: (r) => <RequestStatus status={r.status} />,
    },
    {
      key: "open",
      label: "",
      align: "right",
      render: (r) => (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => {
            setDetail(null);
            setDetailError(null);
            setSelected({ type: r.type, id: r.id });
          }}
        >
          ดูรายละเอียด
        </button>
      ),
    },
  ];

  const d = detail?.detail;
  // กติกาเดียวกับ Backend: อนุมัติและขอเหตุผลได้เฉพาะ pending · ปฏิเสธได้ทั้ง pending และ need_reason
  // คำขอของตนเองต้องให้ Super admin คนอื่นตัดสิน จึงไม่แสดงปุ่ม (Backend ตอบ 403 CANNOT_DECIDE_SELF)
  const isOwn = Boolean(detail?.employee?.is_own);
  const canDecide = !isOwn && detail?.status === "pending";
  const canReject =
    !isOwn &&
    Boolean(detail) &&
    ["pending", "need_reason"].includes(detail.status);

  return (
    <div className="att-page">
      <Toast toast={toast} onClose={() => setToast(null)} />
      {error && (
        <ErrorMessage
          error={error}
          showCode
          onRetry={() => setRefreshKey((k) => k + 1)}
        />
      )}

      {meta && (
        <section className="att-kpis">
          <Kpi label="ทั้งหมดตามตัวกรอง" value={meta.total} tone="info" />
          <Kpi label="ใบลา" value={meta.counts.leave} />
          <Kpi label="ขอแก้เวลา" value={meta.counts.time_correction} />
          <Kpi
            label="เลยกำหนดอนุมัติ"
            value={meta.overdue}
            hint="ต้องอนุมัติก่อนสิ้นเดือนตามกติกาบริษัท"
            tone="danger"
          />
        </section>
      )}

      <div className="att-split">
        <section className="att-card">
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={loading}
            emptyMessage="ไม่มีคำขอตามเงื่อนไขที่เลือก"
            filters={
              <div className="att-filters">
                <select
                  className="input-control"
                  aria-label="ประเภทคำขอ"
                  value={filters.type}
                  onChange={setFilter("type")}
                >
                  <option value="">ทุกประเภท</option>
                  <option value="leave">ใบลา</option>
                  <option value="time_correction">ขอแก้เวลา</option>
                </select>
                <select
                  className="input-control"
                  aria-label="สถานะ"
                  value={filters.status}
                  onChange={setFilter("status")}
                >
                  {Object.entries(REQUEST_STATUS).map(([value, s]) => (
                    <option key={value} value={value}>
                      {s.label}
                    </option>
                  ))}
                  <option value="all">ทุกสถานะ</option>
                </select>
                <input
                  type="month"
                  className="input-control"
                  aria-label="เดือนของคำขอ"
                  value={filters.month}
                  onChange={setFilter("month")}
                />
              </div>
            }
          />
        </section>

        <section className="att-card">
          <h2 className="att-card__title">รายละเอียดคำขอ</h2>
          {!selected && (
            <p className="att-cell__sub">
              เลือกคำขอจากตารางเพื่อดูรายละเอียดและดำเนินการ
            </p>
          )}
          {detailError && (
            <ErrorMessage
              error={detailError}
              title="ดำเนินการไม่สำเร็จ"
              showCode
              onDismiss={() => setDetailError(null)}
            />
          )}
          {selected && !detail && !detailError && (
            <p className="att-cell__sub">กำลังโหลด...</p>
          )}

          {detail && (
            <div className="att-punch">
              <div className="att-cell">
                <span className="att-cell__main">
                  {TYPE_LABELS[detail.type]} · {detail.employee.name} (
                  {detail.employee.employee_code})
                </span>
                <span className="att-cell__sub">
                  ยื่นเมื่อ{" "}
                  {new Date(detail.submitted_at).toLocaleString("th-TH", {
                    timeZone: "Asia/Bangkok",
                  })}{" "}
                  · กำหนดอนุมัติ {formatDate(detail.deadline)}
                </span>
                <RequestStatus status={detail.status} />
              </div>

              {detail.type === "leave" ? (
                <div className="att-punch__times">
                  <div className="att-punch__slot">
                    <span className="att-punch__slot-label">
                      {d.leave_type_name} · {PERIOD_LABELS[d.period]}
                    </span>
                    <span className="att-punch__slot-value">
                      {d.total_days} วัน
                    </span>
                    <span className="att-cell__sub">
                      {formatDate(d.start_date)} – {formatDate(d.end_date)}
                    </span>
                  </div>
                  <div className="att-punch__slot">
                    <span className="att-punch__slot-label">ไฟล์แนบ</span>
                    {d.attachments.length === 0 && (
                      <span className="att-cell__sub">ไม่มี</span>
                    )}
                    {d.attachments.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="btn btn-ghost btn-sm att-attachment"
                        title={a.name}
                        onClick={() =>
                          openAttachment(a.id).catch((e) => setDetailError(e))
                        }
                      >
                        <span className="att-attachment__name">{a.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="att-punch__times">
                  <div className="att-punch__slot">
                    <span className="att-punch__slot-label">
                      เวลาเดิม · {formatDate(d.work_date)}
                    </span>
                    <span className="att-punch__slot-value">
                      {formatTime(d.current_check_in)} –{" "}
                      {formatTime(d.current_check_out)}
                    </span>
                    <span className="att-cell__sub">
                      {d.current_status
                        ? STATUS_LABELS[d.current_status]
                        : "ไม่มีการลงเวลา"}
                    </span>
                  </div>
                  <div className="att-punch__slot">
                    <span className="att-punch__slot-label">ขอแก้เป็น</span>
                    <span className="att-punch__slot-value">
                      {d.new_check_in ? formatTime(d.new_check_in) : "คงเดิม"} –{" "}
                      {d.new_check_out ? formatTime(d.new_check_out) : "คงเดิม"}
                    </span>
                    <span className="att-cell__sub">
                      อนุมัติแล้วระบบคำนวณสถานะสายใหม่ให้
                    </span>
                  </div>
                </div>
              )}

              <div className="att-cell">
                <span className="att-punch__slot-label">เหตุผลของพนักงาน</span>
                <span>{d.reason}</span>
              </div>

              <div className="att-cell">
                <span className="att-punch__slot-label">ประวัติการอนุมัติ</span>
                {detail.history.length === 0 && (
                  <span className="att-cell__sub">ยังไม่มีการดำเนินการ</span>
                )}
                {detail.history.map((h) => (
                  <span key={h.id} className="att-cell__sub">
                    {new Date(h.acted_at).toLocaleString("th-TH", {
                      timeZone: "Asia/Bangkok",
                    })}{" "}
                    · {h.actor} · {HISTORY_LABELS[h.action]}
                    {h.comment ? ` — ${h.comment}` : ""}
                  </span>
                ))}
              </div>

              {isOwn && detail.is_open && (
                <div className="att-toast att-toast--warning" role="note">
                  คำขอนี้เป็นของท่านเอง ต้องให้ Super admin
                  ท่านอื่นเป็นผู้อนุมัติ
                </div>
              )}

              {(canDecide || canReject) && (
                <div className="att-filters">
                  {canDecide && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setAction("approve")}
                    >
                      อนุมัติ
                    </button>
                  )}
                  {canReject && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setAction("reject")}
                    >
                      ปฏิเสธ
                    </button>
                  )}
                  {canDecide && detail.type === "leave" && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setAction("askReason")}
                    >
                      ขอเหตุผลเพิ่ม
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(action)}
        title={action ? ACTIONS[action].title : ""}
        description={
          detail
            ? `${TYPE_LABELS[detail.type]} ของ ${detail.employee.name} · ${summaryOf(detail)}`
            : ""
        }
        confirmLabel={action ? ACTIONS[action].confirm : "ยืนยัน"}
        variant={action ? ACTIONS[action].variant : "primary"}
        showReason
        requireReason={action ? ACTIONS[action].requireReason : false}
        reasonLabel={action ? ACTIONS[action].label : ""}
        loading={saving}
        onConfirm={confirmAction}
        onCancel={() => setAction(null)}
      />
    </div>
  );
}

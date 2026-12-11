// หน้ารออนุมัติ (Feature 7) · ใบลาและคำขอแก้เวลาอนุมัติได้เฉพาะ Super admin · คำขอทรัพย์สินรอ Feature 10
import { useEffect, useId, useMemo, useState } from "react";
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
import AssetApprovalsPanel from "../../components/assets/AssetApprovalsPanel.jsx";
import "./approvals.css";

const TYPE_LABELS = { leave: "ใบลา", time_correction: "ขอแก้เวลา" };
const REQUEST_STATUS = {
  pending: { label: "รออนุมัติ", variant: "info" },
  need_reason: { label: "รอพนักงานชี้แจง", variant: "warning" },
  approved: { label: "อนุมัติแล้ว", variant: "success" },
  rejected: { label: "ไม่อนุมัติ", variant: "danger" },
};
const PERIOD_LABELS = { full: "เต็มวัน", am: "ครึ่งเช้า", pm: "ครึ่งบ่าย", hourly: "รายชั่วโมง" };

/** ช่วงเวลาที่ลา: รายชั่วโมงแสดงเวลา · เต็มวันที่คร่อมหลายวันแสดงเป็น "หลายวัน" (ตกลง 11 ธ.ค. 2569) */
function leavePeriodLabel(d) {
  if (d.period === "hourly" && d.start_time && d.end_time) {
    return `รายชั่วโมง ${d.start_time}–${d.end_time} น. (${d.hours} ชม.)`;
  }
  if (d.period === "full" && d.end_date !== d.start_date) return "หลายวัน";
  return PERIOD_LABELS[d.period] ?? d.period;
}

/** จำนวนวันลา และส่วนที่ไม่รับค่าจ้าง (ถ้ามี) */
function leaveDaysLabel(d) {
  return Number(d.unpaid_days) > 0
    ? `${d.total_days} วัน (ไม่รับค่าจ้าง ${d.unpaid_days} วัน)`
    : `${d.total_days} วัน`;
}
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

function formatDateTime(value) {
  if (!value || typeof value !== "string") return "-";
  const datePart = value.slice(0, 10);
  const timeMatch = value.match(/[T ](\d{2}:\d{2})/);
  const dateText = formatDate(datePart);
  return timeMatch ? `${dateText} ${timeMatch[1]} น.` : dateText;
}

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
    return `${d.leave_type_name} · ${range} · ${leavePeriodLabel(d)} · ${leaveDaysLabel(d)}`;
  }
  return `${formatDate(d.work_date)} · ${formatTime(d.current_check_in)}–${formatTime(d.current_check_out)} → ${
    d.new_check_in ? formatTime(d.new_check_in) : "คงเดิม"
  }–${d.new_check_out ? formatTime(d.new_check_out) : "คงเดิม"}`;
}

export default function ApprovalsPage() {
  const { user, role } = useAuth();
  const isSuperAdmin = role === "SA";
  const isAssetApprover = role === "HR" || role === "ADMIN";

  const searchInputId = useId();
  const statusSelectId = useId();
  const monthInputId = useId();
  const detailModalTitleId = useId();

  const [activeTab, setActiveTab] = useState("all");
  const [filters, setFilters] = useState({
    type: "",
    status: "pending",
    month: "",
  });
  const [searchQuery, setSearchQuery] = useState("");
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
    if (!isSuperAdmin || activeTab === "asset") return undefined;
    let cancelled = false;
    async function fetchRows() {
      setLoading(true);
      setError(null);
      try {
        const res = await approvalsApi.list(filters);
        if (!cancelled) {
          setRows(res.data ?? []);
          setMeta(res.meta ?? null);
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
  }, [filters, refreshKey, isSuperAdmin, activeTab]);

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

  // ปิด Detail Modal ด้วยปุ่ม Escape (เมื่อ ConfirmDialog ไม่ได้เปิดทับอยู่)
  useEffect(() => {
    if (!selected || action) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelected(null);
        setDetail(null);
        setDetailError(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selected, action]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeTab === "history" && r.is_open) return false;
      if (!q) return true;
      const name = (r.employee?.name || "").toLowerCase();
      const code = (r.employee?.employee_code || "").toLowerCase();
      const idText = String(r.id || "").toLowerCase();
      return name.includes(q) || code.includes(q) || idText.includes(q);
    });
  }, [rows, searchQuery, activeTab]);

  function closeDetailModal() {
    setSelected(null);
    setDetail(null);
    setDetailError(null);
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab);
    closeDetailModal();
    if (nextTab === "asset") return;

    setFilters((prev) => {
      if (nextTab === "history") {
        return { ...prev, type: "", status: "all" };
      }
      const nextStatus =
        prev.status === "all" && activeTab === "history"
          ? "pending"
          : prev.status;
      return {
        ...prev,
        type: nextTab === "all" ? "" : nextTab,
        status: nextStatus,
      };
    });
  }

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
    setFilters((prev) => ({ ...prev, [key]: e.target.value }));

  // Lead / Employee ไม่มีสิทธิ์อนุมัติคำขอ
  if (!isSuperAdmin && !isAssetApprover) {
    return (
      <div className="att-page">
        <header className="att-header">
          <div>
            <h1 className="att-header__title">รออนุมัติ</h1>
            <p className="att-header__sub">กล่องรวมคำขอรออนุมัติ</p>
          </div>
        </header>
        <section className="att-card apr-denied-card">
          <StatusBadge variant="danger" label="ไม่มีสิทธิ์เข้าถึงหน้านี้" />
          <h2 className="att-card__title">
            บทบาทปัจจุบันไม่มีสิทธิ์อนุมัติคำขอ
          </h2>
          <p className="att-cell__sub">
            สิทธิ์การอนุมัติจำกัดเฉพาะ Super admin (CEO)
            สำหรับใบลาและคำขอแก้เวลา และ HR / Admin / Super admin
            สำหรับคำขอทรัพย์สินเท่านั้น
          </p>
        </section>
      </div>
    );
  }

  // HR / Admin เห็นเฉพาะขอบเขตคำขอทรัพย์สิน (Feature 10)
  if (!isSuperAdmin) {
    return (
      <div className="att-page">
        <header className="att-header"></header>
        <div className="apr-scope-banner" role="status">
          <div>
            <strong>สิทธิ์การอนุมัติของท่าน (เฉพาะคำขอทรัพย์สิน):</strong>{" "}
            ใบลาและคำขอแก้ไขเวลาจะถูกส่งตรงถึง Super admin (CEO)
            เพียงผู้เดียวตามนโยบายบริษัท
          </div>
          <StatusBadge
            variant="info"
            label={user?.company_name || "เฉพาะบริษัทที่สังกัด"}
          />
        </div>
        {/* HR และ Admin อนุมัติได้เฉพาะคำขอทรัพย์สิน (Feature 10) */}
        <AssetApprovalsPanel />
      </div>
    );
  }

  const leaveCount = meta?.counts?.leave ?? 0;
  const timeCount = meta?.counts?.time_correction ?? 0;
  const filterTotal = leaveCount + timeCount;
  const overdueCount = meta?.overdue ?? 0;
  // เงื่อนไขออกรายงานนับคำขอค้างทุกประเภทของเดือนที่เลือกจาก Backend (meta.gate) ไม่ขึ้นกับแท็บหรือสถานะที่เลือก
  const gateTotal = meta?.gate?.total ?? filterTotal;
  const gateOverdue = meta?.gate?.overdue ?? overdueCount;
  const gatePassed = meta?.gate
    ? meta.gate.passed
    : filters.status === "pending" && filterTotal === 0;
  // จำนวนวันก่อนสิ้นเดือนตาม SYSTEM_SETTING.approval_deadline_days ที่ Super admin ตั้ง
  const deadlineDays = meta?.approval_deadline_days;
  const deadlineText =
    deadlineDays === null || deadlineDays === undefined
      ? "ก่อนกำหนดอนุมัติของบริษัท"
      : deadlineDays === 0
        ? "ภายในวันสิ้นเดือน"
        : `ก่อนสิ้นเดือน ${deadlineDays} วัน`;
  const leavePct =
    filterTotal > 0 ? Math.round((leaveCount / filterTotal) * 100) : 0;
  const timePct = filterTotal > 0 ? 100 - leavePct : 0;

  const columns = [
    {
      key: "type",
      label: "ประเภท",
      render: (r) => (
        <StatusBadge
          variant={r.type === "leave" ? "warning" : "info"}
          showDot={false}
          label={TYPE_LABELS[r.type] || r.type}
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
          r.is_open &&
          r.deadline &&
          meta?.server_date &&
          r.deadline < meta.server_date;
        return r.deadline ? (
          <StatusBadge
            variant={overdue ? "danger" : "neutral"}
            showDot={Boolean(overdue)}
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
      label: "จัดการ",
      align: "right",
      render: (r) => (
        <button
          type="button"
          className="btn btn-secondary btn-sm apr-touch-btn"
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

      {/* Monthly Report Approval Gate Banner */}
      {meta && (
        <div
          className={`apr-gate-banner ${gatePassed ? "apr-gate-banner--clear" : ""}`}
          role="status"
        >
          <div>
            <strong>
              {gatePassed
                ? "สถานะการออกรายงานประจำเดือนพร้อมแล้ว"
                : "แจ้งเตือนกำหนดอนุมัติก่อนออกรายงานประจำเดือน"}
            </strong>
            <div className="apr-gate-banner__sub">
              {gatePassed
                ? "ไม่มีคำขอลาหรือคำขอแก้ไขเวลาค้างพิจารณา สามารถดำเนินการออกรายงานประจำเดือนได้"
                : `ต้องอนุมัติคำขอลาและคำขอแก้ไขเวลาให้ครบ${deadlineText} หากยังมีคำขอค้างจะไม่สามารถออกรายงานเดือนนั้นได้${gateOverdue > 0 ? ` (เลยกำหนดแล้ว ${gateOverdue} รายการ)` : ""}`}
            </div>
          </div>
          <StatusBadge
            variant={
              gatePassed ? "success" : gateOverdue > 0 ? "danger" : "warning"
            }
            label={
              gatePassed
                ? "พร้อมออกรายงาน"
                : gateOverdue > 0
                  ? `เลยกำหนด ${gateOverdue} รายการ`
                  : `ค้าง ${gateTotal} รายการ`
            }
          />
        </div>
      )}

      {/* KPI 4 Cards */}
      {meta && (
        <section className="att-kpis" aria-label="สรุปจำนวนคำขอรออนุมัติ">
          <Kpi label="ทั้งหมดตามตัวกรอง" value={meta.total} tone="info" />
          <Kpi label="ใบลา" value={leaveCount} />
          <Kpi label="ขอแก้เวลา" value={timeCount} />
          <Kpi
            label="เลยกำหนดอนุมัติ"
            value={overdueCount}
            hint={`ต้องอนุมัติ${deadlineText}`}
            tone="danger"
          />
        </section>
      )}

      {/* Stacked Proportion Bar */}
      {meta && activeTab !== "history" && activeTab !== "asset" && (
        <section className="apr-prop-card" aria-label="สัดส่วนคำขอตามประเภท">
          <div className="apr-prop-head">
            <strong>
              สัดส่วนคำขอตามตัวกรองปัจจุบัน ({filterTotal} รายการ)
            </strong>
            <div className="apr-prop-legend">
              <button
                type="button"
                className="apr-prop-btn"
                onClick={() => handleTabChange("leave")}
              >
                <span className="apr-dot apr-dot--leave" />
                ใบลา <strong>{leaveCount}</strong> ({leavePct}%)
              </button>
              <button
                type="button"
                className="apr-prop-btn"
                onClick={() => handleTabChange("time_correction")}
              >
                <span className="apr-dot apr-dot--time" />
                ขอแก้เวลา <strong>{timeCount}</strong> ({timePct}%)
              </button>
            </div>
          </div>
          <div className="apr-bar">
            {filterTotal > 0 ? (
              <>
                {leaveCount > 0 && (
                  <button
                    type="button"
                    className="apr-seg apr-seg--leave"
                    style={{ width: `${leavePct}%` }}
                    title={`ใบลา: ${leaveCount} รายการ (${leavePct}%)`}
                    aria-label={`กรองเฉพาะใบลา ${leaveCount} รายการ`}
                    onClick={() => handleTabChange("leave")}
                  />
                )}
                {timeCount > 0 && (
                  <button
                    type="button"
                    className="apr-seg apr-seg--time"
                    style={{ width: `${timePct}%` }}
                    title={`ขอแก้เวลา: ${timeCount} รายการ (${timePct}%)`}
                    aria-label={`กรองเฉพาะคำขอแก้เวลา ${timeCount} รายการ`}
                    onClick={() => handleTabChange("time_correction")}
                  />
                )}
              </>
            ) : (
              <div
                className="apr-seg apr-seg--clear"
                style={{ width: "100%" }}
              />
            )}
          </div>
        </section>
      )}

      {/* Tabs Bar */}
      <div className="apr-tabs" role="tablist" aria-label="ประเภทคำขอรออนุมัติ">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "all"}
          className={`apr-tab ${activeTab === "all" ? "apr-tab--active" : ""}`}
          onClick={() => handleTabChange("all")}
        >
          ทั้งหมด
          {meta && <span className="apr-tab__count">{meta.total}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "leave"}
          className={`apr-tab ${activeTab === "leave" ? "apr-tab--active" : ""}`}
          onClick={() => handleTabChange("leave")}
        >
          คำขอลา
          {meta && <span className="apr-tab__count">{leaveCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "time_correction"}
          className={`apr-tab ${activeTab === "time_correction" ? "apr-tab--active" : ""}`}
          onClick={() => handleTabChange("time_correction")}
        >
          คำขอแก้เวลา
          {meta && <span className="apr-tab__count">{timeCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "asset"}
          className={`apr-tab ${activeTab === "asset" ? "apr-tab--active" : ""}`}
          onClick={() => handleTabChange("asset")}
        >
          คำขอทรัพย์สิน
          <span className="apr-tab__count">0</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          className={`apr-tab ${activeTab === "history" ? "apr-tab--active" : ""}`}
          onClick={() => handleTabChange("history")}
        >
          ประวัติที่ดำเนินการแล้ว
        </button>
      </div>

      {/* Full-width Table Section */}
      {activeTab === "asset" ? (
        // Super admin อนุมัติคำขอทรัพย์สินในแท็บนี้ (Feature 10)
        <AssetApprovalsPanel />
      ) : (
        <section className="att-card apr-full-card">
          <DataTable
            columns={columns}
            rows={filteredRows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={loading}
            emptyMessage="ไม่มีคำขอตามเงื่อนไขที่เลือก"
            filters={
              <div className="att-filters">
                <input
                  id={searchInputId}
                  type="search"
                  className="input-control apr-touch-input"
                  aria-label="ค้นหาชื่อหรือรหัสพนักงาน"
                  placeholder="ค้นหาชื่อหรือรหัสพนักงาน..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {activeTab !== "history" && (
                  <select
                    id={statusSelectId}
                    className="input-control apr-touch-input"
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
                )}
                <input
                  id={monthInputId}
                  type="month"
                  className="input-control apr-touch-input"
                  aria-label="เดือนของคำขอ"
                  value={filters.month}
                  onChange={setFilter("month")}
                />
              </div>
            }
          />
        </section>
      )}

      {/* Detail Modal / Popup */}
      {selected && (
        <div
          className="apr-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={detailModalTitleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetailModal();
          }}
        >
          <div className="apr-modal">
            <div className="apr-modal__head">
              <div>
                <h2 id={detailModalTitleId} className="att-card__title">
                  รายละเอียดคำขอ
                </h2>
                {detail && (
                  <p className="att-cell__sub">
                    {TYPE_LABELS[detail.type] || detail.type} ·{" "}
                    {detail.employee.name} ({detail.employee.employee_code})
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm apr-touch-btn"
                onClick={closeDetailModal}
              >
                ปิด
              </button>
            </div>

            {detailError && (
              <ErrorMessage
                error={detailError}
                title="ดำเนินการไม่สำเร็จ"
                showCode
                onDismiss={() => setDetailError(null)}
              />
            )}

            {!detail && !detailError && (
              <p className="att-cell__sub">กำลังโหลดรายละเอียดคำขอ...</p>
            )}

            {detail && (
              <div className="att-punch">
                <div className="apr-modal__meta">
                  <span className="att-cell__sub">
                    ยื่นเมื่อ {formatDateTime(detail.submitted_at)} ·
                    กำหนดอนุมัติ {formatDate(detail.deadline)}
                  </span>
                  <RequestStatus status={detail.status} />
                </div>

                {detail.type === "leave" ? (
                  <div className="att-punch__times">
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">
                        {d.leave_type_name} ·{" "}
                        {leavePeriodLabel(d)}
                      </span>
                      <span className="att-punch__slot-value">
                        {leaveDaysLabel(d)}
                      </span>
                      <span className="att-cell__sub">
                        {formatDate(d.start_date)} – {formatDate(d.end_date)}
                      </span>
                    </div>
                    <div className="att-punch__slot">
                      <span className="att-punch__slot-label">ไฟล์แนบ</span>
                      {d.attachments.length === 0 && (
                        <span className="att-cell__sub">ไม่มีไฟล์แนบ</span>
                      )}
                      {d.attachments.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="btn btn-ghost btn-sm att-attachment apr-touch-btn"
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
                        {d.new_check_in ? formatTime(d.new_check_in) : "คงเดิม"}{" "}
                        –{" "}
                        {d.new_check_out
                          ? formatTime(d.new_check_out)
                          : "คงเดิม"}
                      </span>
                      <span className="att-cell__sub">
                        อนุมัติแล้วระบบคำนวณสถานะสายและขาดใหม่ให้อัตโนมัติ
                      </span>
                    </div>
                  </div>
                )}

                <div className="att-cell">
                  <span className="att-punch__slot-label">
                    เหตุผลของพนักงาน
                  </span>
                  <span>{d.reason || "-"}</span>
                </div>

                <div className="att-cell">
                  <span className="att-punch__slot-label">
                    ประวัติการอนุมัติ
                  </span>
                  {detail.history.length === 0 && (
                    <span className="att-cell__sub">ยังไม่มีการดำเนินการ</span>
                  )}
                  {detail.history.length > 0 && (
                    <div className="apr-timeline">
                      {detail.history.map((h) => (
                        <div key={h.id} className="apr-timeline__item">
                          <div className="apr-timeline__head">
                            {h.actor} · {HISTORY_LABELS[h.action] || h.action}
                          </div>
                          <div className="att-cell__sub">
                            {formatDateTime(h.acted_at)}
                            {h.comment ? ` — ${h.comment}` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {isOwn && detail.is_open && (
                  <div className="att-toast att-toast--warning" role="note">
                    คำขอนี้เป็นของท่านเอง ต้องให้ Super admin
                    ท่านอื่นเป็นผู้อนุมัติ
                  </div>
                )}

                {(canDecide || canReject) && (
                  <div className="apr-modal__foot">
                    {canDecide && detail.type === "leave" && (
                      <button
                        type="button"
                        className="btn btn-secondary apr-touch-btn"
                        onClick={() => setAction("askReason")}
                      >
                        ขอเหตุผลเพิ่ม
                      </button>
                    )}
                    {canReject && (
                      <button
                        type="button"
                        className="btn btn-danger apr-touch-btn"
                        onClick={() => setAction("reject")}
                      >
                        ปฏิเสธ
                      </button>
                    )}
                    {canDecide && (
                      <button
                        type="button"
                        className="btn btn-primary apr-touch-btn"
                        onClick={() => setAction("approve")}
                      >
                        อนุมัติ
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(action)}
        title={action ? ACTIONS[action].title : ""}
        description={
          detail
            ? `${TYPE_LABELS[detail.type] || detail.type} ของ ${detail.employee.name} · ${summaryOf(detail)}`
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

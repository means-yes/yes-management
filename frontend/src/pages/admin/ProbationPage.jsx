import { useEffect, useId, useMemo, useRef, useState } from "react";
import { listCompanies } from "../../api/organization.js";
import {
  listProbations,
  normalizeProbationError,
} from "../../api/probation.js";
import {
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { useAuth } from "../../contexts/authContextValue.js";
import ProbationHistoryModal from "./ProbationHistoryModal.jsx";
import ProbationResultModal from "./ProbationResultModal.jsx";
import "./probation.css";

const DEFAULT_META = {
  current_page: 1,
  last_page: 1,
  per_page: 10,
  total: 0,
  counts: {
    all: 0,
    in_probation: 0,
    due_soon: 0,
    pre_probation: 0,
    evaluated: 0,
  },
  kpi: {
    in_probation_total: 0,
    pre_probation_count: 0,
    probation_count: 0,
    due_soon_count: 0,
    due_soon_pre_probation: 0,
    due_soon_probation: 0,
  },
  overview: {
    due_soon: 0,
    in_probation_normal: 0,
    passed: 0,
    failed: 0,
    pre_probation_avg_percent: 0,
    probation_avg_percent: 0,
  },
  rules: {
    pre_probation_days: 0,
    pre_probation_alert_days: 0,
    probation_days: 0,
    probation_alert_days: 0,
  },
};

function calcAlertPinPercent(totalDays, alertDays) {
  if (!totalDays || totalDays <= 0) return 0;
  const raw = Math.round(((totalDays - (alertDays || 0)) / totalDays) * 100);
  return Math.min(100, Math.max(0, raw));
}

function calcProgressPercent(daysElapsed, totalDays) {
  if (!totalDays || totalDays <= 0) return 0;
  return Math.min(
    100,
    Math.max(0, Math.round((daysElapsed / totalDays) * 100)),
  );
}

function renderStageBadge(item) {
  if (item.stage === "pre_probation") {
    return (
      <StatusBadge
        variant="warning"
        label={`ขั้นที่ 1: Pre-${item.total_days} วัน`}
      />
    );
  }
  return (
    <StatusBadge variant="info" label={`ขั้นหลัก: ${item.total_days} วัน`} />
  );
}

function renderAlertBadge(item) {
  if (item.status === "passed") {
    return <StatusBadge variant="success" label="ผ่านทดลองงาน" />;
  }
  if (item.status === "failed") {
    return <StatusBadge variant="danger" label="ไม่ผ่านทดลองงาน" />;
  }
  if (item.is_due_soon || item.alert_sent) {
    return <StatusBadge variant="danger" label="แจ้งเตือนแล้ว" />;
  }
  return <StatusBadge variant="neutral" label="ยังไม่ถึงเกณฑ์เตือน" />;
}

export default function ProbationPage() {
  const { user, role } = useAuth();
  const isSuperAdmin = role === "SA";

  const companySelectId = useId();
  const nationalitySelectId = useId();
  const stageSelectId = useId();

  const [companyId, setCompanyId] = useState("");
  const [companies, setCompanies] = useState([]);
  const [activeTab, setActiveTab] = useState("in_probation");
  const [nationality, setNationality] = useState("");
  const [stage, setStage] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState(DEFAULT_META);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [resultTarget, setResultTarget] = useState(null);
  const [historyTarget, setHistoryTarget] = useState(null);
  const triggerButtonRef = useRef(null);

  const effectiveCompanyId = isSuperAdmin
    ? companyId
    : user?.company_id
      ? String(user.company_id)
      : "";

  // โหลดรายชื่อบริษัทสำหรับตัวสลับบริษัท (SA เท่านั้น)
  useEffect(() => {
    if (!isSuperAdmin) return;
    let cancelled = false;

    async function fetchCompanies() {
      try {
        const res = await listCompanies();
        if (!cancelled) {
          setCompanies(Array.isArray(res?.data) ? res.data : []);
        }
      } catch {
        // ไม่บล็อกหน้าหลักหากโหลดรายชื่อบริษัทไม่สำเร็จ
      }
    }

    fetchCompanies();
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin]);

  // โหลดรายการทดลองงาน
  useEffect(() => {
    let cancelled = false;

    async function fetchProbations() {
      setLoading(true);
      setError(null);
      try {
        const response = await listProbations({
          company_id: effectiveCompanyId,
          status: activeTab,
          stage,
          nationality,
          search,
          page,
          per_page: 10,
        });
        if (!cancelled) {
          setItems(Array.isArray(response?.data) ? response.data : []);
          setMeta({
            ...DEFAULT_META,
            ...(response?.meta || {}),
            counts: {
              ...DEFAULT_META.counts,
              ...(response?.meta?.counts || {}),
            },
            kpi: { ...DEFAULT_META.kpi, ...(response?.meta?.kpi || {}) },
            overview: {
              ...DEFAULT_META.overview,
              ...(response?.meta?.overview || {}),
            },
            rules: { ...DEFAULT_META.rules, ...(response?.meta?.rules || {}) },
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(normalizeProbationError(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchProbations();
    return () => {
      cancelled = true;
    };
  }, [
    effectiveCompanyId,
    activeTab,
    stage,
    nationality,
    search,
    page,
    refreshKey,
  ]);

  const rules = meta.rules;
  const kpi = meta.kpi;
  const counts = meta.counts;
  const overview = meta.overview;

  const preAlertPinPercent = calcAlertPinPercent(
    rules.pre_probation_days,
    rules.pre_probation_alert_days,
  );
  const mainAlertPinPercent = calcAlertPinPercent(
    rules.probation_days,
    rules.probation_alert_days,
  );

  const selectedCompanyLabel = useMemo(() => {
    if (!isSuperAdmin) {
      return user?.company_name || "บริษัทของท่าน";
    }
    if (!companyId) return "รวมทั้ง 2 บริษัท";
    const found = companies.find((c) => String(c.id) === String(companyId));
    return found
      ? `${found.name}${found.branch ? ` — ${found.branch}` : ""}`
      : "บริษัทที่เลือก";
  }, [isSuperAdmin, user?.company_name, companyId, companies]);

  const tabs = useMemo(
    () => [
      { id: "all", label: "ทั้งหมด", count: counts.all },
      {
        id: "in_probation",
        label: "กำลังทดลองงาน",
        count: counts.in_probation,
      },
      { id: "due_soon", label: "ใกล้ครบกำหนด", count: counts.due_soon },
      {
        id: "pre_probation",
        label: rules.pre_probation_days
          ? `ต่างชาติรอบ ${rules.pre_probation_days} วัน`
          : "ต่างชาติรอบเบื้องต้น",
        count: counts.pre_probation,
      },
      { id: "evaluated", label: "ประเมินแล้ว", count: counts.evaluated },
    ],
    [counts, rules.pre_probation_days],
  );

  function openResultModal(row, event) {
    triggerButtonRef.current = event.currentTarget;
    setResultTarget(row);
  }

  function openHistoryModal(row, event) {
    triggerButtonRef.current = event.currentTarget;
    setHistoryTarget(row);
  }

  function closeModals() {
    setResultTarget(null);
    setHistoryTarget(null);
    const triggerEl = triggerButtonRef.current;
    if (triggerEl && typeof triggerEl.focus === "function") {
      requestAnimationFrame(() => triggerEl.focus());
    }
  }

  function handleResultSuccess(response) {
    setToast({
      type: "success",
      message: response?.message || "บันทึกผลการประเมินทดลองงานเรียบร้อยแล้ว",
    });
    closeModals();
    setRefreshKey((k) => k + 1);
  }

  const activeColumns = [
    {
      key: "employee",
      label: "รหัส / พนักงาน",
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-code">{row.employee_code}</span>
          <span className="prb-emp-name">{row.full_name}</span>
          <span className="prb-emp-meta">
            {row.position_name} · {row.nationality_label}
          </span>
        </div>
      ),
    },
    {
      key: "company_team",
      label: "บริษัท / ทีม",
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-name">{row.company_name}</span>
          <span className="prb-emp-meta">{row.team_name}</span>
        </div>
      ),
    },
    {
      key: "stage",
      label: "ขั้นทดลองงาน",
      render: (row) => renderStageBadge(row),
    },
    {
      key: "period",
      label: "ช่วงวันทดลองงาน",
      render: (row) => (
        <div className="prb-emp-cell">
          <span>
            {row.start_date} – {row.due_date}
          </span>
          <span className="prb-emp-meta">
            รวม {row.total_days} วัน (นับรวมวันหยุด)
          </span>
        </div>
      ),
    },
    {
      key: "progress",
      label: "ความคืบหน้า / คงเหลือ",
      render: (row) => {
        const pct = calcProgressPercent(row.days_elapsed, row.total_days);
        const pinPct = calcAlertPinPercent(row.total_days, row.alert_days);
        const fillClass =
          row.status === "passed"
            ? "prb-progress-fill--passed"
            : row.status === "failed"
              ? "prb-progress-fill--failed"
              : row.is_due_soon || row.alert_sent
                ? "prb-progress-fill--due"
                : "";
        return (
          <div className="prb-progress-wrap">
            <div
              className="prb-progress-track"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`ความคืบหน้าทดลองงานของ ${row.full_name} ${row.days_elapsed} จาก ${row.total_days} วัน`}
            >
              <div
                className={`prb-progress-fill ${fillClass}`}
                style={{ width: `${pct}%` }}
              />
              {pinPct > 0 && pinPct < 100 && (
                <span
                  className="prb-progress-pin"
                  style={{ left: `${pinPct}%` }}
                  title={`จุดแจ้งเตือนล่วงหน้า ${row.alert_days} วัน`}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="prb-progress-text">
              <span>
                {row.days_elapsed}/{row.total_days} วัน
              </span>
              {row.status === "in_probation" ? (
                <span
                  className={
                    row.is_due_soon || row.alert_sent
                      ? "prb-progress-left--due"
                      : ""
                  }
                >
                  เหลือ {row.days_left} วัน
                </span>
              ) : (
                <span>ประเมินแล้ว</span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: "alert",
      label: "การแจ้งเตือน HR",
      render: (row) => renderAlertBadge(row),
    },
    {
      key: "actions",
      label: "จัดการ",
      render: (row) => (
        <div className="prb-row-actions">
          {row.status === "in_probation" && (
            <button
              type="button"
              className="prb-btn prb-btn--primary"
              onClick={(event) => openResultModal(row, event)}
            >
              บันทึกผลประเมิน
            </button>
          )}
          <button
            type="button"
            className="prb-btn"
            onClick={(event) => openHistoryModal(row, event)}
          >
            ดูไทม์ไลน์
          </button>
        </div>
      ),
    },
  ];

  const evaluatedColumns = [
    {
      key: "employee",
      label: "รหัส / พนักงาน",
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-code">{row.employee_code}</span>
          <span className="prb-emp-name">{row.full_name}</span>
          <span className="prb-emp-meta">
            {row.position_name} · {row.nationality_label}
          </span>
        </div>
      ),
    },
    {
      key: "company_team",
      label: "บริษัท / ทีม",
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-name">{row.company_name}</span>
          <span className="prb-emp-meta">{row.team_name}</span>
        </div>
      ),
    },
    {
      key: "stage",
      label: "รอบประเมิน",
      render: (row) => (
        <div className="prb-emp-cell">
          {renderStageBadge(row)}
          <span className="prb-emp-meta">
            {row.start_date} – {row.due_date}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      label: "ผลการประเมิน",
      render: (row) => renderAlertBadge(row),
    },
    {
      key: "note",
      label: "หมายเหตุผลประเมิน",
      render: (row) => row.result_note || "-",
    },
    {
      key: "decided",
      label: "ผู้บันทึก / วันที่",
      render: (row) => (
        <div className="prb-emp-cell">
          <span>{row.decided_by || "-"}</span>
          <span className="prb-emp-meta">{row.decided_at || "-"}</span>
        </div>
      ),
    },
    {
      key: "actions",
      label: "จัดการ",
      render: (row) => (
        <div className="prb-row-actions">
          <button
            type="button"
            className="prb-btn"
            onClick={(event) => openHistoryModal(row, event)}
          >
            ดูไทม์ไลน์
          </button>
        </div>
      ),
    },
  ];

  // คำนวณ SVG Donut จากค่าที่เซิร์ฟเวอร์ส่งมา
  const donutTotal =
    overview.due_soon +
    overview.in_probation_normal +
    overview.passed +
    overview.failed;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const donutSegments = [
    {
      key: "due",
      value: overview.due_soon,
      stroke: "var(--chart-audit-delete)",
    },
    {
      key: "normal",
      value: overview.in_probation_normal,
      stroke: "var(--chart-audit-update)",
    },
    {
      key: "passed",
      value: overview.passed,
      stroke: "var(--chart-audit-create)",
    },
    { key: "failed", value: overview.failed, stroke: "var(--color-neutral)" },
  ];

  let accumulatedLength = 0;

  return (
    <section className="prb-page" aria-label="จัดการทดลองงาน">
      {/* 1. Page Header */}
      <header className="prb-header">
        {isSuperAdmin && (
          <div className="prb-header__actions">
            <div className="prb-company-switcher">
              <label
                htmlFor={companySelectId}
                className="prb-company-switcher__label"
              >
                ขอบเขตบริษัท:
              </label>
              <select
                id={companySelectId}
                className="prb-company-switcher__select"
                value={companyId}
                onChange={(event) => {
                  setCompanyId(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">รวมทั้ง 2 บริษัท</option>
                {companies.map((comp) => (
                  <option key={comp.id} value={String(comp.id)}>
                    {comp.name}
                    {comp.branch ? ` — ${comp.branch}` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </header>

      {/* Toast แจ้งผลสำเร็จ */}
      {toast && (
        <div className="prb-toast" role="status" aria-live="polite">
          <span>{toast.message}</span>
          <button
            type="button"
            className="prb-toast__close"
            onClick={() => setToast(null)}
            aria-label="ปิดข้อความแจ้งผลสำเร็จ"
          >
            ปิด
          </button>
        </div>
      )}

      {/* 2. Due-Soon Alert Banner */}
      {kpi.due_soon_count > 0 ? (
        <div
          className="prb-alert-banner"
          role="region"
          aria-label="แจ้งเตือนพนักงานใกล้ครบทดลองงาน"
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              แจ้งเตือน HR: พนักงานทดลองงานใกล้ครบกำหนดประเมิน
            </h2>
            <p className="prb-alert-banner__desc">
              มีพนักงานถึงเกณฑ์แจ้งเตือนรวม {kpi.due_soon_count} คน (ขั้นที่ 1
              ต่างชาติ เตือนล่วงหน้า {rules.pre_probation_alert_days} วัน:{" "}
              {kpi.due_soon_pre_probation} คน · ขั้นหลัก เตือนล่วงหน้า{" "}
              {rules.probation_alert_days} วัน: {kpi.due_soon_probation} คน)
            </p>
          </div>
          <StatusBadge
            variant="danger"
            label={`ต้องประเมิน ${kpi.due_soon_count} คน`}
          />
        </div>
      ) : (
        <div
          className="prb-alert-banner prb-alert-banner--clear"
          role="region"
          aria-label="สถานะการแจ้งเตือนทดลองงาน"
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              ไม่มีพนักงานทดลองงานที่ถึงเกณฑ์แจ้งเตือนด่วนในขณะนี้
            </h2>
            <p className="prb-alert-banner__desc">
              ระบบจะแจ้งเตือนอัตโนมัติเมื่อพนักงานใกล้ครบกำหนดตามเกณฑ์ของบริษัท
            </p>
          </div>
          <StatusBadge variant="success" label="ครบเรียบร้อย" />
        </div>
      )}

      {/* 3. KPI Strip (4 การ์ด) */}
      <div className="prb-kpi-grid" aria-label="สรุปตัวเลขทดลองงาน">
        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">กำลังทดลองงานทั้งหมด</span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--info">
            {kpi.in_probation_total} คน
          </strong>
          <span className="prb-kpi-card__hint">โควตาวันลา 0 วัน</span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            ต่างชาติ ขั้นที่ 1 (Pre-{rules.pre_probation_days || "-"} วัน)
          </span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--warning">
            {kpi.pre_probation_count} คน
          </strong>
          <span className="prb-kpi-card__hint">
            เตือนล่วงหน้า {rules.pre_probation_alert_days || "-"} วัน
          </span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            รอบ {rules.probation_days || "-"} วัน (ไทย + ต่างชาติขั้น 2)
          </span>
          <strong className="prb-kpi-card__value">
            {kpi.probation_count} คน
          </strong>
          <span className="prb-kpi-card__hint">
            เตือนล่วงหน้า {rules.probation_alert_days || "-"} วัน
          </span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            ใกล้ครบกำหนด (แจ้งเตือนแล้ว)
          </span>
          <strong
            className={`prb-kpi-card__value ${
              kpi.due_soon_count > 0
                ? "prb-kpi-card__value--danger"
                : "prb-kpi-card__value--success"
            }`}
          >
            {kpi.due_soon_count} คน
          </strong>
          <span className="prb-kpi-card__hint">พร้อมประเมินผล</span>
        </article>
      </div>

      {/* 4. Status Overview & Milestone Summary Card */}
      <div className="prb-viz-card">
        <div>
          <h2 className="prb-viz-section-title">ภาพรวมสถานะทดลองงาน</h2>
          <div className="prb-donut-wrap">
            <svg
              className="prb-donut-svg"
              viewBox="0 0 112 112"
              role="img"
              aria-label={`ภาพรวมสถานะทดลองงานทั้งหมด ${donutTotal} คน: ถึงเกณฑ์ประเมิน ${overview.due_soon} คน, กำลังทดลองงานปกติ ${overview.in_probation_normal} คน, ผ่านแล้ว ${overview.passed} คน, ไม่ผ่าน ${overview.failed} คน`}
            >
              <circle
                cx="56"
                cy="56"
                r={radius}
                fill="none"
                stroke="var(--color-neutral-bg)"
                strokeWidth="14"
              />
              {donutTotal > 0 &&
                donutSegments.map((seg) => {
                  if (!seg.value) return null;
                  const segLength = (seg.value / donutTotal) * circumference;
                  const dashOffset = -accumulatedLength;
                  accumulatedLength += segLength;
                  return (
                    <circle
                      key={seg.key}
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke={seg.stroke}
                      strokeWidth="14"
                      strokeDasharray={`${segLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 56 56)"
                    />
                  );
                })}
              <text
                x="56"
                y="53"
                textAnchor="middle"
                fill="var(--text-primary)"
                fontSize="18"
                fontWeight="700"
              >
                {donutTotal}
              </text>
              <text
                x="56"
                y="70"
                textAnchor="middle"
                fill="var(--text-muted)"
                fontSize="11"
              >
                คนทั้งหมด
              </text>
            </svg>

            <ul className="prb-donut-legend">
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--due"
                    aria-hidden="true"
                  />
                  <span>ถึงเกณฑ์ประเมิน</span>
                </span>
                <strong>{overview.due_soon} คน</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--normal"
                    aria-hidden="true"
                  />
                  <span>กำลังทดลองงานปกติ</span>
                </span>
                <strong>{overview.in_probation_normal} คน</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--passed"
                    aria-hidden="true"
                  />
                  <span>ผ่านทดลองงานแล้ว</span>
                </span>
                <strong>{overview.passed} คน</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--failed"
                    aria-hidden="true"
                  />
                  <span>ไม่ผ่านทดลองงาน</span>
                </span>
                <strong>{overview.failed} คน</strong>
              </li>
            </ul>
          </div>
        </div>

        <div>
          <h2 className="prb-viz-section-title">
            จุดแจ้งเตือนมาตรฐานตามขั้นทดลองงาน
          </h2>
          <div className="prb-milestone-list">
            <div className="prb-milestone-item">
              <div className="prb-milestone-item__head">
                <span className="prb-milestone-item__title">
                  ขั้นที่ 1: ต่างชาติ Pre-{rules.pre_probation_days || "-"} วัน
                </span>
                <span className="prb-milestone-item__meta">
                  เฉลี่ย {overview.pre_probation_avg_percent}% ·
                  หมุดเตือนล่วงหน้า {rules.pre_probation_alert_days || "-"} วัน
                </span>
              </div>
              <div
                className="prb-progress-track"
                role="progressbar"
                aria-valuenow={overview.pre_probation_avg_percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`ความคืบหน้าเฉลี่ยขั้นที่ 1 ต่างชาติ ${overview.pre_probation_avg_percent}%`}
              >
                <div
                  className="prb-progress-fill prb-progress-fill--due"
                  style={{ width: `${overview.pre_probation_avg_percent}%` }}
                />
                {preAlertPinPercent > 0 && preAlertPinPercent < 100 && (
                  <span
                    className="prb-progress-pin"
                    style={{ left: `${preAlertPinPercent}%` }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>

            <div className="prb-milestone-item">
              <div className="prb-milestone-item__head">
                <span className="prb-milestone-item__title">
                  ขั้นหลัก: Full Probation ({rules.probation_days || "-"} วัน)
                </span>
                <span className="prb-milestone-item__meta">
                  เฉลี่ย {overview.probation_avg_percent}% · หมุดเตือนล่วงหน้า{" "}
                  {rules.probation_alert_days || "-"} วัน
                </span>
              </div>
              <div
                className="prb-progress-track"
                role="progressbar"
                aria-valuenow={overview.probation_avg_percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`ความคืบหน้าเฉลี่ยขั้นหลัก ${overview.probation_avg_percent}%`}
              >
                <div
                  className="prb-progress-fill"
                  style={{ width: `${overview.probation_avg_percent}%` }}
                />
                {mainAlertPinPercent > 0 && mainAlertPinPercent < 100 && (
                  <span
                    className="prb-progress-pin"
                    style={{ left: `${mainAlertPinPercent}%` }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Main Tabbed Table Card */}
      <div className="prb-table-card">
        <div
          className="prb-tabs"
          role="tablist"
          aria-label="ตัวกรองสถานะทดลองงาน"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`prb-tab ${isActive ? "prb-tab--active" : ""}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
              >
                <span>{tab.label}</span>
                <span className="prb-tab__count">{tab.count}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <ErrorMessage
            title="ไม่สามารถโหลดข้อมูลทดลองงานได้"
            error={error}
            onRetry={() => setRefreshKey((k) => k + 1)}
            showCode
          />
        )}

        <DataTable
          columns={activeTab === "evaluated" ? evaluatedColumns : activeColumns}
          rows={items}
          rowKey="id"
          loading={loading}
          emptyMessage={
            activeTab === "evaluated"
              ? "ยังไม่มีประวัติผลการประเมินทดลองงาน"
              : "ไม่พบรายการพนักงานทดลองงานตามเงื่อนไขที่เลือก"
          }
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          searchPlaceholder="ค้นหาชื่อหรือรหัสพนักงาน..."
          filters={
            <div className="prb-filters-inline">
              <label className="sr-only" htmlFor={nationalitySelectId}>
                กรองตามสัญชาติ
              </label>
              <select
                id={nationalitySelectId}
                className="prb-filter-select"
                value={nationality}
                onChange={(event) => {
                  setNationality(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">ทุกสัญชาติ</option>
                <option value="foreign">ต่างชาติ</option>
                <option value="thai">ไทย</option>
              </select>

              <label className="sr-only" htmlFor={stageSelectId}>
                กรองตามขั้นทดลองงาน
              </label>
              <select
                id={stageSelectId}
                className="prb-filter-select"
                value={stage}
                onChange={(event) => {
                  setStage(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">ทุกขั้นทดลองงาน</option>
                <option value="pre_probation">
                  ขั้นที่ 1: Pre-{rules.pre_probation_days || "-"} วัน
                </option>
                <option value="probation">
                  ขั้นหลัก: {rules.probation_days || "-"} วัน
                </option>
              </select>
            </div>
          }
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: (nextPage) => setPage(nextPage),
          }}
        />
      </div>

      {/* Modals */}
      {resultTarget && (
        <ProbationResultModal
          item={resultTarget}
          rules={rules}
          onClose={closeModals}
          onSuccess={handleResultSuccess}
        />
      )}

      {historyTarget && (
        <ProbationHistoryModal item={historyTarget} onClose={closeModals} />
      )}
    </section>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { listCompanies } from "../../api/organization.js";
import {
  listProbations,
  normalizeProbationError,
} from "../../api/probation.js";
import { DataTable,
  EmployeeAvatar,
  InternTag,
  ErrorMessage,
  StatusBadge,
  Toast, SelectDropdown } from "../../components/common/index.js";
import { useAuth } from "../../contexts/authContextValue.js";
import { useLang } from "../../contexts/languageContextValue.js";
import { formatEmployeeDisplayName } from "../../utils/employeeName.js";
import InternshipsPanel from "./InternshipsPanel.jsx";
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

function renderStageBadge(item, t) {
  if (item.stage === "pre_probation") {
    return (
      <StatusBadge
        variant="warning"
        label={t("probation.stagePre", { days: item.total_days })}
      />
    );
  }
  return (
    <StatusBadge
      variant="info"
      label={t("probation.stageMain", { days: item.total_days })}
    />
  );
}

function renderAlertBadge(item, t) {
  if (item.status === "passed") {
    return <StatusBadge variant="success" label={t("probation.statusPassed")} />;
  }
  if (item.status === "failed") {
    return <StatusBadge variant="danger" label={t("probation.statusFailed")} />;
  }
  if (item.is_due_soon || item.alert_sent) {
    return <StatusBadge variant="danger" label={t("probation.statusAlertSent")} />;
  }
  return <StatusBadge variant="neutral" label={t("probation.statusNotDue")} />;
}

function formatDateDDMMYYYY(ymd) {
  if (!ymd || typeof ymd !== 'string') return '-'
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd
}

/**
 * หน้าทดลองงาน: สลับดู "พนักงานทดลองงาน" กับ "นักศึกษาฝึกงาน (Intern)" แยกกัน (ผู้ใช้สั่ง 21 ธ.ค. 2569)
 * นักศึกษาฝึกงานไม่มีรอบทดลองงาน จึงไม่ปนกับรายการ PROBATION และไม่มีปุ่มบันทึกผลผ่าน / ไม่ผ่าน
 */
export default function ProbationPage() {
  const { t } = useLang();
  const [view, setView] = useState("probation");
  const views = [
    { id: "probation", label: t("probation.viewProbation") },
    { id: "internship", label: t("probation.viewInternship") },
  ];

  return (
    <div className="prb-shell">
      <div className="prb-view-switch" role="tablist" aria-label={t("probation.viewAria")}>
        {views.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={view === item.id}
            className={`prb-tab ${view === item.id ? "prb-tab--active" : ""}`}
            onClick={() => setView(item.id)}
          >
            <span>{item.label}</span>
          </button>
        ))}
      </div>
      {view === "internship" ? <InternshipsPanel /> : <ProbationTab />}
    </div>
  );
}

function ProbationTab() {
  const { user, role } = useAuth();
  const { t, lang } = useLang();
  const outletCtx = useOutletContext();
  const updateNavBadge = outletCtx?.updateNavBadge;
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
          const isUnfiltered =
            (!isSuperAdmin || !companyId) && !stage && !nationality && !search.trim();
          if (isUnfiltered) {
            updateNavBadge?.("/admin/probation", response?.meta?.kpi?.due_soon_count ?? 0);
          }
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
    isSuperAdmin,
    companyId,
    activeTab,
    stage,
    nationality,
    search,
    page,
    refreshKey,
    updateNavBadge,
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

  const primaryTabs = useMemo(
    () => [
      { id: "all", label: t("probation.tabAll"), count: counts.all },
      {
        id: "in_probation",
        label: t("probation.tabInProbation"),
        count: counts.in_probation,
      },
      { id: "evaluated", label: t("probation.tabEvaluated"), count: counts.evaluated },
    ],
    [counts, t],
  );

  const subsetTabs = useMemo(
    () => [
      { id: "due_soon", label: t("probation.tabDueSoon"), count: counts.due_soon },
      {
        id: "pre_probation",
        label: rules.pre_probation_days
          ? t("probation.tabPreProbationDays", { days: rules.pre_probation_days })
          : t("probation.tabPreProbation"),
        count: counts.pre_probation,
      },
    ],
    [counts, rules.pre_probation_days, t],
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
      message: response?.message || t("probation.saveSuccess"),
    });
    closeModals();
    setRefreshKey((k) => k + 1);
  }

  const activeColumns = [
    {
      key: "employee",
      label: t("probation.colEmployee"),
      render: (row) => (
        <div className="person-cell">
          <EmployeeAvatar code={row.employee_code} name={formatEmployeeDisplayName(row, lang)} />
          <div className="prb-emp-cell">
            <span className="prb-emp-code">{row.employee_code}</span>
            <span className="prb-emp-name">{formatEmployeeDisplayName(row, lang)}</span>
            <InternTag code={row.employee_code} />
            <span className="prb-emp-meta">
              {row.position_name} · {row.nationality_label}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "company_team",
      label: t("probation.colCompanyTeam"),
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-name">{row.company_name}</span>
          <span className="prb-emp-meta">{row.team_name}</span>
        </div>
      ),
    },
    {
      key: "stage",
      label: t("probation.colStage"),
      render: (row) => renderStageBadge(row, t),
    },
    {
      key: "period",
      label: t("probation.colPeriod"),
      render: (row) => (
        <div className="prb-emp-cell">
          <span>
            {formatDateDDMMYYYY(row.start_date)} – {formatDateDDMMYYYY(row.due_date)}
          </span>
          <span className="prb-emp-meta">
            {t("probation.totalDaysHolidays", { days: row.total_days })}
          </span>
        </div>
      ),
    },
    {
      key: "progress",
      label: t("probation.colProgress"),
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
              aria-label={t("probation.progressAria", {
                name: row.full_name,
                elapsed: row.days_elapsed,
                total: row.total_days,
              })}
            >
              <div
                className={`prb-progress-fill ${fillClass}`}
                style={{ width: `${pct}%` }}
              />
              {pinPct > 0 && pinPct < 100 && (
                <span
                  className="prb-progress-pin"
                  style={{ left: `${pinPct}%` }}
                  title={t("probation.alertPinTitle", { days: row.alert_days })}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="prb-progress-text">
              <span>
                {t("probation.daysFraction", {
                  elapsed: row.days_elapsed,
                  total: row.total_days,
                })}
              </span>
              {row.status === "in_probation" ? (
                <span
                  className={
                    row.is_due_soon || row.alert_sent
                      ? "prb-progress-left--due"
                      : ""
                  }
                >
                  {t("probation.daysLeft", { days: row.days_left })}
                </span>
              ) : (
                <span>{t("probation.evaluatedLabel")}</span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: "alert",
      label: t("probation.colAlert"),
      render: (row) => renderAlertBadge(row, t),
    },
    {
      key: "actions",
      label: t("probation.colActions"),
      render: (row) => (
        <div className="prb-row-actions">
          {row.status === "in_probation" && (
            <button
              type="button"
              className="prb-btn prb-btn--primary"
              onClick={(event) => openResultModal(row, event)}
            >
              {t("probation.recordResultBtn")}
            </button>
          )}
          <button
            type="button"
            className="prb-btn"
            onClick={(event) => openHistoryModal(row, event)}
          >
            {t("probation.viewTimelineBtn")}
          </button>
        </div>
      ),
    },
  ];

  const evaluatedColumns = [
    {
      key: "employee",
      label: t("probation.colEmployee"),
      render: (row) => (
        <div className="person-cell">
          <EmployeeAvatar code={row.employee_code} name={formatEmployeeDisplayName(row, lang)} />
          <div className="prb-emp-cell">
            <span className="prb-emp-code">{row.employee_code}</span>
            <span className="prb-emp-name">{formatEmployeeDisplayName(row, lang)}</span>
            <InternTag code={row.employee_code} />
            <span className="prb-emp-meta">
              {row.position_name} · {row.nationality_label}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "company_team",
      label: t("probation.colCompanyTeam"),
      render: (row) => (
        <div className="prb-emp-cell">
          <span className="prb-emp-name">{row.company_name}</span>
          <span className="prb-emp-meta">{row.team_name}</span>
        </div>
      ),
    },
    {
      key: "stage",
      label: t("probation.colEvalRound"),
      render: (row) => (
        <div className="prb-emp-cell">
          {renderStageBadge(row, t)}
          <span className="prb-emp-meta">
            {formatDateDDMMYYYY(row.start_date)} – {formatDateDDMMYYYY(row.due_date)}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      label: t("probation.colEvalResult"),
      render: (row) => renderAlertBadge(row, t),
    },
    {
      key: "note",
      label: t("probation.colEvalNote"),
      render: (row) => row.result_note || "-",
    },
    {
      key: "decided",
      label: t("probation.colDecidedBy"),
      render: (row) => (
        <div className="prb-emp-cell">
          <span>{row.decided_by || "-"}</span>
          <span className="prb-emp-meta">{row.decided_at || "-"}</span>
        </div>
      ),
    },
    {
      key: "actions",
      label: t("probation.colActions"),
      render: (row) => (
        <div className="prb-row-actions">
          <button
            type="button"
            className="prb-btn"
            onClick={(event) => openHistoryModal(row, event)}
          >
            {t("probation.viewTimelineBtn")}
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
    <section className="prb-page" aria-label={t("probation.pageAria")}>
      {/* Toast แจ้งผลสำเร็จ */}
      <Toast
        message={toast?.message}
        variant={toast?.type === "error" ? "danger" : (toast?.type || "success")}
        onClose={() => setToast(null)}
        closeLabel={t("probation.closeToastAria")}
      />

      {/* 2. Due-Soon Alert Banner */}
      {kpi.due_soon_count > 0 ? (
        <div
          className="prb-alert-banner"
          role="region"
          aria-label={t("probation.alertBannerAria")}
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              {t("probation.alertBannerTitle")}
            </h2>
            <p className="prb-alert-banner__desc">
              {t("probation.alertBannerDesc", {
                total: kpi.due_soon_count,
                preAlertDays: rules.pre_probation_alert_days,
                preCount: kpi.due_soon_pre_probation,
                mainAlertDays: rules.probation_alert_days,
                mainCount: kpi.due_soon_probation,
              })}
            </p>
          </div>
          <StatusBadge
            variant="danger"
            label={t("probation.mustEvaluateBadge", { count: kpi.due_soon_count })}
          />
        </div>
      ) : (
        <div
          className="prb-alert-banner prb-alert-banner--clear"
          role="region"
          aria-label={t("probation.alertClearAria")}
        >
          <div className="prb-alert-banner__body">
            <h2 className="prb-alert-banner__title">
              {t("probation.alertClearTitle")}
            </h2>
            <p className="prb-alert-banner__desc">
              {t("probation.alertClearDesc")}
            </p>
          </div>
          <StatusBadge variant="success" label={t("probation.alertClearBadge")} />
        </div>
      )}

      {/* 3. KPI Strip (4 การ์ด) */}
      <div className="prb-kpi-grid" aria-label={t("probation.kpiAria")}>
        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">{t("probation.kpiTotalLabel")}</span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--info">
            {t("probation.personCount", { count: kpi.in_probation_total })}
          </strong>
          <span className="prb-kpi-card__hint">{t("probation.kpiTotalHint")}</span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            {t("probation.kpiPreLabel", { days: rules.pre_probation_days || "-" })}
          </span>
          <strong className="prb-kpi-card__value prb-kpi-card__value--warning">
            {t("probation.personCount", { count: kpi.pre_probation_count })}
          </strong>
          <span className="prb-kpi-card__hint">
            {t("probation.kpiAlertHint", { days: rules.pre_probation_alert_days || "-" })}
          </span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            {t("probation.kpiMainLabel", { days: rules.probation_days || "-" })}
          </span>
          <strong className="prb-kpi-card__value">
            {t("probation.personCount", { count: kpi.probation_count })}
          </strong>
          <span className="prb-kpi-card__hint">
            {t("probation.kpiAlertHint", { days: rules.probation_alert_days || "-" })}
          </span>
        </article>

        <article className="prb-kpi-card">
          <span className="prb-kpi-card__label">
            {t("probation.kpiDueSoonLabel")}
          </span>
          <strong
            className={`prb-kpi-card__value ${
              kpi.due_soon_count > 0
                ? "prb-kpi-card__value--danger"
                : "prb-kpi-card__value--success"
            }`}
          >
            {t("probation.personCount", { count: kpi.due_soon_count })}
          </strong>
          <span className="prb-kpi-card__hint">{t("probation.kpiDueSoonHint")}</span>
        </article>
      </div>

      {/* 4. Status Overview & Milestone Summary Card */}
      <div className="prb-viz-card">
        <div>
          <h2 className="prb-viz-section-title">{t("probation.overviewTitle")}</h2>
          <div className="prb-donut-wrap">
            <svg
              className="prb-donut-svg"
              viewBox="0 0 112 112"
              role="img"
              aria-label={t("probation.overviewAria", {
                total: donutTotal,
                due: overview.due_soon,
                normal: overview.in_probation_normal,
                passed: overview.passed,
                failed: overview.failed,
              })}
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
                {t("probation.donutTotalLabel")}
              </text>
            </svg>

            <ul className="prb-donut-legend">
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--due"
                    aria-hidden="true"
                  />
                  <span>{t("probation.legendDue")}</span>
                </span>
                <strong>{t("probation.personCount", { count: overview.due_soon })}</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--normal"
                    aria-hidden="true"
                  />
                  <span>{t("probation.legendNormal")}</span>
                </span>
                <strong>{t("probation.personCount", { count: overview.in_probation_normal })}</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--passed"
                    aria-hidden="true"
                  />
                  <span>{t("probation.legendPassed")}</span>
                </span>
                <strong>{t("probation.personCount", { count: overview.passed })}</strong>
              </li>
              <li className="prb-donut-legend__item">
                <span className="prb-donut-legend__left">
                  <span
                    className="prb-donut-dot prb-donut-dot--failed"
                    aria-hidden="true"
                  />
                  <span>{t("probation.legendFailed")}</span>
                </span>
                <strong>{t("probation.personCount", { count: overview.failed })}</strong>
              </li>
            </ul>
          </div>
        </div>

        <div>
          <h2 className="prb-viz-section-title">
            {t("probation.milestoneTitle")}
          </h2>
          <div className="prb-milestone-list">
            <div className="prb-milestone-item">
              <div className="prb-milestone-item__head">
                <span className="prb-milestone-item__title">
                  {t("probation.milestonePreTitle", { days: rules.pre_probation_days || "-" })}
                </span>
                <span className="prb-milestone-item__meta">
                  {t("probation.milestoneMeta", {
                    avg: overview.pre_probation_avg_percent,
                    alertDays: rules.pre_probation_alert_days || "-",
                  })}
                </span>
              </div>
              <div
                className="prb-progress-track"
                role="progressbar"
                aria-valuenow={overview.pre_probation_avg_percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t("probation.milestonePreAria", {
                  avg: overview.pre_probation_avg_percent,
                })}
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
                  {t("probation.milestoneMainTitle", { days: rules.probation_days || "-" })}
                </span>
                <span className="prb-milestone-item__meta">
                  {t("probation.milestoneMeta", {
                    avg: overview.probation_avg_percent,
                    alertDays: rules.probation_alert_days || "-",
                  })}
                </span>
              </div>
              <div
                className="prb-progress-track"
                role="progressbar"
                aria-valuenow={overview.probation_avg_percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t("probation.milestoneMainAria", {
                  avg: overview.probation_avg_percent,
                })}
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
          aria-label={t("probation.tabsAria")}
        >
          {primaryTabs.map((tab) => {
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
          <span className="prb-tabs__sep" aria-hidden="true" />
          {subsetTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`prb-tab prb-tab--subset ${isActive ? "prb-tab--active" : ""}`}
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
            title={t("probation.loadErrorTitle")}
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
              ? t("probation.emptyEvaluated")
              : t("probation.emptyActive")
          }
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          searchPlaceholder={t("probation.searchPlaceholder")}
          filters={
            <div className="prb-filters-inline">
              {isSuperAdmin && (
                <>
                  <label className="sr-only" htmlFor={companySelectId}>
                    {t("probation.companyScopeLabel")}
                  </label>
                  <SelectDropdown
                    id={companySelectId}
                    className="prb-filter-select"
                    value={companyId}
                    onChange={(event) => {
                      setCompanyId(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">{t("probation.allCompanies")}</option>
                    {companies.map((comp) => (
                      <option key={comp.id} value={String(comp.id)}>
                        {comp.name}
                        {comp.branch ? ` — ${comp.branch}` : ""}
                      </option>
                    ))}
                  </SelectDropdown>
                </>
              )}

              <label className="sr-only" htmlFor={nationalitySelectId}>
                {t("probation.filterNationalityAria")}
              </label>
              <SelectDropdown
                id={nationalitySelectId}
                className="prb-filter-select"
                value={nationality}
                onChange={(event) => {
                  setNationality(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t("probation.allNationalities")}</option>
                <option value="foreign">{t("probation.nationalityForeign")}</option>
                <option value="thai">{t("probation.nationalityThai")}</option>
              </SelectDropdown>

              <label className="sr-only" htmlFor={stageSelectId}>
                {t("probation.filterStageAria")}
              </label>
              <SelectDropdown
                id={stageSelectId}
                className="prb-filter-select"
                value={stage}
                onChange={(event) => {
                  setStage(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t("probation.allStages")}</option>
                <option value="pre_probation">
                  {t("probation.stagePre", { days: rules.pre_probation_days || "-" })}
                </option>
                <option value="probation">
                  {t("probation.stageMain", { days: rules.probation_days || "-" })}
                </option>
              </SelectDropdown>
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

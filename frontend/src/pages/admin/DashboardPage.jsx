import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getDevNow } from "../../api/attendance.js";
import { getAdminDashboard, mapDashboardError } from "../../api/dashboard.js";
import {
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { ROLES } from "../../config/navigation.js";
import { useAuth } from "../../contexts/authContextValue.js";
import useAutoRefresh from "../../hooks/useAutoRefresh.js";
import "./dashboard.css";

const PERIOD_OPTIONS = [3, 6, 9, 12];

// จำนวนแถวต่อหน้าของตารางรายชื่อวันนี้และตารางโควตาวันลา
const PAGE_SIZE = 10;

const ROLE_LABELS = {
  SA: "Super admin",
  ADMIN: "Admin",
  HR: "HR",
  LEAD: "Lead",
  EMP: "Employee",
};

function uniqueSorted(values) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) =>
    String(a).localeCompare(String(b), "th"),
  );
}

// ค้นหาจากชื่อหรือรหัสพนักงาน ไม่สนตัวพิมพ์เล็กใหญ่
function matchesKeyword(item, keyword) {
  const q = keyword.trim().toLowerCase();
  if (!q) return true;
  return (
    (item.full_name || "").toLowerCase().includes(q) ||
    (item.employee_code || "").toLowerCase().includes(q)
  );
}

// ถ้าหน้าที่เลือกเกินจำนวนหน้า (เช่น ข้อมูลโหลดใหม่แล้วน้อยลง) ใช้หน้าสุดท้ายแทน
function paginate(rows, page) {
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), totalPages);
  return {
    rows: rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    totalPages,
    total: rows.length,
  };
}

const EMPLOYEE_STATUS_MAP = {
  on_time: { variant: "success", label: "มาตรงเวลา" },
  late: { variant: "warning", label: "สาย" },
  absent_half_morning: { variant: "danger", label: "ขาดครึ่งเช้า" },
  on_leave: { variant: "info", label: "ลา" },
  not_checked_in: { variant: "neutral", label: "ยังไม่ลงเวลา" },
};

const ELIGIBILITY_MAP = {
  active: { variant: "success", label: "สิทธิ์ปกติ" },
  probation_15: { variant: "warning", label: "Pre-โปร 15 วัน" },
  probation_119: { variant: "warning", label: "ทดลองงาน 119 วัน" },
};

const KPI_FILTER_LABELS = {
  ALL: "ทั้งหมด",
  on_time: "มาตรงเวลา",
  late: "มาสาย",
  absent_half_morning: "ขาดครึ่งเช้า",
  on_leave: "ลาวันนี้",
  not_checked_in: "ยังไม่ลงเวลา",
};

function DonutChart({ segments, total, centerValue, centerLabel }) {
  const radius = 54;
  const cx = 72;
  const cy = 72;
  const circumference = 2 * Math.PI * radius;

  const arcs = useMemo(() => {
    const valid = segments.filter((s) => s.value > 0);
    return valid.map((seg, idx) => {
      const prevSum = valid
        .slice(0, idx)
        .reduce((sum, item) => sum + item.value, 0);
      const offset = total > 0 ? (prevSum / total) * circumference : 0;
      const fraction = total > 0 ? seg.value / total : 0;
      const len = Math.max(0, fraction * circumference - 2.5);
      return {
        ...seg,
        dashArray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: (-offset).toFixed(2),
        pct: Math.round(fraction * 100),
      };
    });
  }, [segments, total, circumference]);

  return (
    <div className="dash-donut-layout">
      <div className="dash-donut-wrap">
        <svg
          viewBox="0 0 144 144"
          role="img"
          aria-label={`${centerLabel}: ${centerValue}`}
        >
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            className="dash-donut-track"
            strokeWidth="18"
          />
          {arcs.map((arc) => (
            <circle
              key={arc.key}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              className={`dash-donut-arc dash-donut-arc--${arc.tone}`}
              strokeWidth="18"
              strokeDasharray={arc.dashArray}
              strokeDashoffset={arc.dashOffset}
              strokeLinecap="butt"
            >
              <title>
                {arc.label}: {arc.value} ({arc.pct}%)
              </title>
            </circle>
          ))}
        </svg>
        <div className="dash-donut-center">
          <span className="dash-donut-big">{centerValue}</span>
          <span className="dash-donut-cap">{centerLabel}</span>
        </div>
      </div>

      <div className="dash-donut-legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div key={seg.key} className="dash-donut-row">
              <span className="dash-donut-row__left">
                <span className={`dash-legend-dot dash-tone-bg--${seg.tone}`} />
                {seg.label}
              </span>
              <span className="dash-donut-row__right">
                <strong>{seg.value}</strong>
                <span className="dash-donut-pct">{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuotaProgressCell({ quota }) {
  const entitled = quota?.entitled ?? 0;
  const used = quota?.used ?? 0;
  if (entitled <= 0) {
    return (
      <div className="dash-q-cell">
        <div className="dash-q-nums">
          <span className="dash-muted">-</span>
          <span className="dash-muted">0</span>
        </div>
        <div className="dash-q-track">
          <div
            className="dash-q-fill dash-tone-bg--neutral"
            style={{ width: "0%" }}
          />
        </div>
      </div>
    );
  }

  // ตัวเลขหลักคือวันรับค่าจ้าง · ลารายชั่วโมงทำให้มีเศษของวัน จึงปัดที่ทศนิยม 3 ตำแหน่ง
  const remaining = Number((quota?.remaining ?? entitled - used).toFixed(3));
  const remPct = Math.max(
    0,
    Math.min(100, Math.round((remaining / entitled) * 100)),
  );
  const tone = remaining <= 1 ? "danger" : remPct <= 40 ? "warning" : "success";
  // ลาไม่รับค่าจ้าง (11 ธ.ค. 2569): max = null คือไม่จำกัด
  const unpaidUsed = Number(quota?.unpaid_used ?? 0);
  const unpaidNote = quota?.allows_unpaid
    ? `${quota.max === null ? "ไม่รับค่าจ้าง: ไม่จำกัด" : `สูงสุดรวม ${quota.max} วัน`}${
        unpaidUsed > 0 ? ` · ใช้ไม่รับค่าจ้าง ${unpaidUsed}` : ""
      }`
    : null;

  return (
    <div
      className="dash-q-cell"
      title={`รับค่าจ้าง: ใช้ไป ${used} วัน · คงเหลือ ${remaining} จาก ${entitled} วัน${
        unpaidNote ? ` · ${unpaidNote}` : ""
      }${quota?.max_remaining != null && quota?.allows_unpaid ? ` · ลาได้อีกรวม ${quota.max_remaining} วัน` : ""}`}
    >
      <div className="dash-q-nums">
        <strong className={`dash-text--${tone}`}>{remaining}</strong>
        <span className="dash-muted">/ {entitled}</span>
      </div>
      <div className="dash-q-track">
        <div
          className={`dash-q-fill dash-tone-bg--${tone}`}
          style={{ width: `${remPct}%` }}
        />
      </div>
      {unpaidNote && <span className="dash-muted">{unpaidNote}</span>}
    </div>
  );
}

export default function DashboardPage() {
  const { user, role } = useAuth();
  const isSA = role === ROLES.SA;
  const isLead = role === ROLES.LEAD;
  const canViewWorkforce = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role);

  const dateInputId = useId();
  const chartScopeId = useId();
  const resignedChkId = useId();
  const quotaTeamId = useId();
  const quotaEligibilityId = useId();
  const quotaRoleId = useId();
  const todayStatusId = useId();
  const todayTeamId = useId();

  // SA เลือกได้หลายบริษัท ([] = ทุกบริษัท) · วันที่ว่าง = วันนี้ตามเวลาเซิร์ฟเวอร์
  const [selectedCompanies, setSelectedCompanies] = useState([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [periodMonths, setPeriodMonths] = useState(6);
  const [chartScope, setChartScope] = useState("all");
  const [includeResigned, setIncludeResigned] = useState(false);
  const [activeKpiFilter, setActiveKpiFilter] = useState("ALL");

  // รายชื่อพนักงานตามสถานะวันนี้: กรอง ค้นหา และแบ่งหน้าฝั่งหน้าจอจากข้อมูลชุดเดียวที่ API ส่งมา
  const [todaySearch, setTodaySearch] = useState("");
  const [todayTeamFilter, setTodayTeamFilter] = useState("");
  const [todayPage, setTodayPage] = useState(1);

  const [quotaSearch, setQuotaSearch] = useState("");
  const [quotaTeamFilter, setQuotaTeamFilter] = useState("");
  const [quotaEligibilityFilter, setQuotaEligibilityFilter] = useState("");
  const [quotaRoleFilter, setQuotaRoleFilter] = useState("");
  const [quotaPage, setQuotaPage] = useState(1);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [inspectTarget, setInspectTarget] = useState(null);

  // silent: รีเฟรชเบื้องหลัง ไม่แสดงสถานะกำลังโหลด ตารางจึงไม่กระพริบหรือยุบ
  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await getAdminDashboard({
        company_ids: isSA ? selectedCompanies : [],
        date: selectedDate,
        period_months: periodMonths,
        chart_scope: chartScope,
        include_resigned: includeResigned,
        actorRole: role,
        actorCompanyId: user?.company_id ?? 1,
        actorTeamId: user?.team_id ?? 1,
      });
      setData(res?.data || null);
    } catch (err) {
      setError(mapDashboardError(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [
    isSA,
    selectedCompanies,
    selectedDate,
    periodMonths,
    chartScope,
    includeResigned,
    role,
    user,
  ]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await loadDashboard();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  useEffect(() => {
    if (!inspectTarget) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setInspectTarget(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inspectTarget]);

  // สถานะวันนี้ต้องตามทันการลงเวลาจากหน้าอื่นหรือแท็บอื่น: โหลดใหม่เมื่อกลับมาที่แท็บ และทุก 1 นาที
  useAutoRefresh(() => loadDashboard({ silent: true }));
  const devNow = import.meta.env.DEV ? getDevNow() : null;

  const toggleKpiFilter = useCallback((key) => {
    setActiveKpiFilter((prev) => (prev === key ? "ALL" : key));
    setTodayPage(1);
  }, []);

  const rules = data?.rules || {};
  const lateThreshold = rules.late_threshold_count || 3;
  const kpi = data?.today_status?.kpi || {
    total: 0,
    on_time: 0,
    late: 0,
    absent_half_morning: 0,
    on_leave: 0,
    not_checked_in: 0,
  };
  const teams = useMemo(() => data?.today_status?.teams ?? [], [data]);
  const todayEmployees = useMemo(
    () => data?.today_status?.employees ?? [],
    [data],
  );
  const history = data?.history || [];
  const watchlist = data?.watchlist || [];
  const actionCenter = data?.action_center || [];
  const workforce = data?.workforce || null;

  const filteredTeams = useMemo(() => {
    if (activeKpiFilter === "ALL") return teams;
    return teams.filter((t) => (t[activeKpiFilter] || 0) > 0);
  }, [teams, activeKpiFilter]);

  const teamOptions = useMemo(
    () => uniqueSorted((data?.leave_quotas || []).map((i) => i.team_name)),
    [data],
  );

  const roleOptions = useMemo(
    () => uniqueSorted((data?.leave_quotas || []).map((i) => i.role)),
    [data],
  );

  const filteredQuotas = useMemo(() => {
    return (data?.leave_quotas || []).filter((item) => {
      if (quotaTeamFilter && item.team_name !== quotaTeamFilter) return false;
      if (quotaRoleFilter && item.role !== quotaRoleFilter) return false;
      if (
        quotaEligibilityFilter &&
        item.eligibility_status !== quotaEligibilityFilter
      )
        return false;
      return matchesKeyword(item, quotaSearch);
    });
  }, [
    data,
    quotaSearch,
    quotaTeamFilter,
    quotaRoleFilter,
    quotaEligibilityFilter,
  ]);

  const todayTeamOptions = useMemo(
    () => uniqueSorted(todayEmployees.map((e) => e.team_name)),
    [todayEmployees],
  );

  const filteredTodayEmployees = useMemo(() => {
    return todayEmployees.filter((item) => {
      if (activeKpiFilter !== "ALL" && item.status !== activeKpiFilter)
        return false;
      if (todayTeamFilter && item.team_name !== todayTeamFilter) return false;
      return matchesKeyword(item, todaySearch);
    });
  }, [todayEmployees, activeKpiFilter, todayTeamFilter, todaySearch]);

  const todayPaged = paginate(filteredTodayEmployees, todayPage);
  const quotaPaged = paginate(filteredQuotas, quotaPage);

  const todayEmpColumns = useMemo(
    () => [
      {
        key: "employee",
        label: "รหัส / พนักงาน",
        render: (row) => (
          <div className="dash-cell-stack">
            <strong>{row.full_name}</strong>
            <span className="dash-cell-sub">{row.employee_code}</span>
          </div>
        ),
      },
      {
        key: "team_name",
        label: "ทีม",
        render: (row) => row.team_name || "-",
      },
      {
        key: "check_in_at",
        label: "เวลาเข้างาน",
        render: (row) => (row.check_in_at ? `${row.check_in_at} น.` : "-"),
      },
      {
        key: "status",
        label: "สถานะวันนี้",
        render: (row) => {
          const info =
            EMPLOYEE_STATUS_MAP[row.status] ||
            EMPLOYEE_STATUS_MAP.not_checked_in;
          return <StatusBadge variant={info.variant} label={info.label} />;
        },
      },
    ],
    [],
  );

  const quotaColumns = useMemo(() => {
    const cols = [
      {
        key: "employee",
        label: "รหัส / พนักงาน",
        render: (row) => (
          <div className="dash-cell-stack">
            {canViewWorkforce ? (
              <Link
                to={`/admin/employees?q=${encodeURIComponent(row.employee_code)}`}
                className="dash-emp-link"
              >
                {row.full_name}
              </Link>
            ) : (
              <strong>{row.full_name}</strong>
            )}
            <span className="dash-cell-sub">{row.employee_code}</span>
          </div>
        ),
      },
      {
        key: "team_role",
        label: "ทีม · Role",
        render: (row) => (
          <span>
            {row.team_name || "-"}{" "}
            <StatusBadge variant="neutral" label={row.role} />
          </span>
        ),
      },
      {
        key: "annual",
        label: "พักร้อน (รับค่าจ้างคงเหลือ)",
        render: (row) => <QuotaProgressCell quota={row.annual} />,
      },
      {
        key: "personal",
        label: "ลากิจ (รับค่าจ้างคงเหลือ)",
        render: (row) => <QuotaProgressCell quota={row.personal} />,
      },
      {
        key: "sick",
        label: "ลาป่วย (รับค่าจ้างคงเหลือ)",
        render: (row) => <QuotaProgressCell quota={row.sick} />,
      },
      {
        key: "maternity",
        label: "ลาคลอด (รับค่าจ้างคงเหลือ)",
        render: (row) => <QuotaProgressCell quota={row.maternity} />,
      },
      {
        key: "eligibility_status",
        label: "สถานะสิทธิ์",
        render: (row) => {
          const info =
            ELIGIBILITY_MAP[row.eligibility_status] || ELIGIBILITY_MAP.active;
          return <StatusBadge variant={info.variant} label={info.label} />;
        },
      },
    ];

    if (canViewWorkforce) {
      cols.push({
        key: "actions",
        label: "จัดการ",
        align: "right",
        render: (row) => (
          <Link
            to={`/admin/employees?q=${encodeURIComponent(row.employee_code)}`}
            className="dash-btn dash-btn--secondary dash-btn--sm"
          >
            แก้ไขยอด
          </Link>
        ),
      });
    }

    return cols;
  }, [canViewWorkforce]);

  // ป้ายวันของข้อมูล: ดูย้อนหลังใช้ "วันที่เลือก" แทน "วันนี้" เพื่อไม่ให้เข้าใจผิดว่าเป็นข้อมูลปัจจุบัน
  const isToday = data?.is_today !== false;
  const dayWord = isToday ? "วันนี้" : "วันที่เลือก";

  const kpiCards = [
    {
      key: "on_time",
      label: "มาทำงานตรงเวลา",
      value: `${kpi.on_time} / ${kpi.total}`,
      sub: rules.work_in_time
        ? `เข้างาน ≤ ${rules.work_in_time} น.`
        : "ตรงเวลาตามกติกา",
      tone: "success",
    },
    {
      key: "late",
      label: `มาสาย${dayWord}`,
      value: String(kpi.late),
      sub: "อยู่ระหว่างเกณฑ์สาย",
      tone: "warning",
    },
    {
      key: "absent_half_morning",
      label: "ขาดครึ่งเช้า",
      value: String(kpi.absent_half_morning),
      sub: rules.late_cutoff_time
        ? `เข้างาน ≥ ${rules.late_cutoff_time} น.`
        : "เกินเวลาเกณฑ์สาย",
      tone: "danger",
    },
    {
      key: "on_leave",
      label: `ลา${dayWord}`,
      value: String(kpi.on_leave),
      sub: "อนุมัติแล้ว (เต็ม/ครึ่งวัน)",
      tone: "info",
    },
    {
      key: "not_checked_in",
      label: "ยังไม่ลงเวลา / ขาด",
      value: String(kpi.not_checked_in),
      sub: "รอ Check-in หรือปิดวัน",
      tone: "neutral",
    },
  ];

  const segDefs = [
    { key: "on_time", label: "ตรงเวลา", tone: "success" },
    { key: "late", label: "สาย", tone: "warning" },
    { key: "absent_half_morning", label: "ขาดครึ่งเช้า", tone: "danger" },
    { key: "on_leave", label: "ลา", tone: "info" },
    { key: "not_checked_in", label: "ยังไม่ลง", tone: "neutral" },
  ];

  const updatedAt = String(data?.generated_at || "").slice(11, 19);
  const companies = data?.companies || [];

  const toggleCompany = (id) => {
    setSelectedCompanies((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].sort((a, b) => a - b),
    );
    setTodayPage(1);
  };

  return (
    <div className="dash-page">
      {devNow && (
        <p className="dash-muted" role="status">
          โหมดทดสอบ: แสดงข้อมูล ณ เวลาทดสอบ {devNow} (ตั้งหรือปิดได้ที่แผงเครื่องมือทดสอบในหน้าลงเวลา)
        </p>
      )}
      {/* Header & Role Scope */}
      <header className="dash-header">
        <div>
          <p className="dash-header__subtitle" role="status" aria-live="polite">
            <span>
              {data?.as_of_date_label
                ? `ข้อมูลของวันที่ ${data.as_of_date_label}`
                : "กำลังโหลดข้อมูล..."}
              {updatedAt ? ` · อัปเดตล่าสุด ${updatedAt} น.` : ""}
            </span>
            {data && !isToday && (
              <StatusBadge variant="warning" label="ข้อมูลย้อนหลัง" />
            )}
          </p>
        </div>
        <div className="dash-header__actions">
          <div className="dash-ctrl-row">
            <label htmlFor={dateInputId} className="dash-filter-label">
              ดูข้อมูลวันที่
            </label>
            <input
              id={dateInputId}
              type="date"
              className="dash-select"
              value={selectedDate || data?.as_of_date || ""}
              max={data?.server_date || undefined}
              onChange={(e) => {
                const value = e.target.value;
                setSelectedDate(value && value !== data?.server_date ? value : "");
                setTodayPage(1);
              }}
            />
            {selectedDate && (
              <button
                type="button"
                className="dash-btn dash-btn--secondary dash-btn--sm"
                onClick={() => {
                  setSelectedDate("");
                  setTodayPage(1);
                }}
              >
                กลับไปวันนี้
              </button>
            )}
          </div>
          {isSA && companies.length > 0 && (
            <div className="dash-ctrl-row" role="group" aria-label="เลือกบริษัทที่ต้องการดู">
              <span className="dash-filter-label">บริษัท</span>
              <label className="dash-chk-label">
                <input
                  type="checkbox"
                  checked={selectedCompanies.length === 0}
                  onChange={() => {
                    setSelectedCompanies([]);
                    setTodayPage(1);
                  }}
                />
                <span>ทุกบริษัท</span>
              </label>
              {companies.map((c) => (
                <label key={c.id} className="dash-chk-label">
                  <input
                    type="checkbox"
                    checked={selectedCompanies.includes(c.id)}
                    onChange={() => toggleCompany(c.id)}
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </header>

      {error && <ErrorMessage error={error} onRetry={loadDashboard} showCode />}

      {/* Block 1: Action Center */}
      {actionCenter.length > 0 && (
        <section
          className="dash-action-banner"
          aria-label="สิ่งที่ต้องจัดการวันนี้"
        >
          <div className="dash-action-banner__head">
            <div>
              <h2 className="dash-action-banner__title">
                สิ่งที่ต้องจัดการวันนี้
              </h2>
              <p className="dash-muted">
                สรุปรายการเร่งด่วนประจำวันตามขอบเขตสิทธิ์
              </p>
            </div>
            <Link
              to="/admin/approvals"
              className="dash-btn dash-btn--primary dash-btn--sm"
            >
              ไปที่หน้ารออนุมัติ
            </Link>
          </div>
          <div className="dash-action-grid">
            {actionCenter.map((item) => (
              <Link key={item.id} to={item.to} className="dash-action-item">
                <div>
                  <div className="dash-action-item__title">{item.title}</div>
                  <div className="dash-action-item__sub">{item.subtitle}</div>
                </div>
                <StatusBadge variant={item.variant} label={item.count_label} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Block 2: Today's Pulse (Interactive KPI Cards) */}
      <section className="dash-kpi-grid" aria-label="สรุปสถานะการลงเวลาวันนี้">
        {kpiCards.map((card) => {
          const isActive = activeKpiFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              className={`dash-kpi-card dash-kpi-card--${card.tone} ${isActive ? "dash-kpi-card--active" : ""}`}
              aria-pressed={isActive}
              onClick={() => toggleKpiFilter(card.key)}
            >
              <span className="dash-kpi-card__label">{card.label}</span>
              <span className={`dash-kpi-card__val dash-text--${card.tone}`}>
                {card.value}
              </span>
              <span className="dash-kpi-card__sub">{card.sub}</span>
            </button>
          );
        })}
      </section>

      {/* Block 3: Team Status Today (100% Stacked Bar) + Today's Employees */}
      <section className="dash-card" aria-label="สถานะรายทีมและรายชื่อวันนี้">
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">สถานะรายทีม{dayWord}</h2>
            <p className="dash-muted">
              คลิกการ์ด KPI ด้านบนเพื่อกรองทีมและรายชื่อพนักงาน
            </p>
          </div>
          <div className="dash-card__head-right">
            <div className="dash-legend-row" aria-label="คำอธิบายสีสถานะ">
              {segDefs.map((s) => (
                <span key={s.key} className="dash-legend-item">
                  <span className={`dash-legend-dot dash-tone-bg--${s.tone}`} />
                  {s.label}
                </span>
              ))}
            </div>
            <StatusBadge
              variant="info"
              label={`แสดง: ${KPI_FILTER_LABELS[activeKpiFilter]}`}
            />
            {activeKpiFilter !== "ALL" && (
              <button
                type="button"
                className="dash-btn dash-btn--secondary dash-btn--sm"
                onClick={() => setActiveKpiFilter("ALL")}
              >
                ล้างตัวกรอง
              </button>
            )}
          </div>
        </div>

        <div className="dash-table-scroll">
          <table className="dash-table">
            <thead>
              <tr>
                <th>ทีม / หัวหน้าทีม</th>
                <th>สัดส่วนสถานะวันนี้</th>
                <th>สรุปสถานะ</th>
                <th className="dash-th--right">รวม</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeams.length === 0 ? (
                <tr>
                  <td colSpan={4} className="dash-empty-cell">
                    {loading
                      ? "กำลังโหลดข้อมูลทีม..."
                      : "ไม่พบทีมที่ตรงตามตัวกรองสถานะนี้"}
                  </td>
                </tr>
              ) : (
                filteredTeams.map((team) => (
                  <tr key={`${team.company_code}-${team.team_id}`}>
                    <td>
                      <strong>{team.team_name}</strong>
                      <div className="dash-muted">{team.lead_name}</div>
                    </td>
                    <td>
                      <div className="dash-stack-bar">
                        {segDefs
                          .filter((s) => (team[s.key] || 0) > 0)
                          .map((s) => {
                            const count = team[s.key] || 0;
                            const pct =
                              team.total > 0
                                ? ((count / team.total) * 100).toFixed(1)
                                : "0";
                            const dim =
                              activeKpiFilter !== "ALL" &&
                              activeKpiFilter !== s.key;
                            return (
                              <div
                                key={s.key}
                                className={`dash-stack-seg dash-tone-bg--${s.tone} ${dim ? "dash-stack-seg--dim" : ""}`}
                                style={{ width: `${pct}%` }}
                                title={`${team.team_name} · ${s.label}: ${count} คน (${Math.round(Number(pct))}%)`}
                              />
                            );
                          })}
                      </div>
                    </td>
                    <td>
                      <div className="dash-chip-row">
                        {segDefs
                          .filter((s) => (team[s.key] || 0) > 0)
                          .map((s) => (
                            <span
                              key={s.key}
                              className={`dash-mini-chip dash-mini-chip--${s.tone} ${activeKpiFilter !== "ALL" && activeKpiFilter !== s.key ? "dash-mini-chip--dim" : ""}`}
                            >
                              {s.label} {team[s.key]}
                            </span>
                          ))}
                      </div>
                    </td>
                    <td className="dash-td--right">
                      <strong>{team.total}</strong>{" "}
                      <span className="dash-muted">คน</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="dash-sub-section">
          <h3 className="dash-sub-title">รายชื่อพนักงานตามสถานะ{dayWord}</h3>
          <DataTable
            columns={todayEmpColumns}
            rows={todayPaged.rows}
            keepHeight
            loading={loading}
            emptyMessage="ไม่พบรายชื่อพนักงานตามตัวกรองหรือคำค้นหาที่เลือก"
            searchValue={todaySearch}
            onSearchChange={(value) => {
              setTodaySearch(value);
              setTodayPage(1);
            }}
            searchPlaceholder="ค้นหาชื่อหรือรหัสพนักงาน..."
            filters={
              <div className="dash-ctrl-row">
                <label className="sr-only" htmlFor={todayStatusId}>
                  กรองตามสถานะวันนี้
                </label>
                <select
                  id={todayStatusId}
                  className="dash-select"
                  value={activeKpiFilter}
                  onChange={(e) => {
                    setActiveKpiFilter(e.target.value);
                    setTodayPage(1);
                  }}
                >
                  {Object.entries(KPI_FILTER_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {key === "ALL" ? "ทุกสถานะ" : label}
                    </option>
                  ))}
                </select>
                {todayTeamOptions.length > 1 && (
                  <>
                    <label className="sr-only" htmlFor={todayTeamId}>
                      กรองตามทีม
                    </label>
                    <select
                      id={todayTeamId}
                      className="dash-select"
                      value={todayTeamFilter}
                      onChange={(e) => {
                        setTodayTeamFilter(e.target.value);
                        setTodayPage(1);
                      }}
                    >
                      <option value="">ทุกทีม</option>
                      {todayTeamOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            }
            pagination={{
              page: todayPaged.page,
              totalPages: todayPaged.totalPages,
              total: todayPaged.total,
              onPageChange: setTodayPage,
            }}
          />
        </div>
      </section>

      {/* Block 4: Historical Analytics (3/6/9/12M) + Late Watchlist */}
      <section
        className="dash-grid-split"
        aria-label="สถิติย้อนหลังและเฝ้าระวังการสาย"
      >
        <div className="dash-card">
          <div className="dash-card__head">
            <div>
              <h2 className="dash-card__title">อัตราการมาทำงานรายเดือน (%)</h2>
              <p className="dash-muted">
                ย้อนหลัง {periodMonths} เดือน ·{" "}
                {includeResigned
                  ? "รวมพนักงานที่ลาออกแล้ว"
                  : "ไม่นับพนักงานที่ลาออกแล้ว (ค่าเริ่มต้น)"}
              </p>
            </div>
            <div className="dash-ctrl-row">
              <label htmlFor={chartScopeId} className="dash-filter-label">
                ดูแบบ
              </label>
              <select
                id={chartScopeId}
                className="dash-select"
                value={chartScope}
                onChange={(e) => setChartScope(e.target.value)}
              >
                {!isLead && <option value="all">ทั้งบริษัท</option>}
                <option value="team">รายทีม</option>
                <option value="person">รายบุคคล</option>
              </select>
              <label htmlFor={resignedChkId} className="dash-chk-label">
                <input
                  id={resignedChkId}
                  type="checkbox"
                  checked={includeResigned}
                  onChange={(e) => setIncludeResigned(e.target.checked)}
                />
                <span>รวมพนักงานที่ลาออกแล้ว</span>
              </label>
            </div>
          </div>

          <div
            className="dash-ctrl-row"
            role="group"
            aria-label="เลือกช่วงเวลาย้อนหลัง"
          >
            {PERIOD_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                className={`dash-range-btn ${periodMonths === m ? "dash-range-btn--active" : ""}`}
                aria-pressed={periodMonths === m}
                onClick={() => setPeriodMonths(m)}
              >
                {m} เดือน
              </button>
            ))}
          </div>

          <div
            className="dash-bar-chart"
            aria-label="กราฟแท่งอัตราการมาทำงานรายเดือน"
          >
            {history.map((item) => (
              <div key={item.month_label} className="dash-bar-col">
                <span className="dash-bar-pct">{item.attendance_rate}%</span>
                <div
                  className="dash-bar-rect"
                  style={{
                    height: `${Math.max(12, Math.round(item.attendance_rate * 1.35))}px`,
                  }}
                  title={`${item.month_label}: ${item.attendance_rate}%`}
                />
                <span className="dash-bar-lbl">{item.month_label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="dash-card">
          <div className="dash-card__head">
            <div>
              <h2 className="dash-card__title">เฝ้าระวังการสาย</h2>
              <p className="dash-muted">
                สายสะสมครบ {lateThreshold}{" "}
                ครั้งนับเป็นขาดครึ่งเช้าตามกติกาบริษัท
              </p>
            </div>
            <StatusBadge variant="danger" label={`${watchlist.length} คน`} />
          </div>

          <div className="dash-table-scroll">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>พนักงาน</th>
                  <th>ทีม</th>
                  <th>สะสม</th>
                  <th className="dash-th--right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {watchlist.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="dash-empty-cell">
                      ไม่มีพนักงานในกลุ่มเฝ้าระวัง
                    </td>
                  </tr>
                ) : (
                  watchlist.map((w) => {
                    const isCrit = w.late_count >= lateThreshold;
                    return (
                      <tr key={w.employee_id}>
                        <td>
                          <strong>{w.full_name}</strong>
                        </td>
                        <td className="dash-muted">{w.team_name}</td>
                        <td>
                          <div className="dash-dot-meter">
                            <span className="dash-dot-pips" aria-hidden="true">
                              {Array.from(
                                { length: lateThreshold },
                                (_, idx) => (
                                  <span
                                    key={idx}
                                    className={`dash-dot-pip ${
                                      idx < w.late_count
                                        ? isCrit
                                          ? "dash-dot-pip--crit"
                                          : "dash-dot-pip--warn"
                                        : ""
                                    }`}
                                  />
                                ),
                              )}
                            </span>
                            <span
                              className={`dash-dot-lbl dash-text--${isCrit ? "danger" : "warning"}`}
                            >
                              {w.late_count}/{lateThreshold}
                            </span>
                          </div>
                        </td>
                        <td className="dash-td--right">
                          <button
                            type="button"
                            className="dash-btn dash-btn--secondary dash-btn--sm"
                            onClick={() => setInspectTarget(w)}
                          >
                            ตรวจสอบ
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {(data?.upcoming_events?.length || 0) > 0 && (
            <div className="dash-upcoming-box">
              <div className="dash-upcoming-box__title">เหตุการณ์ใกล้ถึง</div>
              <ul className="dash-upcoming-list">
                {data.upcoming_events.map((ev) => (
                  <li key={ev}>{ev}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* Block 5: Leave Quota Table */}
      <section className="dash-card" aria-label="ตารางโควตาวันลา">
        <div className="dash-card__head">
          <div>
            <h2 className="dash-card__title">
              โควตาวันลา
              {data?.calendar_year_be ? ` (ปี ${data.calendar_year_be})` : ""}
            </h2>
            <p className="dash-muted">
              แสดงข้อมูลตามขอบเขตสิทธิ์ของบทบาทปัจจุบัน
            </p>
          </div>
          <Link
            to="/leave"
            className="dash-btn dash-btn--secondary dash-btn--sm"
          >
            ดูกติกาวันลา
          </Link>
        </div>

        <DataTable
          columns={quotaColumns}
          rows={quotaPaged.rows}
          keepHeight
          loading={loading}
          emptyMessage="ไม่พบข้อมูลโควตาวันลาที่ตรงกับเงื่อนไข"
          searchValue={quotaSearch}
          onSearchChange={(value) => {
            setQuotaSearch(value);
            setQuotaPage(1);
          }}
          searchPlaceholder="ค้นหาชื่อหรือรหัสพนักงาน..."
          filters={
            <div className="dash-ctrl-row">
              {teamOptions.length > 1 && (
                <>
                  <label className="sr-only" htmlFor={quotaTeamId}>
                    กรองตามทีม
                  </label>
                  <select
                    id={quotaTeamId}
                    className="dash-select"
                    value={quotaTeamFilter}
                    onChange={(e) => {
                      setQuotaTeamFilter(e.target.value);
                      setQuotaPage(1);
                    }}
                  >
                    <option value="">ทุกทีม</option>
                    {teamOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <label className="sr-only" htmlFor={quotaRoleId}>
                กรองตาม Role
              </label>
              <select
                id={quotaRoleId}
                className="dash-select"
                value={quotaRoleFilter}
                onChange={(e) => {
                  setQuotaRoleFilter(e.target.value);
                  setQuotaPage(1);
                }}
              >
                <option value="">ทุก Role</option>
                {roleOptions.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_LABELS[code] || code}
                  </option>
                ))}
              </select>
              <label className="sr-only" htmlFor={quotaEligibilityId}>
                กรองตามสถานะสิทธิ์
              </label>
              <select
                id={quotaEligibilityId}
                className="dash-select"
                value={quotaEligibilityFilter}
                onChange={(e) => {
                  setQuotaEligibilityFilter(e.target.value);
                  setQuotaPage(1);
                }}
              >
                <option value="">ทุกสถานะสิทธิ์</option>
                {Object.entries(ELIGIBILITY_MAP).map(([key, info]) => (
                  <option key={key} value={key}>
                    {info.label}
                  </option>
                ))}
              </select>
            </div>
          }
          pagination={{
            page: quotaPaged.page,
            totalPages: quotaPaged.totalPages,
            total: quotaPaged.total,
            onPageChange: setQuotaPage,
          }}
        />
      </section>

      {/* Block 6: Workforce & Asset Overview (เฉพาะ HR / ADMIN / SA) */}
      {canViewWorkforce && workforce && (
        <section
          className="dash-grid-eq"
          aria-label="ภาพรวมบุคลากรและทรัพย์สิน"
        >
          <div className="dash-card">
            <div className="dash-card__head">
              <div>
                <h2 className="dash-card__title">ภาพรวมบุคลากร</h2>
                <p className="dash-muted">
                  ค่าเริ่มต้นไม่นับพนักงานที่ลาออกแล้ว
                </p>
              </div>
              <StatusBadge
                variant="info"
                label={`Active ${workforce.active} คน`}
              />
            </div>

            <DonutChart
              total={workforce.active}
              centerValue={workforce.active}
              centerLabel="Active (คน)"
              segments={[
                {
                  key: "permanent",
                  label: "พนักงานประจำ",
                  value: workforce.permanent,
                  tone: "info",
                },
                {
                  key: "probation",
                  label: "ทดลองงาน",
                  value: workforce.probation,
                  tone: "warning",
                },
                {
                  key: "other",
                  label: "สัญญาจ้าง / พาร์ตไทม์ / ฝึกงาน",
                  value: workforce.other,
                  tone: "neutral",
                },
              ]}
            />

            <div className="dash-nat-box">
              <div className="dash-nat-head">
                <span>
                  สัญชาติ: <strong>ไทย {workforce.thai} คน</strong> ·{" "}
                  <strong>ต่างชาติ {workforce.foreign} คน</strong>
                </span>
                <span className="dash-muted">
                  ลาออกแล้ว {workforce.resigned} คน
                </span>
              </div>
              <div className="dash-nat-bar">
                <div
                  className="dash-tone-bg--neutral"
                  style={{
                    width: `${workforce.active > 0 ? Math.round((workforce.thai / workforce.active) * 100) : 0}%`,
                  }}
                />
                <div
                  className="dash-tone-bg--info"
                  style={{
                    width: `${workforce.active > 0 ? 100 - Math.round((workforce.thai / workforce.active) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {workforce.assets && (
            <div className="dash-card">
              <div className="dash-card__head">
                <div>
                  <h2 className="dash-card__title">ภาพรวมทรัพย์สินบริษัท</h2>
                  <p className="dash-muted">สรุปตามสถานะการใช้งาน</p>
                </div>
                <Link
                  to="/admin/assets"
                  className="dash-btn dash-btn--secondary dash-btn--sm"
                >
                  ดูทั้งหมด
                </Link>
              </div>

              <DonutChart
                total={workforce.assets.total}
                centerValue={workforce.assets.total}
                centerLabel="ชิ้นทั้งหมด"
                segments={[
                  {
                    key: "in_use",
                    label: "กำลังถูกถือครอง",
                    value: workforce.assets.in_use,
                    tone: "info",
                  },
                  {
                    key: "available",
                    label: "อยู่คลังพร้อมใช้",
                    value: workforce.assets.available,
                    tone: "success",
                  },
                  {
                    key: "repair",
                    label: "ส่งซ่อม / เฝ้าระวัง",
                    value: workforce.assets.repair,
                    tone: "danger",
                  },
                  {
                    key: "retired",
                    label: "ปลดระวาง",
                    value: workforce.assets.retired,
                    tone: "neutral",
                  },
                ]}
              />

              <div className="dash-warranty-pill">
                <span>อุปกรณ์ใกล้หมดประกันภายใน 30 วัน</span>
                <strong>{workforce.assets.warranty_soon} รายการ</strong>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Watchlist Inspect Modal */}
      {inspectTarget && (
        <div
          className="dash-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-inspect-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectTarget(null);
          }}
        >
          <div className="dash-modal">
            <div className="dash-modal__head">
              <div>
                <h2 id="dash-inspect-title" className="dash-card__title">
                  ตรวจสอบการมาสาย — {inspectTarget.full_name}
                </h2>
                <p className="dash-muted">
                  {inspectTarget.employee_code} · {inspectTarget.team_name}
                </p>
              </div>
              <button
                type="button"
                className="dash-btn dash-btn--secondary dash-btn--sm"
                onClick={() => setInspectTarget(null)}
              >
                ปิด
              </button>
            </div>

            <div className="dash-inspect-list">
              {(inspectTarget.records || []).map((rec) => (
                <div key={rec.id} className="dash-inspect-item">
                  <div>
                    <strong>{rec.date_label}</strong> ·{" "}
                    <span className="dash-text--danger">
                      เข้า {rec.check_in_at}
                    </span>
                    <div className="dash-muted">{rec.location_label}</div>
                  </div>
                  <StatusBadge
                    variant={rec.is_exempted ? "info" : "warning"}
                    label={rec.is_exempted ? "ยกเว้นสายแล้ว" : "สาย"}
                  />
                </div>
              ))}
            </div>

            <div className="dash-modal__foot">
              {canViewWorkforce && (
                <Link
                  to="/admin/attendance"
                  className="dash-btn dash-btn--secondary dash-btn--sm"
                  onClick={() => setInspectTarget(null)}
                >
                  ไปหน้าจัดการยกเว้นสาย
                </Link>
              )}
              <button
                type="button"
                className="dash-btn dash-btn--primary dash-btn--sm"
                onClick={() => setInspectTarget(null)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

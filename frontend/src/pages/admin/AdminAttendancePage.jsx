import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  formatThaiDate,
  listAdminAttendance,
  toMappedError,
} from "../../api/attendance.js";
import { listCompanies, listTeams } from "../../api/organization.js";
import LateExemptionModal from "../../components/attendance/LateExemptionModal.jsx";
import {
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { ROLES } from "../../config/navigation.js";
import { useAuth } from "../../contexts/authContextValue.js";
import "./attendance.css";

const STATUS_MAP = {
  on_time: { variant: "success", label: "มาตรงเวลา" },
  late: { variant: "warning", label: "สาย" },
  absent_half_morning: { variant: "danger", label: "ขาดครึ่งเช้า" },
  absent: { variant: "danger", label: "ขาดงาน" },
  exempted: { variant: "info", label: "ยกเว้นสายแล้ว" },
  on_leave: { variant: "info", label: "ลา" },
  not_checked_in: { variant: "neutral", label: "ยังไม่ลงเวลา" },
};

export default function AdminAttendancePage() {
  const { user, role } = useAuth();
  const isSuperAdmin = role === ROLES.SA;
  const canManageExemption = [ROLES.SA, ROLES.ADMIN, ROLES.HR].includes(role);

  const searchId = useId();
  const companyId = useId();
  const teamId = useId();
  const statusId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  const [companies, setCompanies] = useState([]);
  const [teams, setTeams] = useState([]);

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selectedCompany, setSelectedCompany] = useState("");
  const [selectedTeam, setSelectedTeam] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [rows, setRows] = useState([]);
  const [kpi, setKpi] = useState({
    on_time: 0,
    late: 0,
    absent_or_half: 0,
    leave_or_exempted: 0,
  });
  const [rules, setRules] = useState(null);
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [exemptModal, setExemptModal] = useState({
    open: false,
    record: null,
    key: 0,
  });
  const [successBanner, setSuccessBanner] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [compRes, teamRes] = await Promise.all([
          isSuperAdmin
            ? listCompanies().catch(() => ({ data: [] }))
            : Promise.resolve({ data: [] }),
          listTeams().catch(() => ({ data: [] })),
        ]);
        if (!cancelled) {
          setCompanies(compRes?.data || []);
          setTeams(teamRes?.data || []);
        }
      } catch {
        // คงค่าว่างหากโหลดตัวเลือกไม่สำเร็จ
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin]);

  const loadAttendance = useCallback(
    async (page = 1) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await listAdminAttendance({
          q: debouncedQ,
          company_id: isSuperAdmin ? selectedCompany : "",
          team_id: selectedTeam,
          status: selectedStatus,
          date_from: dateFrom,
          date_to: dateTo,
          page,
          per_page: 20,
          actorRole: role,
          actorCompanyId: user?.company_id ?? null,
        });
        setRows(res?.data || []);
        if (res?.meta?.kpi) setKpi(res.meta.kpi);
        if (res?.meta?.rules) setRules(res.meta.rules);
        setMeta({
          current_page: res?.meta?.current_page || 1,
          last_page: res?.meta?.last_page || 1,
          total: res?.meta?.total || 0,
        });
      } catch (err) {
        setLoadError(toMappedError(err));
      } finally {
        setLoading(false);
      }
    },
    [
      debouncedQ,
      isSuperAdmin,
      selectedCompany,
      selectedTeam,
      selectedStatus,
      dateFrom,
      dateTo,
      role,
      user,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await loadAttendance(1);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAttendance]);

  const openExemptModal = useCallback((record) => {
    setExemptModal((prev) => ({
      open: true,
      record,
      key: prev.key + 1,
    }));
  }, []);

  const closeExemptModal = useCallback(() => {
    setExemptModal((prev) => ({ ...prev, open: false }));
  }, []);

  const handleExempted = useCallback(() => {
    setSuccessBanner("บันทึกการยกเว้นการสายเรียบร้อยแล้ว");
    loadAttendance(meta.current_page);
  }, [loadAttendance, meta.current_page]);

  const lateThreshold = rules?.late_threshold_count || null;

  const columns = useMemo(() => {
    const base = [
      {
        key: "employee",
        label: "รหัส / พนักงาน",
        render: (row) => (
          <div className="att-cell-stack">
            <strong>{row.full_name}</strong>
            <span className="att-cell-sub">
              {row.employee_code}
              {isSuperAdmin && row.company_name ? ` · ${row.company_name}` : ""}
            </span>
          </div>
        ),
      },
      {
        key: "team_name",
        label: "ทีม",
        render: (row) => row.team_name || "-",
      },
      {
        key: "work_date",
        label: "วันที่",
        render: (row) => formatThaiDate(row.work_date),
      },
      {
        key: "times",
        label: "เวลาเข้า–ออก",
        render: (row) =>
          `${row.check_in_at ? `${row.check_in_at} น.` : "-"} – ${row.check_out_at ? `${row.check_out_at} น.` : "-"}`,
      },
      {
        key: "status",
        label: "สถานะ",
        render: (row) => {
          const info = STATUS_MAP[row.status] || STATUS_MAP.not_checked_in;
          return <StatusBadge variant={info.variant} label={info.label} />;
        },
      },
      {
        key: "late_count_ytd",
        label: "สายสะสมปีนี้",
        render: (row) => {
          const count = row.late_count_ytd ?? 0;
          const label = lateThreshold
            ? `${count} / ${lateThreshold} ครั้ง`
            : `${count} ครั้ง`;
          const variant =
            lateThreshold && count >= lateThreshold
              ? "danger"
              : lateThreshold && count >= Math.max(lateThreshold - 1, 1)
                ? "warning"
                : "neutral";
          return <StatusBadge variant={variant} label={label} />;
        },
      },
      {
        key: "late_exemption_reason",
        label: "หมายเหตุยกเว้นสาย",
        render: (row) => row.late_exemption_reason || "-",
      },
    ];

    if (canManageExemption) {
      base.push({
        key: "actions",
        label: "จัดการ",
        align: "right",
        render: (row) => {
          const canExempt =
            (row.status === "late" || row.status === "absent_half_morning") &&
            !row.is_late_exempted;
          if (!canExempt) return "-";
          return (
            <button
              type="button"
              className="att-btn att-btn--secondary att-btn--sm"
              onClick={() => openExemptModal(row)}
            >
              ยกเว้นการสาย
            </button>
          );
        },
      });
    }

    return base;
  }, [isSuperAdmin, canManageExemption, lateThreshold, openExemptModal]);

  return (
    <div className="att-page">
      <div
        className="att-banner att-banner--info att-banner--between"
        role="status"
      >
        <span>
          {isSuperAdmin
            ? "ขอบเขตข้อมูล: ทั้ง 2 บริษัท (สามารถเลือกกรองเฉพาะบริษัทได้)"
            : `ขอบเขตข้อมูล: เฉพาะบริษัทที่สังกัด (${user?.company_name || "บริษัทของท่าน"})`}
        </span>
        <StatusBadge variant="info" label={`${meta.total} รายการ`} />
      </div>

      {successBanner && (
        <div
          className="att-banner att-banner--success"
          role="status"
          aria-live="polite"
        >
          <span>{successBanner}</span>
          <button
            type="button"
            className="att-btn att-btn--secondary att-btn--sm"
            onClick={() => setSuccessBanner("")}
          >
            ปิด
          </button>
        </div>
      )}

      {/* KPI 4 Cards */}
      <section className="att-kpi-grid" aria-label="สรุปสถานะการลงเวลาพนักงาน">
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">มาตรงเวลา</span>
          <span className="att-kpi-card__value att-kpi-card__value--success">
            {kpi.on_time}
          </span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">สาย</span>
          <span className="att-kpi-card__value att-kpi-card__value--warning">
            {kpi.late}
          </span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">ขาดครึ่งเช้า / ขาดงาน</span>
          <span className="att-kpi-card__value att-kpi-card__value--danger">
            {kpi.absent_or_half}
          </span>
        </div>
        <div className="att-kpi-card">
          <span className="att-kpi-card__label">ลา / ยกเว้นสายแล้ว</span>
          <span className="att-kpi-card__value att-kpi-card__value--info">
            {kpi.leave_or_exempted}
          </span>
        </div>
      </section>

      <section className="att-card" aria-label="ตารางการลงเวลาของพนักงาน">
        {loadError && (
          <ErrorMessage
            error={loadError}
            onRetry={() => loadAttendance(1)}
            showCode
          />
        )}

        <div className="att-filter-bar">
          <div className="att-filter-item att-filter-item--grow">
            <label className="att-filter-label" htmlFor={searchId}>
              ค้นหาพนักงาน
            </label>
            <input
              id={searchId}
              type="search"
              className="att-input"
              value={q}
              placeholder="ค้นหาชื่อหรือรหัสพนักงาน..."
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {isSuperAdmin && (
            <div className="att-filter-item">
              <label className="att-filter-label" htmlFor={companyId}>
                บริษัท
              </label>
              <select
                id={companyId}
                className="att-select"
                value={selectedCompany}
                onChange={(e) => setSelectedCompany(e.target.value)}
              >
                <option value="">ทุกบริษัท</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.branch ? ` (${c.branch})` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={teamId}>
              ทีม
            </label>
            <select
              id={teamId}
              className="att-select"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
            >
              <option value="">ทุกทีม</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={statusId}>
              สถานะ
            </label>
            <select
              id={statusId}
              className="att-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="">ทุกสถานะ</option>
              <option value="on_time">มาตรงเวลา</option>
              <option value="late">สาย</option>
              <option value="absent_half_morning">ขาดครึ่งเช้า</option>
              <option value="absent">ขาดงาน</option>
              <option value="exempted">ยกเว้นสายแล้ว</option>
              <option value="on_leave">ลา</option>
            </select>
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={dateFromId}>
              วันที่เริ่มต้น
            </label>
            <input
              id={dateFromId}
              type="date"
              className="att-input"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>

          <div className="att-filter-item">
            <label className="att-filter-label" htmlFor={dateToId}>
              วันที่สิ้นสุด
            </label>
            <input
              id={dateToId}
              type="date"
              className="att-input"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          emptyMessage="ไม่พบข้อมูลการลงเวลาของพนักงานที่ตรงกับเงื่อนไขการค้นหา"
          pagination={{
            page: meta.current_page,
            totalPages: meta.last_page,
            total: meta.total,
            onPageChange: (nextPage) => loadAttendance(nextPage),
          }}
        />
      </section>

      <LateExemptionModal
        key={exemptModal.key}
        open={exemptModal.open}
        record={exemptModal.record}
        onClose={closeExemptModal}
        onExempted={handleExempted}
      />
    </div>
  );
}

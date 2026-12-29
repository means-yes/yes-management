import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  ASSET_STATUSES,
  ASSET_TYPES,
  MOCK_COMPANIES,
  createAsset,
  deleteAsset,
  listAdminAssets,
  mapAssetError,
  updateAsset,
} from "../../api/assets.js";
import { listEmployees } from "../../api/employees.js";
import { formatEmployeeDisplayName, matchesEmployeeSearch } from "../../utils/employeeName.js";
import { listCompanies } from "../../api/organization.js";
import {
  ConfirmDialog,
  DataTable,
  DateInput,
  EmployeeAvatar,
  InternTag,
  ErrorMessage,
  FormModal,
  StatusBadge,
  SelectDropdown,
} from "../../components/common/index.js";
import { AssetQrDownloadButton, AssetQrSvg } from "../../components/assets/AssetQrCode.jsx";
import { AssetQrExportModal, AssetQrPrint } from "../../components/assets/AssetQrExport.jsx";
import { useAuth } from "../../contexts/authContextValue.js";
import { useLang } from "../../contexts/languageContextValue.js";
import useBodyScrollLock from "../../hooks/useBodyScrollLock.js";
import { formatDate } from "../attendanceFormat.js";
import { Toast } from "../attendanceShared.jsx";
import "./assets.css";

// ชื่อประเภทและสถานะทรัพย์สินอ่านจาก i18n (assets.types / assets.statuses)
function getTypeLabel(type, t) {
  return ASSET_TYPES.some((x) => x.value === type) ? t(`assets.types.${type}`) : type;
}

function getStatusMeta(status, t) {
  const found = ASSET_STATUSES.find((s) => s.value === status);
  return found
    ? { variant: found.variant, label: t(`assets.statuses.${status}`) }
    : { label: status, variant: "neutral" };
}

function StatusDonutChart({ summary }) {
  const { t } = useLang();
  const total = summary?.total || 0;
  const radius = 46;
  const cx = 62;
  const cy = 62;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(
    () => [
      {
        key: "borrowed",
        label: t("assets.statuses.borrowed"),
        value: summary?.borrowed || 0,
        stroke: "var(--color-secondary-2)",
        dotClass: "ast-dot--borrowed",
      },
      {
        key: "available",
        label: t("assets.admin.inStock"),
        value: summary?.available || 0,
        stroke: "var(--color-success)",
        dotClass: "ast-dot--available",
      },
      {
        key: "repair",
        label: t("assets.statuses.repair"),
        value: summary?.repair || 0,
        stroke: "var(--color-warning)",
        dotClass: "ast-dot--repair",
      },
      {
        key: "retired",
        label: t("assets.statuses.retired"),
        value: summary?.retired || 0,
        stroke: "var(--text-muted)",
        dotClass: "ast-dot--retired",
      },
    ],
    [summary, t],
  );

  const arcs = useMemo(() => {
    const valid = segments.filter((s) => s.value > 0);
    return valid.map((seg, idx) => {
      const prevSum = valid
        .slice(0, idx)
        .reduce((sum, item) => sum + item.value, 0);
      const offset = total > 0 ? (prevSum / total) * circumference : 0;
      const fraction = total > 0 ? seg.value / total : 0;
      const len = Math.max(0, fraction * circumference - 2);
      return {
        ...seg,
        dashArray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: (-offset).toFixed(2),
        pct: Math.round(fraction * 100),
      };
    });
  }, [segments, total, circumference]);

  return (
    <div className="ast-donut-card">
      <div className="ast-donut-wrap">
        <svg
          viewBox="0 0 124 124"
          role="img"
          aria-label={t("assets.admin.donutAria", { total })}
        >
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="var(--bg-page)"
            strokeWidth="15"
          />
          {arcs.map((arc) => (
            <circle
              key={arc.key}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={arc.stroke}
              strokeWidth="15"
              strokeDasharray={arc.dashArray}
              strokeDashoffset={arc.dashOffset}
            >
              <title>{t("assets.admin.donutArc", { label: arc.label, value: arc.value, pct: arc.pct })}</title>
            </circle>
          ))}
        </svg>
        <div className="ast-donut-center">
          <div className="ast-donut-big">{total}</div>
          <div className="ast-donut-cap">{t('assets.admin.totalItems')}</div>
        </div>
      </div>

      <div className="ast-donut-leg">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div key={seg.key} className="ast-donut-leg-row">
              <span className="ast-donut-leg-label">
                <i className={`ast-dot ${seg.dotClass}`} />
                {seg.label}
              </span>
              <strong>
                {seg.value} <span className="ast-muted">({pct}%)</span>
              </strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** ค่าเริ่มต้นของฟอร์มเพิ่มทรัพย์สิน · สภาพเริ่มต้นแปลตามภาษาที่เลือก จึงต้องรับ t จาก component */
const emptyAddForm = (t) => ({
  asset_code: "",
  serial_number: "",
  company_id: "1",
  type: "laptop",
  name: "",
  status: "available",
  holder_employee_code: "",
  holder_name: "",
  warranty_expires_at: "",
  condition: t('assets.admin.newCondition'),
});

function getEmployeeDisplayName(emp) {
  // ชื่อเต็มพร้อมชื่อเล่นในวงเล็บ (test-plan NK1)
  const formatted = formatEmployeeDisplayName(emp, "th");
  if (formatted && formatted !== "-") return formatted;
  return (
    emp?.full_name ||
    emp?.full_name_th ||
    emp?.full_name_en ||
    [emp?.first_name_th, emp?.last_name_th].filter(Boolean).join(" ") ||
    [emp?.first_name_en, emp?.last_name_en].filter(Boolean).join(" ") ||
    emp?.employee_code ||
    "-"
  );
}

function EmployeeHolderPicker({
  idPrefix,
  employees,
  companyId,
  selectedCode,
  selectedName,
  onSelect,
  t,
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return employees.filter((emp) => {
      if (companyId && emp?.org?.company_id && Number(emp.org.company_id) !== Number(companyId)) {
        return false;
      }
      if (!q) return true;
      // ชื่อทั้งไทยและอังกฤษ ชื่อเล่น และรหัสพนักงาน (test-plan NS2)
      return matchesEmployeeSearch(q, emp, [emp?.employee_code]);
    });
  }, [employees, companyId, query]);

  return (
    <>
      <div className="ast-field">
        <label htmlFor={`${idPrefix}-emp-search`}>{t("assets.admin.holderName")}</label>
        <input
          id={`${idPrefix}-emp-search`}
          type="search"
          className="ast-input"
          placeholder={t("assets.admin.holderNamePlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="ast-field">
        <label htmlFor={`${idPrefix}-emp-select`}>{t("assets.admin.holderCode")}</label>
        <SelectDropdown
          id={`${idPrefix}-emp-select`}
          className="ast-select"
          value={selectedCode || ""}
          onChange={(e) => {
            const code = e.target.value;
            const found = employees.find((emp) => String(emp.employee_code) === code);
            onSelect({
              holder_employee_code: code,
              holder_name: found ? getEmployeeDisplayName(found) : "",
            });
          }}
        >
          <option value="">-- {t("assets.admin.holderNameShort")} --</option>
          {selectedCode && !filtered.some((emp) => String(emp.employee_code) === String(selectedCode)) && (
            <option value={selectedCode}>
              {selectedCode} — {selectedName || selectedCode}
            </option>
          )}
          {filtered.map((emp) => (
            <option key={emp.id || emp.employee_code} value={emp.employee_code}>
              {emp.employee_code} — {getEmployeeDisplayName(emp)}
            </option>
          ))}
        </SelectDropdown>
      </div>
    </>
  );
}

function AssetCompanyDropdown({ id, ariaLabel, value, companies, allLabel, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const btnRef = useRef(null);

  const selected = companies.find((c) => String(c.id) === String(value));
  const label = value === "ALL" || !selected ? allLabel : selected.name;

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="ast-dd" ref={rootRef}>
      <button
        id={id}
        ref={btnRef}
        type="button"
        className={`ast-select ast-dd__btn${open ? " ast-dd__btn--open" : ""}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="ast-dd__text">{label}</span>
        <svg className="ast-dd__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="ast-dd__menu" role="listbox" aria-label={ariaLabel}>
          <button
            type="button"
            role="option"
            aria-selected={value === "ALL"}
            className={`ast-dd__opt${value === "ALL" ? " ast-dd__opt--active" : ""}`}
            onClick={() => {
              onChange("ALL");
              setOpen(false);
            }}
          >
            {allLabel}
          </button>
          {companies.map((c) => {
            const isSelected = String(c.id) === String(value);
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`ast-dd__opt${isSelected ? " ast-dd__opt--active" : ""}`}
                onClick={() => {
                  onChange(String(c.id));
                  setOpen(false);
                }}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminAssetsPage() {
  const { user, role } = useAuth();
  const { t } = useLang();
  const outletCtx = useOutletContext();
  const updateNavBadge = outletCtx?.updateNavBadge;
  const isSuperAdmin = role === "SA";
  const canManage = role === "HR" || role === "ADMIN" || role === "SA";

  const companyFilterId = useId();
  const searchId = useId();
  const typeFilterId = useId();
  const statusFilterId = useId();

  const [companyScope, setCompanyScope] = useState(
    isSuperAdmin ? "ALL" : String(user?.company_id || 1),
  );
  const [filters, setFilters] = useState({
    search: "",
    type: "ALL",
    status: "ALL",
    warrantySoon: false,
  });
  const [rows, setRows] = useState([]);
  const [companies, setCompanies] = useState(MOCK_COMPANIES);
  const [employees, setEmployees] = useState([]);
  const [page, setPage] = useState(1);
  const perPage = 10;
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Inline Add Form
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState(() => emptyAddForm(t));
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState(null);

  // Edit & QR Modals
  const [editAsset, setEditAsset] = useState(null);

  useEffect(() => {
    let cancelled = false;
    listCompanies()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.data) && res.data.length > 0) {
          setCompanies(res.data);
        }
      })
      .catch(() => {});
    // Backend รับ per_page ไม่เกิน 100 (เดิมขอ 200 แล้วได้ 422 รายชื่อผู้ถือครองจึงว่าง)
    listEmployees({ per_page: 100 })
      .then((res) => {
        if (!cancelled && Array.isArray(res?.data)) {
          setEmployees(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const [editForm, setEditForm] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState(null);
  const [qrAsset, setQrAsset] = useState(null);
  // ส่งออก QR หลายชิ้นรวมไฟล์เดียว: เลือกชิ้นในหน้าต่างก่อน แล้วจึงเปิดหน้าต่างพิมพ์ (บันทึกเป็น PDF)
  const [qrExportOpen, setQrExportOpen] = useState(false);
  const [qrPrintAssets, setQrPrintAssets] = useState(null);
  const finishQrPrint = useCallback(() => setQrPrintAssets(null), []);
  useBodyScrollLock(Boolean(editAsset || qrAsset));
  // ลบทรัพย์สินรายชิ้น (17 ธ.ค. 2569) · Backend ตรวจซ้ำ: ถูกยืมอยู่หรือมีคำขอรออนุมัติลบไม่ได้ (409)
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const effectiveCompanyId = isSuperAdmin
    ? companyScope === "ALL"
      ? undefined
      : Number(companyScope)
    : Number(user?.company_id || 1);

  const loadAssets = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listAdminAssets({
        company_id: effectiveCompanyId,
        type: filters.type === "ALL" ? undefined : filters.type,
        status: filters.status === "ALL" ? undefined : filters.status,
        search: filters.search.trim() || undefined,
        warranty_soon: filters.warrantySoon || undefined,
      });
      setRows(res?.data || []);
      const nextSummary = res?.meta?.summary || null;
      setSummary(nextSummary);
      // ป้ายบนเมนูนับเฉพาะคำขอทรัพย์สินรออนุมัติ ให้ตรงกับ Dashboard (action center)
      // และอัปเดตเฉพาะตอนดูทุกบริษัทในขอบเขตของผู้ใช้ เพื่อไม่ให้ตัวเลขที่กรองแล้วเขียนทับ
      if (nextSummary && (!isSuperAdmin || effectiveCompanyId === undefined)) {
        updateNavBadge?.("/admin/assets", nextSummary.pending_requests || 0);
      }
    } catch (err) {
      setError(mapAssetError(err));
    } finally {
      setLoading(false);
    }
  }, [canManage, effectiveCompanyId, filters, isSuperAdmin, updateNavBadge]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAssets();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssets]);

  const updateFilters = useCallback((updater) => {
    setFilters(updater);
    setPage(1);
  }, []);

  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => rows.slice((currentPage - 1) * perPage, currentPage * perPage),
    [rows, currentPage, perPage],
  );

  useEffect(() => {
    if (!editAsset && !qrAsset) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setEditAsset(null);
        setQrAsset(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editAsset, qrAsset]);

  // ปุ่มเพิ่มทรัพย์สินอยู่บนแถบหัวของ layout ตำแหน่งเดียวกับปุ่มเพิ่มพนักงาน (EmployeesPage) · ซ่อนขณะเปิดฟอร์มเพิ่ม
  const outletContext = useOutletContext();
  const setHeaderActions = outletContext?.setHeaderActions;
  useEffect(() => {
    if (!setHeaderActions) return undefined;
    if (canManage && !isAddOpen) {
      setHeaderActions(
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setAddError(null);
            setAddForm({
              ...emptyAddForm(t),
              company_id: String(effectiveCompanyId || 1),
            });
            setIsAddOpen(true);
          }}
        >
          {t("assets.admin.addBtn")}
        </button>,
      );
    } else {
      setHeaderActions(null);
    }
    return () => setHeaderActions(null);
  }, [setHeaderActions, canManage, isAddOpen, effectiveCompanyId, t]);

  async function handleAddSubmit(e) {
    e.preventDefault();
    setAddError(null);
    setAddSaving(true);
    try {
      const res = await createAsset({
        asset_code: addForm.asset_code.trim() || undefined,
        serial_number: addForm.serial_number.trim() || null,
        company_id: Number(addForm.company_id),
        type: addForm.type,
        name: addForm.name,
        status: addForm.status,
        holder_employee_code:
          addForm.status === "borrowed" ? addForm.holder_employee_code : null,
        holder_name: addForm.status === "borrowed" ? addForm.holder_name : null,
        warranty_expires_at: addForm.warranty_expires_at || null,
        condition: addForm.condition,
      });
      setToast({
        type: "success",
        message: res?.message || t('assets.admin.addedFallback'),
      });
      setIsAddOpen(false);
      // ปุ่มคือ "บันทึกทรัพย์สินและสร้าง QR Code" จึงเปิด QR ของชิ้นที่เพิ่งเพิ่มให้ดาวน์โหลดต่อได้ทันที
      if (res?.data?.asset_code) setQrAsset(res.data);
      await loadAssets();
    } catch (err) {
      setAddError(mapAssetError(err));
    } finally {
      setAddSaving(false);
    }
  }

  function openEditModal(asset) {
    setEditError(null);
    setEditAsset(asset);
    setEditForm({
      name: asset.name || "",
      serial_number: asset.serial_number || "",
      type: asset.type || "laptop",
      status: asset.status || "available",
      holder_employee_code: asset.holder_employee_code || "",
      holder_name: asset.holder_name || "",
      condition: asset.condition || "",
      warranty_expires_at: asset.warranty_expires_at || "",
    });
  }

  async function handleEditSubmit(e) {
    e.preventDefault();
    if (!editAsset || !editForm) return;
    setEditError(null);
    setEditSaving(true);
    try {
      const res = await updateAsset(editAsset.id, {
        name: editForm.name,
        serial_number: editForm.serial_number.trim() || null,
        type: editForm.type,
        status: editForm.status,
        holder_employee_code:
          editForm.status === "borrowed" ? editForm.holder_employee_code : null,
        holder_name:
          editForm.status === "borrowed" ? editForm.holder_name : null,
        condition: editForm.condition,
        warranty_expires_at: editForm.warranty_expires_at || null,
      });
      setToast({
        type: "success",
        message: res?.message || t('assets.admin.updatedFallback'),
      });
      setEditAsset(null);
      await loadAssets();
    } catch (err) {
      setEditError(mapAssetError(err));
    } finally {
      setEditSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteAsset(deleteTarget.id);
      setToast({
        type: "success",
        message: res?.message || t("assets.admin.deletedFallback"),
      });
      setDeleteTarget(null);
      await loadAssets();
    } catch (err) {
      setToast({ type: "error", message: mapAssetError(err).message });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const columns = useMemo(
    () => [
      {
        key: "asset_code",
        label: t('assets.admin.colCode'),
        render: (r) => (
          <div>
            <span className="ast-mono">{r.asset_code}</span>
            {r.serial_number && (
              <div className="ast-muted ast-mono">S/N: {r.serial_number}</div>
            )}
          </div>
        ),
      },
      {
        key: "name",
        label: t('assets.admin.colNameType'),
        render: (r) => (
          <div>
            <strong>{r.name}</strong>
            <div className="ast-muted">{getTypeLabel(r.type, t)}</div>
          </div>
        ),
      },
      {
        key: "company_name",
        label: t('assets.admin.colCompany'),
        render: (r) => r.company_name || "-",
      },
      {
        key: "status",
        label: t('assets.admin.colStatus'),
        render: (r) => {
          const st = getStatusMeta(r.status, t);
          return <StatusBadge variant={st.variant} label={st.label} />;
        },
      },
      {
        key: "holder",
        label: t('assets.admin.colHolder'),
        render: (r) =>
          r.holder_name ? (
            <strong>
              <EmployeeAvatar code={r.holder_employee_code} name={r.holder_name} size="sm" />
              {r.holder_employee_code ?`${r.holder_employee_code} ` : ""}
              {r.holder_name}
              <InternTag code={r.holder_employee_code} />
            </strong>
          ) : (
            <span className="ast-muted">{t('assets.admin.inStockAvailable')}</span>
          ),
      },
      {
        key: "condition",
        label: t('assets.admin.colCondition'),
        render: (r) => r.condition || "-",
      },
      {
        key: "warranty_expires_at",
        label: t('assets.admin.colWarranty'),
        render: (r) => (
          <div>
            <span>
              {r.warranty_expires_at ? formatDate(r.warranty_expires_at) : "-"}
            </span>
            {r.warranty_expiring_soon && (
              <div>
                <StatusBadge variant="danger" label={t('assets.admin.warrantySoon')} />
              </div>
            )}
          </div>
        ),
      },
      {
        key: "actions",
        label: t('assets.admin.colActions'),
        align: "right",
        render: (r) => (
          <div className="ast-act-group">
            <button
              type="button"
              className="ast-btn ast-btn--secondary"
              onClick={() => setQrAsset(r)}
            >
              QR Code
            </button>
            <button
              type="button"
              className="ast-btn ast-btn--secondary"
              onClick={() => openEditModal(r)}
            >
              {t('assets.admin.edit')}
            </button>
            {/* ชิ้นที่ถูกยืมอยู่ต้องรับคืนก่อน จึงปิดปุ่มไว้ · คำขอรออนุมัติตรวจที่ Backend (409) */}
            <button
              type="button"
              className="ast-btn ast-btn--danger"
              disabled={r.status === "borrowed"}
              title={r.status === "borrowed" ? t("assets.admin.cannotDeleteBorrowed") : undefined}
              onClick={() => setDeleteTarget(r)}
            >
              {t("assets.admin.delete")}
            </button>
          </div>
        ),
      },
    ],
    [t],
  );

  if (!canManage) {
    return (
      <div className="ast-page">
        <section className="ast-card">
          <StatusBadge
            variant="danger"
            label={t('assets.admin.noAccess')}
          />
          <h2 className="ast-card__title">{t("assets.admin.restrictedTitle")}</h2>
          <p className="ast-muted">{t("assets.admin.restrictedDesc")}</p>
          <div>
            <Link to="/my-assets" className="ast-btn ast-btn--primary">
              {t('assets.admin.goMyAssets')}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const kpiItems = [
    {
      key: "ALL",
      label: t('assets.admin.kpiAll'),
      value: summary?.total ?? 0,
      sub: t('assets.admin.kpiAllSub'),
      tone: "",
    },
    {
      key: "available",
      label: t('assets.admin.kpiAvailable'),
      value: summary?.available ?? 0,
      sub: t('assets.admin.kpiAvailableSub'),
      tone: "ast-kpi__val--success",
    },
    {
      key: "borrowed",
      label: t('assets.admin.kpiBorrowed'),
      value: summary?.borrowed ?? 0,
      sub: t('assets.admin.kpiBorrowedSub'),
      tone: "ast-kpi__val--info",
    },
    {
      key: "repair",
      label: t('assets.admin.kpiRepair'),
      value: summary?.repair ?? 0,
      sub: t('assets.admin.kpiRepairSub'),
      tone: "ast-kpi__val--warning",
    },
    {
      key: "retired",
      label: t('assets.admin.kpiRetired'),
      value: summary?.retired ?? 0,
      sub: t('assets.admin.kpiRetiredSub'),
      tone: "ast-kpi__val--muted",
    },
  ];

  return (
    <div className="ast-page">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {error && <ErrorMessage error={error} showCode onRetry={loadAssets} />}

      {/* Summary Alert Banner */}
      {summary && (
        <div className="ast-alert-banner" role="status">
          <div>
            <strong>{t("assets.admin.alertTitle")}</strong>{" "}
            {t("assets.admin.alertBody", {
              warranty: summary.warranty_expiring_soon,
              repair: summary.repair,
              pending: summary.pending_requests,
            })}
          </div>
          <Link to="/admin/approvals" className="ast-btn ast-btn--secondary">
            {t('assets.admin.goApprovals')}
          </Link>
        </div>
      )}

      {/* 5 Interactive KPI Cards */}
      <section className="ast-kpi-grid" aria-label={t('assets.admin.kpiAria')}>
        {kpiItems.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`ast-kpi ${filters.status === item.key ? "ast-kpi--active" : ""}`}
            onClick={() =>
              updateFilters((prev) => ({ ...prev, status: item.key }))
            }
          >
            <span className="ast-kpi__label">{item.label}</span>
            <span className={`ast-kpi__val ${item.tone}`}>
              {t("assets.admin.items", { count: item.value })}
            </span>
            <span className="ast-kpi__sub">{item.sub}</span>
          </button>
        ))}
      </section>

      <FormModal
        open={isAddOpen}
        title={t('assets.admin.addTitle')}
        description={t('assets.admin.addSub')}
        size="md"
        busy={addSaving}
        onClose={() => setIsAddOpen(false)}
      >
        {addError && <ErrorMessage error={addError} showCode />}

        <form onSubmit={handleAddSubmit} className="ast-page">
            <div className="ast-form-grid">
              <div className="ast-field">
                <label htmlFor="ast-add-code">
                  {t('assets.admin.codeLabel')}
                </label>
                <input
                  id="ast-add-code"
                  type="text"
                  className="ast-input"
                  placeholder={t('assets.admin.codePlaceholder')}
                  value={addForm.asset_code}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, asset_code: e.target.value }))
                  }
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-company">
                  {t('assets.admin.ownerCompany')}
                </label>
                <SelectDropdown
                  id="ast-add-company"
                  className="ast-select"
                  disabled={!isSuperAdmin}
                  value={addForm.company_id}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, company_id: e.target.value }))
                  }
                >
                  {companies.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}
                    </option>
                  ))}
                </SelectDropdown>
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-type">{t('assets.admin.typeLabel')}</label>
                <SelectDropdown
                  id="ast-add-type"
                  className="ast-select"
                  value={addForm.type}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, type: e.target.value }))
                  }
                >
                  {ASSET_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {getTypeLabel(type.value, t)}
                    </option>
                  ))}
                </SelectDropdown>
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-name">{t('assets.admin.nameLabel')}</label>
                <input
                  id="ast-add-name"
                  type="text"
                  className="ast-input"
                  placeholder={t("assets.admin.namePlaceholder")}
                  value={addForm.name}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, name: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-serial">{t('assets.admin.serialLabel')}</label>
                <input
                  id="ast-add-serial"
                  type="text"
                  className="ast-input"
                  placeholder={t('assets.admin.serialPlaceholder')}
                  value={addForm.serial_number}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, serial_number: e.target.value }))
                  }
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-status">{t('assets.admin.initialStatus')}</label>
                <SelectDropdown
                  id="ast-add-status"
                  className="ast-select"
                  value={addForm.status}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, status: e.target.value }))
                  }
                >
                  <option value="available">{t('assets.admin.kpiAvailable')}</option>
                  <option value="borrowed">{t('assets.admin.optBorrowed')}</option>
                  <option value="repair">{t('assets.admin.optRepair')}</option>
                </SelectDropdown>
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-warranty">{t('assets.admin.colWarranty')}</label>
                <DateInput
                  id="ast-add-warranty"
                  value={addForm.warranty_expires_at}
                  onChange={(e) =>
                    setAddForm((p) => ({
                      ...p,
                      warranty_expires_at: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-cond">{t('assets.admin.conditionLabel')}</label>
                <input
                  id="ast-add-cond"
                  type="text"
                  className="ast-input"
                  value={addForm.condition}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, condition: e.target.value }))
                  }
                  required
                />
              </div>

              {addForm.status === "borrowed" && (
                <>
                  <EmployeeHolderPicker
                    idPrefix="ast-add"
                    employees={employees}
                    companyId={addForm.company_id}
                    selectedCode={addForm.holder_employee_code}
                    selectedName={addForm.holder_name}
                    onSelect={({ holder_employee_code, holder_name }) =>
                      setAddForm((p) => ({
                        ...p,
                        holder_employee_code,
                        holder_name,
                      }))
                    }
                    t={t}
                  />
                </>
              )}
            </div>

            <div className="ast-form-foot">
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setIsAddOpen(false)}
              >
                {t('assets.admin.cancel')}
              </button>
              <button
                type="submit"
                className="ast-btn ast-btn--primary"
                disabled={addSaving}
              >
                {addSaving
                  ? t('assets.admin.saving')
                  : t('assets.admin.saveAndQr')}
              </button>
            </div>
          </form>
      </FormModal>

          {/* Status Donut + Category Breakdown */}
          {summary && (
            <section
              className="ast-card"
              aria-label={t('assets.admin.overviewTitle')}
            >
              <div className="ast-card__head">
                <div>
                  <h2 className="ast-card__title">
                    {t('assets.admin.overviewTitle')}
                  </h2>
                  <p className="ast-muted">
                    {t('assets.admin.overviewSub')}
                  </p>
                </div>
              </div>

              <div className="ast-viz-split">
                <StatusDonutChart summary={summary} />
                <div className="ast-cat-grid">
                  {(summary.by_type || []).map((cat) => {
                    const pBorrowed = cat.total
                      ? Math.round((cat.borrowed / cat.total) * 100)
                      : 0;
                    const pAvail = cat.total
                      ? Math.round((cat.available / cat.total) * 100)
                      : 0;
                    const pRepair = cat.total
                      ? Math.max(0, 100 - pBorrowed - pAvail)
                      : 0;
                    return (
                      <div key={cat.type} className="ast-cat-box">
                        <div className="ast-cat-head">
                          <span className="ast-cat-name">{getTypeLabel(cat.type, t)}</span>
                          <span className="ast-cat-tot">{t("assets.admin.items", { count: cat.total })}</span>
                        </div>
                        <div className="ast-stack-bar">
                          <div
                            className="ast-stack-seg--borrowed"
                            style={{ width: `${pBorrowed}%` }}
                          />
                          <div
                            className="ast-stack-seg--available"
                            style={{ width: `${pAvail}%` }}
                          />
                          <div
                            className="ast-stack-seg--repair"
                            style={{ width: `${pRepair}%` }}
                          />
                        </div>
                        <div className="ast-cat-leg">
                          <span>{t("assets.admin.catInUse", { count: cat.borrowed })}</span>
                          <span>{t("assets.admin.catInStock", { count: cat.available })}</span>
                          {cat.repair > 0 && <span>{t("assets.admin.catRepair", { count: cat.repair })}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Asset Registry Table */}
          <section className="ast-card ast-registry-card" aria-label={t('assets.admin.registryTitle')}>
            <div className="ast-card__head">
              <div className="ast-registry-title">
                <div>
                  <h2 className="ast-card__title">{t('assets.admin.registryTitle')}</h2>
                  <p className="ast-muted">
                    {t('assets.admin.registrySub')}
                  </p>
                </div>
                <button
                  type="button"
                  className="ast-btn ast-btn--secondary"
                  disabled={loading || rows.length === 0}
                  onClick={() => setQrExportOpen(true)}
                >
                  {t('assets.admin.qrExport')}
                </button>
              </div>
              <div className="ast-controls">
                <input
                  id={searchId}
                  type="search"
                  className="ast-input"
                  aria-label={t('assets.admin.searchAria')}
                  placeholder={t('assets.admin.searchPlaceholder')}
                  value={filters.search}
                  onChange={(e) =>
                    updateFilters((p) => ({ ...p, search: e.target.value }))
                  }
                />
                <SelectDropdown
                  id={typeFilterId}
                  className="ast-select"
                  aria-label={t('assets.admin.typeFilterAria')}
                  value={filters.type}
                  onChange={(e) =>
                    updateFilters((p) => ({ ...p, type: e.target.value }))
                  }
                >
                  <option value="ALL">{t('assets.admin.allTypes')}</option>
                  {ASSET_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>
                      {getTypeLabel(type.value, t)}
                    </option>
                  ))}
                </SelectDropdown>
                <SelectDropdown
                  id={statusFilterId}
                  className="ast-select"
                  aria-label={t('assets.admin.statusFilterAria')}
                  value={filters.status}
                  onChange={(e) =>
                    updateFilters((p) => ({ ...p, status: e.target.value }))
                  }
                >
                  <option value="ALL">{t('assets.admin.allStatuses')}</option>
                  {ASSET_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {getStatusMeta(s.value, t).label}
                    </option>
                  ))}
                </SelectDropdown>
                <label className="ast-chk">
                  <input
                    type="checkbox"
                    checked={filters.warrantySoon}
                    onChange={(e) =>
                      updateFilters((p) => ({
                        ...p,
                        warrantySoon: e.target.checked,
                      }))
                    }
                  />
                  <span>{t('assets.admin.warrantyOnly')}</span>
                </label>
                {/* ขอบเขตบริษัท (เฉพาะ Super admin) อยู่แถวเดียวกับหัวข้อทะเบียนทรัพย์สิน ขวาสุดของตัวกรอง */}
                {isSuperAdmin && (
                  <AssetCompanyDropdown
                    id={companyFilterId}
                    ariaLabel={t('assets.admin.companyAria')}
                    value={companyScope}
                    companies={companies}
                    allLabel={t('assets.admin.allCompanies')}
                    onChange={(nextVal) => {
                      setCompanyScope(nextVal);
                      setPage(1);
                    }}
                  />
                )}
              </div>
            </div>

            <DataTable
              columns={columns}
              rows={pagedRows}
              rowKey={(r) => r.id}
              loading={loading}
              emptyMessage={t('assets.admin.empty')}
            />

            {!loading && rows.length > 0 && (
              <div className="ast-pagination" role="navigation" aria-label={t('assets.admin.registryTitle')}>
                <button
                  type="button"
                  className="ast-btn ast-btn--secondary ast-pagination__btn"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('assets.admin.paginationPrev')}
                </button>
                <span className="ast-pagination__info">
                  {t('assets.admin.paginationInfo', { page: currentPage, totalPages })}
                </span>
                <button
                  type="button"
                  className="ast-btn ast-btn--secondary ast-pagination__btn"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {t('assets.admin.paginationNext')}
                </button>
              </div>
            )}
          </section>

      {/* Modal: Edit Asset */}
      {editAsset && editForm && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('assets.admin.editAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditAsset(null);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  {t("assets.admin.editTitle", { code: editAsset.asset_code })}
                </h2>
                <p className="ast-muted">
                  {editAsset.company_name} · {getTypeLabel(editAsset.type, t)}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setEditAsset(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            {editError && <ErrorMessage error={editError} showCode />}

            <form onSubmit={handleEditSubmit} className="ast-page">
              <div className="ast-form-grid ast-form-grid--2">
                <div className="ast-field">
                  <label htmlFor="ast-ed-name">{t('assets.admin.nameLabel')}</label>
                  <input
                    id="ast-ed-name"
                    type="text"
                    className="ast-input"
                    value={editForm.name}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ed-serial">{t('assets.admin.serialLabel')}</label>
                  <input
                    id="ast-ed-serial"
                    type="text"
                    className="ast-input"
                    placeholder={t('assets.admin.serialPlaceholder')}
                    value={editForm.serial_number}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, serial_number: e.target.value }))
                    }
                  />
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ed-status">{t('assets.admin.statusLabel')}</label>
                  <SelectDropdown
                    id="ast-ed-status"
                    className="ast-select"
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, status: e.target.value }))
                    }
                  >
                    {ASSET_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {getStatusMeta(s.value, t).label}
                      </option>
                    ))}
                  </SelectDropdown>
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ed-warranty">{t('assets.admin.colWarranty')}</label>
                  <DateInput
                    id="ast-ed-warranty"
                    value={editForm.warranty_expires_at}
                    onChange={(e) =>
                      setEditForm((p) => ({
                        ...p,
                        warranty_expires_at: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="ast-field ast-field--full">
                  <label htmlFor="ast-ed-cond">{t('assets.admin.conditionLabel')}</label>
                  <input
                    id="ast-ed-cond"
                    type="text"
                    className="ast-input"
                    value={editForm.condition}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, condition: e.target.value }))
                    }
                    required
                  />
                </div>
                {editForm.status === "borrowed" && (
                  <EmployeeHolderPicker
                    idPrefix="ast-ed"
                    employees={employees}
                    companyId={editAsset?.company_id}
                    selectedCode={editForm.holder_employee_code}
                    selectedName={editForm.holder_name}
                    onSelect={({ holder_employee_code, holder_name }) =>
                      setEditForm((p) => ({
                        ...p,
                        holder_employee_code,
                        holder_name,
                      }))
                    }
                    t={t}
                  />
                )}
              </div>

              <div className="ast-form-foot">
                <button
                  type="submit"
                  className="ast-btn ast-btn--primary"
                  disabled={editSaving}
                >
                  {editSaving ? t('assets.admin.saving') : t('assets.admin.saveEdit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: QR Code Preview */}
      {qrAsset && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('assets.admin.qrTitle')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrAsset(null);
          }}
        >
          <div className="ast-modal ast-modal--narrow">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">{t('assets.admin.qrTitle')}</h2>
                <p className="ast-muted">{qrAsset.name}</p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setQrAsset(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>
            <div className="ast-qr-box">
              <AssetQrSvg code={qrAsset.asset_code} label={t("assets.my.qrTitle")} />
              <div className="ast-mono">{qrAsset.asset_code}</div>
              <p className="ast-muted">
                {qrAsset.company_name} ·{" "}
                {qrAsset.holder_name && (
                  <EmployeeAvatar code={qrAsset.holder_employee_code} name={qrAsset.holder_name} size="sm" />
                )}
                {qrAsset.holder_name
                  ? t("assets.admin.holderPart", { name: qrAsset.holder_name })
                  : t("assets.my.inStock")}
                {qrAsset.warranty_expires_at
                  ? t("assets.admin.warrantyPart", { date: formatDate(qrAsset.warranty_expires_at) })
                  : ""}
                {qrAsset.holder_name && <InternTag code={qrAsset.holder_employee_code} />}
              </p>
              <AssetQrDownloadButton asset={qrAsset} />
            </div>
          </div>
        </div>
      )}

      {qrExportOpen && (
        <AssetQrExportModal
          assets={rows}
          onClose={() => setQrExportOpen(false)}
          onExport={(selected) => {
            setQrExportOpen(false);
            setQrPrintAssets(selected);
          }}
        />
      )}
      {qrPrintAssets && <AssetQrPrint assets={qrPrintAssets} onDone={finishQrPrint} />}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t("assets.admin.deleteTitle", { code: deleteTarget?.asset_code || "" })}
        description={t("assets.admin.deleteDesc", { name: deleteTarget?.name || "" })}
        confirmLabel={t("assets.admin.confirmDelete")}
        variant="danger"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

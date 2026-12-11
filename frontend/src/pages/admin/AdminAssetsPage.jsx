import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ASSET_STATUSES,
  ASSET_TYPES,
  MOCK_COMPANIES,
  createAsset,
  listAdminAssets,
  mapAssetError,
  updateAsset,
} from "../../api/assets.js";
import {
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { useAuth } from "../../contexts/authContextValue.js";
import { formatDate } from "../attendanceFormat.js";
import { Toast } from "../attendanceShared.jsx";
import "./assets.css";

function getTypeLabel(type) {
  return ASSET_TYPES.find((t) => t.value === type)?.label || type;
}

function getStatusMeta(status) {
  return (
    ASSET_STATUSES.find((s) => s.value === status) || {
      label: status,
      variant: "neutral",
    }
  );
}

function AssetQrSvg({ code }) {
  const cells = useMemo(() => {
    const str = String(code || "AST");
    const list = [];
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 7; col += 1) {
        const isCorner =
          (row < 2 && col < 2) || (row < 2 && col > 4) || (row > 4 && col < 2);
        const charCode = str.charCodeAt((row * 7 + col) % str.length);
        if (isCorner || (charCode + row * 3 + col * 5) % 2 === 0) {
          list.push({ x: 16 + col * 16, y: 16 + row * 16 });
        }
      }
    }
    return list;
  }, [code]);

  return (
    <svg
      width="148"
      height="148"
      viewBox="0 0 144 144"
      className="ast-qr-svg"
      role="img"
      aria-label={`QR Code ทรัพย์สิน ${code}`}
    >
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width="12"
          height="12"
          rx="2"
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

function StatusDonutChart({ summary }) {
  const total = summary?.total || 0;
  const radius = 46;
  const cx = 62;
  const cy = 62;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(
    () => [
      {
        key: "borrowed",
        label: "ถูกยืมอยู่",
        value: summary?.borrowed || 0,
        stroke: "var(--color-secondary-2)",
        dotClass: "ast-dot--borrowed",
      },
      {
        key: "available",
        label: "พร้อมใช้ในคลัง",
        value: summary?.available || 0,
        stroke: "var(--color-success)",
        dotClass: "ast-dot--available",
      },
      {
        key: "repair",
        label: "ส่งซ่อม",
        value: summary?.repair || 0,
        stroke: "var(--color-warning)",
        dotClass: "ast-dot--repair",
      },
      {
        key: "retired",
        label: "ปลดระวาง",
        value: summary?.retired || 0,
        stroke: "var(--text-muted)",
        dotClass: "ast-dot--retired",
      },
    ],
    [summary],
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
          aria-label={`สัดส่วนทรัพย์สินรวม ${total} ชิ้น`}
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
              <title>{`${arc.label}: ${arc.value} ชิ้น (${arc.pct}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className="ast-donut-center">
          <div className="ast-donut-big">{total}</div>
          <div className="ast-donut-cap">ชิ้นทั้งหมด</div>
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

const EMPTY_ADD_FORM = {
  asset_code: "",
  company_id: "1",
  type: "laptop",
  name: "",
  status: "available",
  holder_employee_code: "",
  holder_name: "",
  warranty_expires_at: "",
  condition: "ของใหม่ (100%)",
};

export default function AdminAssetsPage() {
  const { user, role } = useAuth();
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
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Inline Add Form
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState(EMPTY_ADD_FORM);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState(null);

  // Edit & QR Modals
  const [editAsset, setEditAsset] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState(null);
  const [qrAsset, setQrAsset] = useState(null);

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
      setSummary(res?.meta?.summary || null);
    } catch (err) {
      setError(mapAssetError(err));
    } finally {
      setLoading(false);
    }
  }, [canManage, effectiveCompanyId, filters]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAssets();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssets]);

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

  function openAddInline() {
    setAddError(null);
    setAddForm({
      ...EMPTY_ADD_FORM,
      company_id: String(effectiveCompanyId || 1),
    });
    setIsAddOpen(true);
  }

  async function handleAddSubmit(e) {
    e.preventDefault();
    setAddError(null);
    setAddSaving(true);
    try {
      const res = await createAsset({
        asset_code: addForm.asset_code.trim() || undefined,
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
        message: res?.message || "เพิ่มทรัพย์สินเรียบร้อยแล้ว",
      });
      setIsAddOpen(false);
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
        message: res?.message || "อัปเดตข้อมูลทรัพย์สินเรียบร้อยแล้ว",
      });
      setEditAsset(null);
      await loadAssets();
    } catch (err) {
      setEditError(mapAssetError(err));
    } finally {
      setEditSaving(false);
    }
  }

  const columns = useMemo(
    () => [
      {
        key: "asset_code",
        label: "รหัสทรัพย์สิน",
        render: (r) => <span className="ast-mono">{r.asset_code}</span>,
      },
      {
        key: "name",
        label: "ชื่อทรัพย์สิน / ประเภท",
        render: (r) => (
          <div>
            <strong>{r.name}</strong>
            <div className="ast-muted">{getTypeLabel(r.type)}</div>
          </div>
        ),
      },
      {
        key: "company_name",
        label: "บริษัท",
        render: (r) => r.company_name || "-",
      },
      {
        key: "status",
        label: "สถานะ",
        render: (r) => {
          const st = getStatusMeta(r.status);
          return <StatusBadge variant={st.variant} label={st.label} />;
        },
      },
      {
        key: "holder",
        label: "ผู้ถือครองปัจจุบัน",
        render: (r) =>
          r.holder_name ? (
            <strong>
              {r.holder_employee_code ? `${r.holder_employee_code} ` : ""}
              {r.holder_name}
            </strong>
          ) : (
            <span className="ast-muted">อยู่คลังบริษัท (ว่าง)</span>
          ),
      },
      {
        key: "condition",
        label: "สภาพ",
        render: (r) => r.condition || "-",
      },
      {
        key: "warranty_expires_at",
        label: "วันหมดประกัน",
        render: (r) => (
          <div>
            <span>
              {r.warranty_expires_at ? formatDate(r.warranty_expires_at) : "-"}
            </span>
            {r.warranty_expiring_soon && (
              <div>
                <StatusBadge variant="danger" label="ใกล้หมดประกัน" />
              </div>
            )}
          </div>
        ),
      },
      {
        key: "actions",
        label: "จัดการ",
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
              แก้ไข
            </button>
          </div>
        ),
      },
    ],
    [],
  );

  if (!canManage) {
    return (
      <div className="ast-page">
        <section className="ast-card">
          <StatusBadge
            variant="danger"
            label="ไม่มีสิทธิ์เข้าถึงหน้าทะเบียนทรัพย์สินบริษัท"
          />
          <h2 className="ast-card__title">
            จำกัดเฉพาะ HR, Admin และ Super admin (CEO)
          </h2>
          <p className="ast-muted">
            ท่านสามารถดูอุปกรณ์ที่ถือครองและยื่นคำขอยืม คืน
            หรือเปลี่ยนได้ที่หน้า ทรัพย์สินของฉัน
          </p>
          <div>
            <Link to="/my-assets" className="ast-btn ast-btn--primary">
              ไปที่หน้าทรัพย์สินของฉัน
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const kpiItems = [
    {
      key: "ALL",
      label: "ทรัพย์สินทั้งหมด",
      value: summary?.total ?? 0,
      sub: "คลิกเพื่อดูทั้งหมด",
      tone: "",
    },
    {
      key: "available",
      label: "พร้อมใช้งาน (คลัง)",
      value: summary?.available ?? 0,
      sub: "อยู่คลังพร้อมจ่าย",
      tone: "ast-kpi__val--success",
    },
    {
      key: "borrowed",
      label: "ถูกยืมใช้งานอยู่",
      value: summary?.borrowed ?? 0,
      sub: "มีพนักงานถือครอง",
      tone: "ast-kpi__val--info",
    },
    {
      key: "repair",
      label: "กำลังส่งซ่อม",
      value: summary?.repair ?? 0,
      sub: "งดให้ยืมชั่วคราว",
      tone: "ast-kpi__val--warning",
    },
    {
      key: "retired",
      label: "ปลดระวาง",
      value: summary?.retired ?? 0,
      sub: "เก็บประวัติย้อนหลัง",
      tone: "ast-kpi__val--muted",
    },
  ];

  return (
    <div className="ast-page">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="ast-header">
        <div className="ast-header__actions">
          {isSuperAdmin && (
            <select
              id={companyFilterId}
              className="ast-select"
              aria-label="เลือกบริษัท"
              value={companyScope}
              onChange={(e) => setCompanyScope(e.target.value)}
            >
              <option value="ALL">รวมทั้ง 2 บริษัท</option>
              {MOCK_COMPANIES.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {!isAddOpen && (
            <button
              type="button"
              className="ast-btn ast-btn--primary"
              onClick={openAddInline}
            >
              + เพิ่มทรัพย์สิน
            </button>
          )}
        </div>
      </header>

      {error && <ErrorMessage error={error} showCode onRetry={loadAssets} />}

      {/* Summary Alert Banner */}
      {summary && (
        <div className="ast-alert-banner" role="status">
          <div>
            <strong>สรุปสิ่งที่ต้องติดตาม:</strong> มีทรัพย์สินใกล้หมดประกัน{" "}
            {summary.warranty_expiring_soon} ชิ้น · อยู่ระหว่างส่งซ่อม{" "}
            {summary.repair} ชิ้น · มีคำขอทรัพย์สินรออนุมัติ{" "}
            {summary.pending_requests} รายการ
          </div>
          <Link to="/admin/approvals" className="ast-btn ast-btn--secondary">
            ไปหน้าอนุมัติคำขอทรัพย์สิน →
          </Link>
        </div>
      )}

      {/* 5 Interactive KPI Cards */}
      <section className="ast-kpi-grid" aria-label="สรุปจำนวนทรัพย์สินตามสถานะ">
        {kpiItems.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`ast-kpi ${filters.status === item.key ? "ast-kpi--active" : ""}`}
            onClick={() =>
              setFilters((prev) => ({ ...prev, status: item.key }))
            }
          >
            <span className="ast-kpi__label">{item.label}</span>
            <span className={`ast-kpi__val ${item.tone}`}>
              {item.value} ชิ้น
            </span>
            <span className="ast-kpi__sub">{item.sub}</span>
          </button>
        ))}
      </section>

      {/* Inline Add Asset Form */}
      {isAddOpen ? (
        <section className="ast-card" aria-label="เพิ่มทรัพย์สินใหม่">
          <div className="ast-card__head">
            <div>
              <h2 className="ast-card__title">
                เพิ่มทรัพย์สินใหม่เข้าทะเบียนบริษัท
              </h2>
              <p className="ast-muted">
                หากเว้นว่างรหัสทรัพย์สิน ระบบจะสร้างรหัสและ QR Code ให้อัตโนมัติ
              </p>
            </div>
            <button
              type="button"
              className="ast-btn ast-btn--secondary"
              onClick={() => setIsAddOpen(false)}
            >
              ← กลับไปตารางทะเบียนทรัพย์สิน
            </button>
          </div>

          {addError && <ErrorMessage error={addError} showCode />}

          <form onSubmit={handleAddSubmit} className="ast-page">
            <div className="ast-form-grid">
              <div className="ast-field">
                <label htmlFor="ast-add-code">
                  รหัสทรัพย์สิน (เว้นว่าง = สร้างอัตโนมัติ)
                </label>
                <input
                  id="ast-add-code"
                  type="text"
                  className="ast-input"
                  placeholder="เช่น AST-4010"
                  value={addForm.asset_code}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, asset_code: e.target.value }))
                  }
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-company">
                  บริษัทเจ้าของทรัพย์สิน *
                </label>
                <select
                  id="ast-add-company"
                  className="ast-select"
                  disabled={!isSuperAdmin}
                  value={addForm.company_id}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, company_id: e.target.value }))
                  }
                >
                  {MOCK_COMPANIES.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-type">ประเภทอุปกรณ์ *</label>
                <select
                  id="ast-add-type"
                  className="ast-select"
                  value={addForm.type}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, type: e.target.value }))
                  }
                >
                  {ASSET_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ast-field ast-field--full">
                <label htmlFor="ast-add-name">ชื่อ / รุ่นทรัพย์สิน *</label>
                <input
                  id="ast-add-name"
                  type="text"
                  className="ast-input"
                  placeholder='เช่น MacBook Pro 14" M4 (16GB / 512GB)'
                  value={addForm.name}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, name: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-status">สถานะเริ่มต้น *</label>
                <select
                  id="ast-add-status"
                  className="ast-select"
                  value={addForm.status}
                  onChange={(e) =>
                    setAddForm((p) => ({ ...p, status: e.target.value }))
                  }
                >
                  <option value="available">พร้อมใช้งาน (คลัง)</option>
                  <option value="borrowed">ถูกยืมอยู่</option>
                  <option value="repair">ส่งซ่อม</option>
                </select>
              </div>

              <div className="ast-field">
                <label htmlFor="ast-add-warranty">วันหมดประกัน</label>
                <input
                  id="ast-add-warranty"
                  type="date"
                  className="ast-input"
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
                <label htmlFor="ast-add-cond">สภาพอุปกรณ์ *</label>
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
                  <div className="ast-field">
                    <label htmlFor="ast-add-holder-code">
                      รหัสพนักงานผู้ถือครอง
                    </label>
                    <input
                      id="ast-add-holder-code"
                      type="text"
                      className="ast-input"
                      placeholder="เช่น YES218"
                      value={addForm.holder_employee_code}
                      onChange={(e) =>
                        setAddForm((p) => ({
                          ...p,
                          holder_employee_code: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="ast-field">
                    <label htmlFor="ast-add-holder-name">
                      ชื่อพนักงานผู้ถือครอง
                    </label>
                    <input
                      id="ast-add-holder-name"
                      type="text"
                      className="ast-input"
                      placeholder="เช่น สมชาย ตัวอย่าง"
                      value={addForm.holder_name}
                      onChange={(e) =>
                        setAddForm((p) => ({
                          ...p,
                          holder_name: e.target.value,
                        }))
                      }
                    />
                  </div>
                </>
              )}
            </div>

            <div className="ast-form-foot">
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setIsAddOpen(false)}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="ast-btn ast-btn--primary"
                disabled={addSaving}
              >
                {addSaving
                  ? "กำลังบันทึก..."
                  : "บันทึกทรัพย์สินและสร้าง QR Code"}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          {/* Status Donut + Category Breakdown */}
          {summary && (
            <section
              className="ast-card"
              aria-label="ภาพรวมทรัพย์สินตามสถานะและหมวดหมู่"
            >
              <div className="ast-card__head">
                <div>
                  <h2 className="ast-card__title">
                    ภาพรวมทรัพย์สินตามสถานะและหมวดหมู่
                  </h2>
                  <p className="ast-muted">
                    สัดส่วนคลังรวมและแยกตามประเภทอุปกรณ์ที่ยังใช้งานอยู่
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
                          <span className="ast-cat-name">{cat.label}</span>
                          <span className="ast-cat-tot">{cat.total} ชิ้น</span>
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
                          <span>ใช้งาน {cat.borrowed}</span>
                          <span>· คลัง {cat.available}</span>
                          {cat.repair > 0 && <span>· ซ่อม {cat.repair}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Asset Registry Table */}
          <section className="ast-card" aria-label="ทะเบียนทรัพย์สินทั้งหมด">
            <div className="ast-card__head">
              <div>
                <h2 className="ast-card__title">ทะเบียนทรัพย์สินทั้งหมด</h2>
                <p className="ast-muted">
                  คลิกการ์ดด้านบนหรือใช้ตัวกรองเพื่อค้นหารายการที่ต้องการ
                </p>
              </div>
              <div className="ast-controls">
                <input
                  id={searchId}
                  type="search"
                  className="ast-input"
                  aria-label="ค้นหารหัส ชื่อ หรือผู้ถือครอง"
                  placeholder="ค้นหารหัส AST-xxxx ชื่อ หรือผู้ถือครอง..."
                  value={filters.search}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, search: e.target.value }))
                  }
                />
                <select
                  id={typeFilterId}
                  className="ast-select"
                  aria-label="กรองตามประเภท"
                  value={filters.type}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, type: e.target.value }))
                  }
                >
                  <option value="ALL">ทุกประเภทอุปกรณ์</option>
                  {ASSET_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <select
                  id={statusFilterId}
                  className="ast-select"
                  aria-label="กรองตามสถานะ"
                  value={filters.status}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, status: e.target.value }))
                  }
                >
                  <option value="ALL">ทุกสถานะ</option>
                  {ASSET_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <label className="ast-chk">
                  <input
                    type="checkbox"
                    checked={filters.warrantySoon}
                    onChange={(e) =>
                      setFilters((p) => ({
                        ...p,
                        warrantySoon: e.target.checked,
                      }))
                    }
                  />
                  <span>เฉพาะใกล้หมดประกัน</span>
                </label>
              </div>
            </div>

            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              loading={loading}
              emptyMessage="ไม่พบรายการทรัพย์สินที่ตรงตามเงื่อนไข"
            />
          </section>
        </>
      )}

      {/* Modal: Edit Asset */}
      {editAsset && editForm && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="แก้ไขข้อมูลทรัพย์สิน"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditAsset(null);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  แก้ไขทรัพย์สิน ({editAsset.asset_code})
                </h2>
                <p className="ast-muted">
                  {editAsset.company_name} · {getTypeLabel(editAsset.type)}
                </p>
              </div>
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setEditAsset(null)}
              >
                ปิด
              </button>
            </div>

            {editError && <ErrorMessage error={editError} showCode />}

            <form onSubmit={handleEditSubmit} className="ast-page">
              <div className="ast-form-grid ast-form-grid--2">
                <div className="ast-field ast-field--full">
                  <label htmlFor="ast-ed-name">ชื่อ / รุ่นทรัพย์สิน *</label>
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
                  <label htmlFor="ast-ed-status">สถานะทรัพย์สิน *</label>
                  <select
                    id="ast-ed-status"
                    className="ast-select"
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, status: e.target.value }))
                    }
                  >
                    {ASSET_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ast-field">
                  <label htmlFor="ast-ed-warranty">วันหมดประกัน</label>
                  <input
                    id="ast-ed-warranty"
                    type="date"
                    className="ast-input"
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
                  <label htmlFor="ast-ed-cond">สภาพอุปกรณ์ *</label>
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
                  <>
                    <div className="ast-field">
                      <label htmlFor="ast-ed-hcode">
                        รหัสพนักงานผู้ถือครอง
                      </label>
                      <input
                        id="ast-ed-hcode"
                        type="text"
                        className="ast-input"
                        value={editForm.holder_employee_code}
                        onChange={(e) =>
                          setEditForm((p) => ({
                            ...p,
                            holder_employee_code: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="ast-field">
                      <label htmlFor="ast-ed-hname">ชื่อผู้ถือครอง</label>
                      <input
                        id="ast-ed-hname"
                        type="text"
                        className="ast-input"
                        value={editForm.holder_name}
                        onChange={(e) =>
                          setEditForm((p) => ({
                            ...p,
                            holder_name: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="ast-form-foot">
                <button
                  type="button"
                  className="ast-btn ast-btn--secondary"
                  onClick={() => setEditAsset(null)}
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="ast-btn ast-btn--primary"
                  disabled={editSaving}
                >
                  {editSaving ? "กำลังบันทึก..." : "บันทึกการแก้ไข"}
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
          aria-label="QR Code ทรัพย์สิน"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrAsset(null);
          }}
        >
          <div className="ast-modal ast-modal--narrow">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">QR Code ทรัพย์สิน</h2>
                <p className="ast-muted">{qrAsset.name}</p>
              </div>
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setQrAsset(null)}
              >
                ปิด
              </button>
            </div>
            <div className="ast-qr-box">
              <AssetQrSvg code={qrAsset.asset_code} />
              <div className="ast-mono">{qrAsset.asset_code}</div>
              <p className="ast-muted">
                {qrAsset.company_name} ·{" "}
                {qrAsset.holder_name
                  ? `ผู้ถือครอง: ${qrAsset.holder_name}`
                  : "อยู่คลังบริษัท"}
                {qrAsset.warranty_expires_at
                  ? ` · ประกัน: ${formatDate(qrAsset.warranty_expires_at)}`
                  : ""}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

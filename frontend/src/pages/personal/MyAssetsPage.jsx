import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  ASSET_REQUEST_TYPES,
  ASSET_STATUSES,
  ASSET_TYPES,
  createAssetRequest,
  listAvailableAssets,
  listMyAssetRequests,
  listMyAssets,
  mapAssetError,
  scanAssetByCode,
} from "../../api/assets.js";
import {
  DataTable,
  ErrorMessage,
  StatusBadge,
} from "../../components/common/index.js";
import { useAuth } from "../../contexts/authContextValue.js";
import { formatDate } from "../attendanceFormat.js";
import { Toast } from "../attendanceShared.jsx";
import "../admin/assets.css";

const REQ_STATUS_MAP = {
  pending: { label: "รออนุมัติ", variant: "warning" },
  approved: { label: "อนุมัติแล้ว", variant: "success" },
  rejected: { label: "ไม่อนุมัติ", variant: "danger" },
};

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
      width="144"
      height="144"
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

export default function MyAssetsPage() {
  const { user } = useAuth();
  const scanInputId = useId();
  const assetSelectId = useId();
  const replaceSelectId = useId();
  const reasonInputId = useId();

  const [myAssets, setMyAssets] = useState([]);
  const [availableAssets, setAvailableAssets] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  // Modals
  const [qrAsset, setQrAsset] = useState(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState(null);
  const [scanError, setScanError] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);

  const [reqModal, setReqModal] = useState(null); // { type: 'borrow'|'return'|'replace', asset?: object }
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [replacementAssetId, setReplacementAssetId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  const actor = useMemo(
    () => ({
      employee_code: user?.employee_code || "YES218",
      name: user?.name || "สมชาย ตัวอย่าง",
      company_id: user?.company_id || 1,
      team_name: user?.team_name || "ทีม Dev",
    }),
    [user],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, availRes, reqRes] = await Promise.all([
        listMyAssets({ actorEmployeeCode: actor.employee_code }),
        listAvailableAssets({ company_id: actor.company_id }),
        listMyAssetRequests({ actorEmployeeCode: actor.employee_code }),
      ]);
      setMyAssets(myRes?.data || []);
      setAvailableAssets(availRes?.data || []);
      setMyRequests(reqRes?.data || []);
    } catch (err) {
      setError(mapAssetError(err));
    } finally {
      setLoading(false);
    }
  }, [actor]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  useEffect(() => {
    if (!qrAsset && !scanOpen && !reqModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setQrAsset(null);
        setScanOpen(false);
        setReqModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrAsset, scanOpen, reqModal]);

  function openBorrowModal(preselectAssetId = "") {
    setFormError(null);
    setReason("");
    setReplacementAssetId("");
    setSelectedAssetId(
      preselectAssetId
        ? String(preselectAssetId)
        : availableAssets[0]
          ? String(availableAssets[0].id)
          : "",
    );
    setReqModal({ type: "borrow" });
  }

  function openReturnOrReplaceModal(type, asset) {
    setFormError(null);
    setReason("");
    setSelectedAssetId(String(asset.id));
    setReplacementAssetId("");
    setReqModal({ type, asset });
  }

  async function handleScanSubmit(e) {
    e.preventDefault();
    setScanError(null);
    setScanResult(null);
    setScanLoading(true);
    try {
      const res = await scanAssetByCode(scanCode);
      setScanResult(res?.data || null);
    } catch (err) {
      setScanError(mapAssetError(err));
    } finally {
      setScanLoading(false);
    }
  }

  async function handleRequestSubmit(e) {
    e.preventDefault();
    if (!reqModal) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await createAssetRequest({
        type: reqModal.type,
        asset_id: Number(selectedAssetId),
        replacement_asset_id:
          reqModal.type === "replace" && replacementAssetId
            ? Number(replacementAssetId)
            : null,
        reason,
        actor,
      });
      setToast({
        type: "success",
        message: res?.message || "ยื่นคำขอทรัพย์สินเรียบร้อยแล้ว",
      });
      setReqModal(null);
      await loadAll();
    } catch (err) {
      setFormError(mapAssetError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const myAssetColumns = useMemo(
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
        key: "condition",
        label: "สภาพ",
        render: (r) => r.condition || "-",
      },
      {
        key: "assigned_at",
        label: "วันที่รับมอบ",
        render: (r) => (r.assigned_at ? formatDate(r.assigned_at) : "-"),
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
              onClick={() => openReturnOrReplaceModal("return", r)}
            >
              ขอคืน
            </button>
            <button
              type="button"
              className="ast-btn ast-btn--primary"
              onClick={() => openReturnOrReplaceModal("replace", r)}
            >
              ขอเปลี่ยน
            </button>
          </div>
        ),
      },
    ],
    [],
  );

  const requestColumns = useMemo(
    () => [
      {
        key: "request_code",
        label: "รหัสคำขอ",
        render: (r) => <span className="ast-mono">{r.request_code}</span>,
      },
      {
        key: "type",
        label: "ประเภทคำขอ",
        render: (r) => (
          <StatusBadge
            variant={
              r.type === "borrow"
                ? "info"
                : r.type === "replace"
                  ? "warning"
                  : "neutral"
            }
            showDot={false}
            label={ASSET_REQUEST_TYPES[r.type] || r.type}
          />
        ),
      },
      {
        key: "asset",
        label: "ทรัพย์สิน",
        render: (r) => (
          <div>
            <strong className="ast-mono">{r.asset_code}</strong> ·{" "}
            {r.asset_name}
            {r.replacement_asset_code && (
              <div className="ast-muted">
                ขอเปลี่ยนเป็น: {r.replacement_asset_code} ·{" "}
                {r.replacement_asset_name}
              </div>
            )}
          </div>
        ),
      },
      {
        key: "reason",
        label: "เหตุผล",
        render: (r) => r.reason,
      },
      {
        key: "status",
        label: "สถานะ",
        render: (r) => {
          const st = REQ_STATUS_MAP[r.status] || {
            label: r.status,
            variant: "neutral",
          };
          return <StatusBadge variant={st.variant} label={st.label} />;
        },
      },
    ],
    [],
  );

  return (
    <div className="ast-page">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <header className="ast-header">
        <div className="ast-header__actions">
          <button
            type="button"
            className="ast-btn ast-btn--secondary"
            onClick={() => {
              setScanCode("");
              setScanResult(null);
              setScanError(null);
              setScanOpen(true);
            }}
          >
            สแกน / ค้นหา QR
          </button>
          <button
            type="button"
            className="ast-btn ast-btn--primary"
            onClick={() => openBorrowModal()}
          >
            + ขอยืมทรัพย์สิน
          </button>
        </div>
      </header>

      {error && <ErrorMessage error={error} showCode onRetry={loadAll} />}

      {/* 1. ทรัพย์สินที่ฉันถือครอง */}
      <section className="ast-card" aria-label="ทรัพย์สินที่ฉันถือครอง">
        <div className="ast-card__head">
          <div>
            <h2 className="ast-card__title">
              ทรัพย์สินที่ฉันถือครอง ({myAssets.length} ชิ้น)
            </h2>
            <p className="ast-muted">
              สามารถกดขอคืนหรือขอเปลี่ยนได้จากรายการที่ถือครองโดยตรง
            </p>
          </div>
        </div>
        <DataTable
          columns={myAssetColumns}
          rows={myAssets}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage="ท่านยังไม่ได้ถือครองทรัพย์สินของบริษัท"
        />
      </section>

      {/* 2. ติดตามสถานะคำขอของตนเอง */}
      <section className="ast-card" aria-label="คำขอทรัพย์สินของฉัน">
        <div className="ast-card__head">
          <div>
            <h2 className="ast-card__title">คำขอทรัพย์สินของฉัน</h2>
            <p className="ast-muted">
              ติดตามสถานะคำขอยืม ขอคืน และขอเปลี่ยนที่ส่งไปยัง HR / Admin / SA
            </p>
          </div>
        </div>
        <DataTable
          columns={requestColumns}
          rows={myRequests}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage="ยังไม่มีประวัติการยื่นคำขอทรัพย์สิน"
        />
      </section>

      {/* Modal: สแกน / ค้นหา QR */}
      {scanOpen && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="สแกนหรือค้นหารหัสทรัพย์สิน"
          onClick={(e) => {
            if (e.target === e.currentTarget) setScanOpen(false);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  สแกน / ค้นหาทรัพย์สินด้วยรหัส QR
                </h2>
                <p className="ast-muted">
                  กรอกรหัสทรัพย์สิน เช่น AST-1089
                  เพื่อดูสภาพและผู้ถือครองปัจจุบัน
                </p>
              </div>
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setScanOpen(false)}
              >
                ปิด
              </button>
            </div>

            <form onSubmit={handleScanSubmit} className="ast-controls">
              <input
                id={scanInputId}
                type="text"
                className="ast-input"
                style={{ flex: "1 1 220px" }}
                placeholder="กรอกรหัสทรัพย์สิน เช่น AST-1089"
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
              />
              <button
                type="submit"
                className="ast-btn ast-btn--primary"
                disabled={scanLoading}
              >
                {scanLoading ? "กำลังค้นหา..." : "ตรวจสอบ"}
              </button>
            </form>

            {scanError && <ErrorMessage error={scanError} showCode />}

            {scanResult && (
              <div className="ast-scan-result">
                <div className="ast-card__head">
                  <strong className="ast-mono">{scanResult.asset_code}</strong>
                  <StatusBadge
                    variant={getStatusMeta(scanResult.status).variant}
                    label={getStatusMeta(scanResult.status).label}
                  />
                </div>
                <div className="ast-kv-grid">
                  <div>
                    <div className="ast-kv-label">ชื่อทรัพย์สิน</div>
                    <div className="ast-kv-val">{scanResult.name}</div>
                  </div>
                  <div>
                    <div className="ast-kv-label">ประเภท</div>
                    <div className="ast-kv-val">
                      {getTypeLabel(scanResult.type)}
                    </div>
                  </div>
                  <div>
                    <div className="ast-kv-label">สภาพปัจจุบัน</div>
                    <div className="ast-kv-val">{scanResult.condition}</div>
                  </div>
                  <div>
                    <div className="ast-kv-label">ผู้ถือครองปัจจุบัน</div>
                    <div className="ast-kv-val">
                      {scanResult.holder_name
                        ? `${scanResult.holder_employee_code || ""} ${scanResult.holder_name}`
                        : "อยู่คลังบริษัท (ว่าง)"}
                    </div>
                  </div>
                </div>
                {scanResult.status === "available" && (
                  <div className="ast-form-foot">
                    <button
                      type="button"
                      className="ast-btn ast-btn--primary"
                      onClick={() => {
                        const id = scanResult.id;
                        setScanOpen(false);
                        openBorrowModal(id);
                      }}
                    >
                      ยื่นขอยืมรายการนี้
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: ยื่นคำขอยืม / ขอคืน / ขอเปลี่ยน */}
      {reqModal && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="ยื่นคำขอทรัพย์สิน"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReqModal(null);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  ยื่นคำขอ{ASSET_REQUEST_TYPES[reqModal.type]}ทรัพย์สิน
                </h2>
                <p className="ast-muted">
                  คำขอจะถูกส่งไปยัง HR / Admin / Super admin เพื่อพิจารณาอนุมัติ
                </p>
              </div>
              <button
                type="button"
                className="ast-btn ast-btn--secondary"
                onClick={() => setReqModal(null)}
              >
                ปิด
              </button>
            </div>

            {formError && <ErrorMessage error={formError} showCode />}

            <form onSubmit={handleRequestSubmit} className="ast-page">
              {reqModal.type === "borrow" ? (
                <div className="ast-field">
                  <label htmlFor={assetSelectId}>
                    เลือกทรัพย์สินที่ว่างในคลัง *
                  </label>
                  <select
                    id={assetSelectId}
                    className="ast-select"
                    value={selectedAssetId}
                    onChange={(e) => setSelectedAssetId(e.target.value)}
                    required
                  >
                    {availableAssets.length === 0 && (
                      <option value="">ไม่มีทรัพย์สินว่างในคลัง</option>
                    )}
                    {availableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} — {a.name} ({getTypeLabel(a.type)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="ast-scan-result">
                  <div className="ast-kv-label">ทรัพย์สินที่ดำเนินการ</div>
                  <div className="ast-kv-val">
                    <span className="ast-mono">
                      {reqModal.asset?.asset_code}
                    </span>{" "}
                    · {reqModal.asset?.name}
                  </div>
                  <div className="ast-muted">
                    สภาพเดิม: {reqModal.asset?.condition}
                  </div>
                </div>
              )}

              {reqModal.type === "replace" && (
                <div className="ast-field">
                  <label htmlFor={replaceSelectId}>
                    เลือกทรัพย์สินชิ้นใหม่ที่ต้องการ (ไม่บังคับ —
                    ผู้อนุมัติสามารถเลือกจ่ายแทนได้)
                  </label>
                  <select
                    id={replaceSelectId}
                    className="ast-select"
                    value={replacementAssetId}
                    onChange={(e) => setReplacementAssetId(e.target.value)}
                  >
                    <option value="">
                      ให้ผู้อนุมัติเลือกจากคลังพร้อมใช้งาน
                    </option>
                    {availableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} — {a.name} ({getTypeLabel(a.type)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="ast-field">
                <label htmlFor={reasonInputId}>เหตุผล / อาการที่พบ *</label>
                <textarea
                  id={reasonInputId}
                  className="ast-textarea"
                  placeholder="ระบุเหตุผลการยืม คืน หรืออาการชำรุดที่ต้องการเปลี่ยน..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
              </div>

              <div className="ast-form-foot">
                <button
                  type="button"
                  className="ast-btn ast-btn--secondary"
                  onClick={() => setReqModal(null)}
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="ast-btn ast-btn--primary"
                  disabled={submitting || !selectedAssetId}
                >
                  {submitting ? "กำลังส่งคำขอ..." : "ยืนยันส่งคำขอ"}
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
                {qrAsset.company_name} · ผู้ถือครอง:{" "}
                {qrAsset.holder_name || "อยู่คลังบริษัท"}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

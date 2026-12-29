import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ASSET_REQUEST_TYPES,
  ASSET_STATUSES,
  ASSET_TYPES,
  cancelAssetRequest,
  createAssetRequest,
  listAvailableAssets,
  listMyAssetRequests,
  listMyAssets,
  mapAssetError,
  scanAssetByCode,
} from "../../api/assets.js";
import {
  ConfirmDialog,
  DataTable,
  EmployeeAvatar,
  InternTag,
  ErrorMessage,
  StatusBadge,
  SelectDropdown,
} from "../../components/common/index.js";
import { AssetQrDownloadButton, AssetQrSvg } from "../../components/assets/AssetQrCode.jsx";
import AssetQrScanner from "../../components/assets/AssetQrScanner.jsx";
import { useAuth } from "../../contexts/authContextValue.js";
import { useLang } from "../../contexts/languageContextValue.js";
import useBodyScrollLock from "../../hooks/useBodyScrollLock.js";
import useScrollToHash from "../../hooks/useScrollToHash.js";
import { parseAssetScan } from "../../utils/assetQr.js";
import { formatDate } from "../attendanceFormat.js";
import { Toast } from "../attendanceShared.jsx";
import "../admin/assets.css";
// บรรทัดความเห็นผู้พิจารณา (lq-ceo-comment-note) ใช้ร่วมกับหน้าใบลา
import "../../components/leave/leave-quota.css";

// ชื่อสถานะคำขอ ประเภท และสถานะทรัพย์สินอ่านจาก i18n (assets.reqStatus / types / statuses)
const REQ_STATUS_VARIANTS = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
};

function getTypeLabel(type, t) {
  return ASSET_TYPES.some((x) => x.value === type) ? t(`assets.types.${type}`) : type;
}

function getStatusMeta(status, t) {
  const found = ASSET_STATUSES.find((s) => s.value === status);
  return found
    ? { variant: found.variant, label: t(`assets.statuses.${status}`) }
    : { label: status, variant: "neutral" };
}

export default function MyAssetsPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const [searchParams, setSearchParams] = useSearchParams();
  const scanInputId = useId();
  const assetSelectId = useId();
  const replaceSelectId = useId();
  const reasonInputId = useId();

  const [myAssets, setMyAssets] = useState([]);
  const [availableAssets, setAvailableAssets] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  useScrollToHash(!loading);

  // Modals
  const [qrAsset, setQrAsset] = useState(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState(null);
  const [scanError, setScanError] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);

  const [reqModal, setReqModal] = useState(null); // { type: 'borrow'|'return'|'replace', asset?: object }
  useBodyScrollLock(Boolean(qrAsset || scanOpen || reqModal));
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [replacementAssetId, setReplacementAssetId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  const actor = useMemo(
    () => ({
      employee_code: user?.employee_code || "YES218",
      name: user?.name || t('assets.my.mockName'),
      company_id: user?.company_id || 1,
      team_name: user?.team_name || t('assets.my.mockTeam'),
    }),
    [user, t],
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

  // เปิดจากผลสแกน: ส่งทรัพย์สินชิ้นนั้นมาด้วย เพราะรายการว่างอาจยังโหลดไม่เสร็จ
  function openBorrowModal(scanned = null) {
    const initial = scanned || availableAssets[0];
    setFormError(null);
    setReason("");
    setReplacementAssetId("");
    setSelectedAssetId(initial ? String(initial.id) : "");
    setReqModal({ type: "borrow", asset: scanned });
  }

  function openReturnOrReplaceModal(type, asset) {
    setFormError(null);
    setReason("");
    setSelectedAssetId(String(asset.id));
    setReplacementAssetId("");
    setReqModal({ type, asset });
  }

  // ค้นจากข้อความเดียวกันทุกทาง: กล้อง รูป QR ลิงก์ที่กล้องมือถือเปิด และรหัสที่พิมพ์เอง
  const lookupAsset = useCallback(
    async (text) => {
      const code = parseAssetScan(text);
      setScanError(null);
      setScanResult(null);
      if (!code) {
        setScanError({ message: t("assets.my.scanNotAsset") });
        return;
      }
      setScanCode(code);
      setScanLoading(true);
      try {
        const res = await scanAssetByCode(code);
        setScanResult(res?.data || null);
      } catch (err) {
        setScanError(mapAssetError(err));
      } finally {
        setScanLoading(false);
      }
    },
    [t],
  );

  // กล้องมือถือสแกน QR แล้วเปิด /my-assets?asset=<รหัส> · ลบ parameter ทิ้งเพื่อไม่ให้เปิดซ้ำตอนรีเฟรช
  const linkedAsset = searchParams.get("asset");
  useEffect(() => {
    if (!linkedAsset) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setScanOpen(true);
      lookupAsset(linkedAsset);
      setSearchParams(
        (prev) => {
          prev.delete("asset");
          return prev;
        },
        { replace: true },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [linkedAsset, lookupAsset, setSearchParams]);

  const borrowOptions =
    reqModal?.asset && !availableAssets.some((a) => a.id === reqModal.asset.id)
      ? [reqModal.asset, ...availableAssets]
      : availableAssets;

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
        message: res?.message || t('assets.my.submittedFallback'),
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
        label: t('assets.my.colCode'),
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
        label: t('assets.my.colNameType'),
        render: (r) => (
          <div>
            <strong>{r.name}</strong>
            <div className="ast-muted">{getTypeLabel(r.type, t)}</div>
          </div>
        ),
      },
      {
        key: "condition",
        label: t('assets.my.colCondition'),
        render: (r) => r.condition || "-",
      },
      {
        key: "assigned_at",
        label: t('assets.my.colReceived'),
        render: (r) => (r.assigned_at ? formatDate(r.assigned_at) : "-"),
      },
      {
        key: "warranty_expires_at",
        label: t('assets.my.colWarranty'),
        render: (r) => (
          <div>
            <span>
              {r.warranty_expires_at ? formatDate(r.warranty_expires_at) : "-"}
            </span>
            {r.warranty_expiring_soon && (
              <div>
                <StatusBadge variant="danger" label={t('assets.my.warrantySoon')} />
              </div>
            )}
          </div>
        ),
      },
      {
        key: "actions",
        label: t('assets.my.colActions'),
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
              {t('assets.my.returnBtn')}
            </button>
            <button
              type="button"
              className="ast-btn ast-btn--primary"
              onClick={() => openReturnOrReplaceModal("replace", r)}
            >
              {t('assets.my.replaceBtn')}
            </button>
          </div>
        ),
      },
    ],
    [t],
  );

  const requestColumns = useMemo(
    () => [
      {
        key: "request_code",
        label: t('assets.my.colRequestCode'),
        render: (r) => <span className="ast-mono">{r.request_code}</span>,
      },
      {
        key: "type",
        label: t('assets.my.colRequestType'),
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
            label={ASSET_REQUEST_TYPES[r.type] ? t(`assets.requestTypes.${r.type}`) : r.type}
          />
        ),
      },
      {
        key: "asset",
        label: t('assets.my.colAsset'),
        render: (r) => (
          <div>
            <strong className="ast-mono">{r.asset_code}</strong> ·{" "}
            {r.asset_name}
            {r.replacement_asset_code && (
              <div className="ast-muted">
                {t("assets.my.replaceWith", { code: r.replacement_asset_code, name: r.replacement_asset_name })}
              </div>
            )}
          </div>
        ),
      },
      {
        key: "reason",
        label: t('assets.my.colReason'),
        render: (r) => {
          // เหตุผลที่ไม่อนุมัติ รูปแบบเดียวกับประวัติใบลาใน LeavePage
          const rejectComment =
            r.status === "rejected" && r.history?.find((h) => h.action === "reject")?.comment;
          return (
            <div>
              <span>{r.reason}</span>
              {rejectComment && (
                <span className="lq-ceo-comment-note">
                  {t("leave.page.ceoCommentPrefix")}
                  {rejectComment}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "status",
        label: t('assets.my.colStatus'),
        render: (r) => {
          const st = REQ_STATUS_VARIANTS[r.status]
            ? { variant: REQ_STATUS_VARIANTS[r.status], label: t(`assets.reqStatus.${r.status}`) }
            : { label: r.status, variant: "neutral" };
          return <StatusBadge variant={st.variant} label={st.label} />;
        },
      },
      {
        key: "actions",
        label: t('assets.my.colActions'),
        align: "right",
        render: (r) =>
          r.status === "pending" ? (
            <button
              type="button"
              className="ast-btn ast-btn--secondary"
              onClick={() => setCancelTarget(r)}
            >
              {t('assets.my.cancelRequestBtn')}
            </button>
          ) : (
            "-"
          ),
      },
    ],
    [t],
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
            {t('assets.my.scanBtn')}
          </button>
          <button
            type="button"
            className="ast-btn ast-btn--primary"
            onClick={() => openBorrowModal()}
          >
            {t('assets.my.borrowBtn')}
          </button>
        </div>
      </header>

      {error && <ErrorMessage error={error} showCode onRetry={loadAll} />}

      {/* 1. ทรัพย์สินที่ฉันถือครอง */}
      <section className="ast-card" aria-label={t('assets.my.heldAria')}>
        <div className="ast-card__head">
          <div>
            <h2 className="ast-card__title">
              {t("assets.my.heldTitle", { count: myAssets.length })}
            </h2>
            <p className="ast-muted">
              {t('assets.my.heldSub')}
            </p>
          </div>
        </div>
        <DataTable
          columns={myAssetColumns}
          rows={myAssets}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage={t('assets.my.heldEmpty')}
          mobileStack
          tabletStack
        />
      </section>

      {/* 2. ติดตามสถานะคำขอของตนเอง */}
      <section id="asset-requests" className="ast-card" aria-label={t('assets.my.requestsTitle')}>
        <div className="ast-card__head">
          <div>
            <h2 className="ast-card__title">{t('assets.my.requestsTitle')}</h2>
            <p className="ast-muted">
              {t('assets.my.requestsSub')}
            </p>
          </div>
        </div>
        <DataTable
          columns={requestColumns}
          rows={myRequests}
          rowKey={(r) => r.id}
          loading={loading}
          emptyMessage={t('assets.my.requestsEmpty')}
          mobileStack
          tabletStack
        />
      </section>

      {/* Modal: สแกน / ค้นหา QR */}
      {scanOpen && (
        <div
          className="ast-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('assets.my.scanAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setScanOpen(false);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  {t('assets.my.scanTitle')}
                </h2>
                <p className="ast-muted">
                  {t("assets.my.scanSub")}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setScanOpen(false)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            <AssetQrScanner
              onScan={lookupAsset}
              onError={(message) => {
                setScanResult(null);
                setScanError({ message });
              }}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                lookupAsset(scanCode);
              }}
              className="ast-controls"
            >
              <input
                id={scanInputId}
                type="text"
                className="ast-input"
                style={{ flex: "1 1 220px" }}
                placeholder={t('assets.my.scanPlaceholder')}
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
              />
              <button
                type="submit"
                className="ast-btn ast-btn--primary"
                disabled={scanLoading}
              >
                {scanLoading ? t('assets.my.searching') : t('assets.my.check')}
              </button>
            </form>

            {scanError && <ErrorMessage error={scanError} showCode />}

            {scanResult && (
              <div className="ast-scan-result">
                <div className="ast-card__head">
                  <strong className="ast-mono">{scanResult.asset_code}</strong>
                  <StatusBadge
                    variant={getStatusMeta(scanResult.status, t).variant}
                    label={getStatusMeta(scanResult.status, t).label}
                  />
                </div>
                <div className="ast-kv-grid">
                  <div>
                    <div className="ast-kv-label">{t('assets.my.assetName')}</div>
                    <div className="ast-kv-val">{scanResult.name}</div>
                  </div>
                  {scanResult.serial_number && (
                    <div>
                      <div className="ast-kv-label">{t('assets.my.serialNumber')}</div>
                      <div className="ast-kv-val ast-mono">{scanResult.serial_number}</div>
                    </div>
                  )}
                  <div>
                    <div className="ast-kv-label">{t('assets.my.type')}</div>
                    <div className="ast-kv-val">
                      {getTypeLabel(scanResult.type, t)}
                    </div>
                  </div>
                  <div>
                    <div className="ast-kv-label">{t('assets.my.currentCondition')}</div>
                    <div className="ast-kv-val">{scanResult.condition}</div>
                  </div>
                  <div>
                    <div className="ast-kv-label">{t('assets.my.currentHolder')}</div>
                    <div className="ast-kv-val">
                      {scanResult.holder_name && (
                        <EmployeeAvatar code={scanResult.holder_employee_code} name={scanResult.holder_name} size="sm" />
                      )}
                      {scanResult.holder_name
                        ? `${scanResult.holder_employee_code || ""} ${scanResult.holder_name}`
                        : t('assets.my.inStockAvailable')}
                      {scanResult.holder_name && <InternTag code={scanResult.holder_employee_code} />}
                    </div>
                  </div>
                </div>
                {scanResult.status === "available" && (
                  <div className="ast-form-foot">
                    <button
                      type="button"
                      className="ast-btn ast-btn--primary"
                      onClick={() => {
                        setScanOpen(false);
                        openBorrowModal(scanResult);
                      }}
                    >
                      {t('assets.my.borrowThis')}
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
          aria-label={t('assets.my.requestAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setReqModal(null);
          }}
        >
          <div className="ast-modal">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">
                  {t("assets.my.requestTitle", { type: t(`assets.requestTypes.${reqModal.type}`) })}
                </h2>
                <p className="ast-muted">
                  {t('assets.my.requestSub')}
                </p>
              </div>
              <button
                type="button"
                className="dialog-panel__close"
                onClick={() => setReqModal(null)}
                aria-label={t('common.close')}
              >
                ×
              </button>
            </div>

            {formError && <ErrorMessage error={formError} showCode />}

            <form onSubmit={handleRequestSubmit} className="ast-page">
              {reqModal.type === "borrow" ? (
                <div className="ast-field">
                  <label htmlFor={assetSelectId}>
                    {t('assets.my.selectAvailable')}
                  </label>
                  <SelectDropdown
                    id={assetSelectId}
                    className="ast-select"
                    value={selectedAssetId}
                    onChange={(e) => setSelectedAssetId(e.target.value)}
                    required
                  >
                    {borrowOptions.length === 0 && (
                      <option value="">{t('assets.my.noAvailable')}</option>
                    )}
                    {borrowOptions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} — {a.name} ({getTypeLabel(a.type, t)})
                      </option>
                    ))}
                  </SelectDropdown>
                </div>
              ) : (
                <div className="ast-scan-result">
                  <div className="ast-kv-label">{t('assets.my.targetAsset')}</div>
                  <div className="ast-kv-val">
                    <span className="ast-mono">
                      {reqModal.asset?.asset_code}
                    </span>{" "}
                    · {reqModal.asset?.name}
                  </div>
                  <div className="ast-muted">
                    {t("assets.my.originalCondition", { condition: reqModal.asset?.condition })}
                  </div>
                </div>
              )}

              {reqModal.type === "replace" && (
                <div className="ast-field">
                  <label htmlFor={replaceSelectId}>
                    {t("assets.my.replacementLabel")}
                  </label>
                  <SelectDropdown
                    id={replaceSelectId}
                    className="ast-select"
                    value={replacementAssetId}
                    onChange={(e) => setReplacementAssetId(e.target.value)}
                  >
                    <option value="">
                      {t('assets.my.letApproverChoose')}
                    </option>
                    {availableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} — {a.name} ({getTypeLabel(a.type, t)})
                      </option>
                    ))}
                  </SelectDropdown>
                </div>
              )}

              <div className="ast-field">
                <label htmlFor={reasonInputId}>{t('assets.my.reasonLabel')}</label>
                <textarea
                  id={reasonInputId}
                  className="ast-textarea"
                  placeholder={t('assets.my.reasonPlaceholder')}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
              </div>

              <div className="ast-form-foot">
                <button
                  type="submit"
                  className="ast-btn ast-btn--primary"
                  disabled={submitting || !selectedAssetId}
                >
                  {submitting ? t('assets.my.submitting') : t('assets.my.submit')}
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
          aria-label={t('assets.my.qrAria')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrAsset(null);
          }}
        >
          <div className="ast-modal ast-modal--narrow">
            <div className="ast-modal__head">
              <div>
                <h2 className="ast-card__title">{t('assets.my.qrAria')}</h2>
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
                {t("assets.my.qrHolder", { company: qrAsset.company_name, holder: qrAsset.holder_name || t("assets.my.inStock") })}
              </p>
              <AssetQrDownloadButton asset={qrAsset} />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('assets.my.cancelConfirmTitle')}
        description={t('assets.my.cancelConfirmMessage', { code: cancelTarget?.request_code || '' })}
        confirmLabel={t('assets.my.cancelRequestBtn')}
        variant="danger"
        loading={cancelling}
        onCancel={() => !cancelling && setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          setCancelling(true);
          try {
            await cancelAssetRequest(cancelTarget.id);
            setCancelTarget(null);
            setToast({ type: "success", message: t('assets.my.cancelSuccess') });
            await loadAll();
          } catch (err) {
            setToast({ type: "error", message: mapAssetError(err).message });
            setCancelTarget(null);
            await loadAll();
          } finally {
            setCancelling(false);
          }
        }}
      />
    </div>
  );
}

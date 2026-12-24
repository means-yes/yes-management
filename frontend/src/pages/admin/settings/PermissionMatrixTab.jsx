import { useLang } from '../../../contexts/languageContextValue.js'
import { StatusBadge } from '../../../components/common/index.js'

function buildPermissionRows(t) {
  return [
    {
      id: 'scope',
      module: t('settings.permRowScopeModule'),
      desc: t('settings.permRowScopeDesc'),
      SA: { variant: 'success', label: t('settings.permLabelBothCompanies') },
      ADMIN: { variant: 'info', label: t('settings.permLabelOwnCompany') },
      HR: { variant: 'info', label: t('settings.permLabelOwnCompany') },
      LEAD: { variant: 'info', label: t('settings.permLabelSelfAndTeam') },
      EMP: { variant: 'neutral', label: t('settings.permLabelSelf') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelSelf') },
    },
    {
      id: 'self_service',
      module: t('settings.permRowSelfModule'),
      desc: t('settings.permRowSelfDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllowed') },
      ADMIN: { variant: 'success', label: t('settings.permLabelAllowed') },
      HR: { variant: 'success', label: t('settings.permLabelAllowed') },
      LEAD: { variant: 'success', label: t('settings.permLabelAllowed') },
      EMP: { variant: 'success', label: t('settings.permLabelAllowed') },
      INTERN: { variant: 'success', label: t('settings.permLabelAllowed') },
    },
    {
      id: 'dashboard_team',
      module: t('settings.permRowDashModule'),
      desc: t('settings.permRowDashDesc'),
      SA: { variant: 'success', label: t('settings.permLabelBothCompanies') },
      ADMIN: { variant: 'info', label: t('settings.permLabelOwnCompany') },
      HR: { variant: 'info', label: t('settings.permLabelOwnCompany') },
      LEAD: { variant: 'info', label: t('settings.permLabelOwnTeamOnly') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    {
      id: 'hr_ops',
      module: t('settings.permRowHrOpsModule'),
      desc: t('settings.permRowHrOpsDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllowed') },
      ADMIN: { variant: 'success', label: t('settings.permLabelAllowed') },
      HR: { variant: 'success', label: t('settings.permLabelAllowed') },
      LEAD: { variant: 'neutral', label: t('settings.permLabelDenied') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    {
      id: 'approve_leave',
      module: t('settings.permRowApproveLeaveModule'),
      desc: t('settings.permRowApproveLeaveDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllowed') },
      ADMIN: { variant: 'neutral', label: t('settings.permLabelDenied') },
      HR: { variant: 'neutral', label: t('settings.permLabelDenied') },
      LEAD: { variant: 'neutral', label: t('settings.permLabelDenied') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    // คำขอแก้เวลา 3 ขั้น: Lead ของทีม → HR / Admin → Super admin (24 ธ.ค. 2569)
    {
      id: 'approve_time_correction',
      module: t('settings.permRowApproveTimeModule'),
      desc: t('settings.permRowApproveTimeDesc'),
      SA: { variant: 'success', label: t('settings.permLabelStep', { step: 3 }) },
      ADMIN: { variant: 'success', label: t('settings.permLabelStep', { step: 2 }) },
      HR: { variant: 'success', label: t('settings.permLabelStep', { step: 2 }) },
      LEAD: { variant: 'success', label: t('settings.permLabelStep', { step: 1 }) },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    {
      id: 'approve_asset',
      module: t('settings.permRowApproveAssetModule'),
      desc: t('settings.permRowApproveAssetDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllowed') },
      ADMIN: { variant: 'success', label: t('settings.permLabelAllowed') },
      HR: { variant: 'success', label: t('settings.permLabelAllowed') },
      LEAD: { variant: 'neutral', label: t('settings.permLabelDenied') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    {
      id: 'accounts_roles',
      module: t('settings.permRowAccountsModule'),
      desc: t('settings.permRowAccountsDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllRoles') },
      ADMIN: { variant: 'info', label: t('settings.permLabelEmpLead') },
      HR: { variant: 'info', label: t('settings.permLabelEmpLead') },
      LEAD: { variant: 'neutral', label: t('settings.permLabelDenied') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
    {
      id: 'org_settings_audit',
      module: t('settings.permRowOrgModule'),
      desc: t('settings.permRowOrgDesc'),
      SA: { variant: 'success', label: t('settings.permLabelAllowed') },
      ADMIN: { variant: 'neutral', label: t('settings.permLabelDenied') },
      HR: { variant: 'neutral', label: t('settings.permLabelDenied') },
      LEAD: { variant: 'neutral', label: t('settings.permLabelDenied') },
      EMP: { variant: 'neutral', label: t('settings.permLabelDenied') },
      INTERN: { variant: 'neutral', label: t('settings.permLabelDenied') },
    },
  ]
}

export default function PermissionMatrixTab() {
  const { t } = useLang()
  const permissionRows = buildPermissionRows(t)

  return (
    <div className="settings-card-stack">
      <div className="settings-section-head">
        <div>
          <h2 className="settings-section-title">{t('settings.permTitle')}</h2>
          <p className="settings-section-sub">
            {t('settings.permSubtitle')}
          </p>
        </div>
      </div>

      <div className="settings-info-note">
        <strong>{t('settings.permNotePrefix')}</strong> {t('settings.permNoteBody')}
      </div>

      <div className="perm-table-scroll">
        <table className="perm-table" aria-label={t('settings.permTableAria')}>
          <thead>
            <tr>
              <th scope="col">{t('settings.permColModule')}</th>
              <th scope="col">{t('settings.permColSA')}</th>
              <th scope="col">{t('settings.permColAdmin')}</th>
              <th scope="col">{t('settings.permColHR')}</th>
              <th scope="col">{t('settings.permColLead')}</th>
              <th scope="col">{t('settings.permColEmp')}</th>
              <th scope="col">{t('settings.permColIntern')}</th>
            </tr>
          </thead>
          <tbody>
            {permissionRows.map((row) => (
              <tr key={row.id}>
                <td>
                  <div className="perm-module-name">{row.module}</div>
                  <div className="perm-module-desc">{row.desc}</div>
                </td>
                <td>
                  <StatusBadge variant={row.SA.variant} label={row.SA.label} />
                </td>
                <td>
                  <StatusBadge variant={row.ADMIN.variant} label={row.ADMIN.label} />
                </td>
                <td>
                  <StatusBadge variant={row.HR.variant} label={row.HR.label} />
                </td>
                <td>
                  <StatusBadge variant={row.LEAD.variant} label={row.LEAD.label} />
                </td>
                <td>
                  <StatusBadge variant={row.EMP.variant} label={row.EMP.label} />
                </td>
                <td>
                  <StatusBadge variant={row.INTERN.variant} label={row.INTERN.label} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

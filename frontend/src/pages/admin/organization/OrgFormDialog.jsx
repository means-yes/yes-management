import { FormModal } from '../../../components/common/index.js'

/**
 * Pop up ฟอร์มเพิ่ม / แก้ไขของหน้าองค์กร — ใช้ FormModal กลางของระบบ
 */
export default function OrgFormDialog({ open, title, description, size = 'md', busy = false, onClose, children }) {
  return (
    <FormModal
      open={open}
      title={title}
      description={description}
      size={size}
      busy={busy}
      className={`org-dialog org-dialog--${size}`}
      onClose={onClose}
    >
      {children}
    </FormModal>
  )
}

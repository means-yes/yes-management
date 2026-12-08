import { FormField } from '../../../components/common/index.js'
import { fieldsOf } from './employeeForm.js'

/** วาดช่องของหน้าที่ระบุจาก STEP_FIELDS · ตัวเลือกบริษัท ตำแหน่ง ทีม จุด check in กรองตามบริษัทที่เลือก */
export default function EmployeeFields({ step, mode, values, onChange, lists, errors = {}, disabled }) {
  const companyId = Number(values['employment.company_id'])

  function optionsFor(name) {
    const list = lists[name] || []
    return ['positions', 'teams', 'locations', 'supervisors', 'calendars'].includes(name)
      ? list.filter((o) => o.company_id === companyId)
      : list
  }

  return (
    <div className="org-form-grid">
      {fieldsOf(step, mode).map((field) => {
        if (field.showIf && !field.showIf(values)) return null
        const id = `emp-${field.path.replaceAll('.', '-')}`
        const hint = field.sensitive && mode !== 'create' ? 'เว้นว่างเพื่อคงค่าเดิม' : undefined
        const common = {
          id,
          className: 'input-control',
          value: values[field.path] ?? '',
          disabled,
          'aria-invalid': Boolean(errors[field.path]),
          onChange: (event) => onChange(field.path, event.target.value),
        }
        return (
          <FormField key={field.path} label={field.label} htmlFor={id} required={!field.optional} helperText={hint} error={errors[field.path]}>
            {field.type === 'select' ? (
              <select {...common}>
                <option value="">{field.optional ? '— ไม่ระบุ —' : '— เลือก —'}</option>
                {optionsFor(field.options).map((o) => (
                  <option key={o.value} value={String(o.value)}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input {...common} type={field.type || 'text'} />
            )}
          </FormField>
        )
      })}
    </div>
  )
}

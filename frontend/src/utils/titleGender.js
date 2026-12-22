/**
 * คำนำหน้าชื่อ เพศ และสัญชาติเลือกให้สอดคล้องกันอัตโนมัติ (ผู้ใช้สั่ง 22 ธ.ค. 2569)
 * - สัญชาติไทยเลือกได้ นาย / นาง / นางสาว · ต่างชาติเลือกได้ Mr. / Mrs. / Ms.
 *   เปลี่ยนสัญชาติแล้วแปลงคำนำหน้าเดิม นาย ↔ Mr. · นาง ↔ Mrs. · นางสาว ↔ Ms.
 * - เลือกคำนำหน้า: นาย / Mr. → ชาย · นาง / นางสาว / Mrs. / Ms. → หญิง
 * - เลือกเพศชาย: ตั้งคำนำหน้าเป็น นาย (ต่างชาติ Mr.)
 * - เลือกเพศหญิง: คงคำนำหน้าหญิงเดิมไว้ ถ้ายังไม่ใช่ให้ล้าง แล้วให้ผู้ใช้เลือกเองระหว่าง นาง / นางสาว (ต่างชาติ Mrs. / Ms.)
 * - เพศอื่น ๆ: ไม่เปลี่ยนคำนำหน้า
 */
const MALE_PREFIXES = ['นาย', 'Mr.']
const FEMALE_PREFIXES = ['นาง', 'นางสาว', 'Ms.', 'Mrs.']
const ENGLISH_PREFIXES = ['Mr.', 'Ms.', 'Mrs.']
const TO_ENGLISH = { นาย: 'Mr.', นาง: 'Mrs.', นางสาว: 'Ms.' }
const TO_THAI = { 'Mr.': 'นาย', 'Mrs.': 'นาง', 'Ms.': 'นางสาว' }

const isForeign = (nationalityType) => nationalityType === 'foreign'

/** แปลงคำนำหน้าให้เป็นภาษาตามสัญชาติ (ค่าที่ไม่อยู่ในตารางคงเดิม) */
function prefixForNationality(prefix, nationalityType) {
  const map = isForeign(nationalityType) ? TO_ENGLISH : TO_THAI
  return map[prefix] ?? prefix
}

export function genderForPrefix(prefix) {
  if (MALE_PREFIXES.includes(prefix)) return 'male'
  if (FEMALE_PREFIXES.includes(prefix)) return 'female'
  return null
}

/**
 * คำนำหน้าที่เลือกได้ตามเพศและสัญชาติ (allPrefixes มาจากตัวเลือกของ Backend)
 * คงค่าปัจจุบันไว้ในรายการเสมอ แม้ไม่ตรงกับเพศหรือสัญชาติ (ข้อมูลเดิม) เพื่อไม่ให้ช่องแสดงเป็นว่างทั้งที่มีค่าอยู่
 */
export function prefixOptionsForGender(gender, allPrefixes, current = '', nationalityType = 'thai') {
  const byGender = gender === 'male' ? MALE_PREFIXES : gender === 'female' ? FEMALE_PREFIXES : null
  const english = isForeign(nationalityType)
  return allPrefixes.filter(
    (p) => p === current || ((!byGender || byGender.includes(p)) && ENGLISH_PREFIXES.includes(p) === english),
  )
}

/** คืนค่าฟอร์มใหม่หลังแก้ช่อง name · ช่องอื่นนอกจากคำนำหน้า เพศ และสัญชาติไม่เปลี่ยนอะไรเพิ่ม */
export function applyTitleGenderSync(form, name, value) {
  if (name === 'title_prefix') {
    const gender = genderForPrefix(value)
    return gender ? { ...form, title_prefix: value, gender } : { ...form, title_prefix: value }
  }
  if (name === 'gender') {
    if (value === 'male') {
      return { ...form, gender: value, title_prefix: isForeign(form.nationality_type) ? 'Mr.' : 'นาย' }
    }
    if (value === 'female') {
      const kept = FEMALE_PREFIXES.includes(form.title_prefix) ? prefixForNationality(form.title_prefix, form.nationality_type) : ''
      return { ...form, gender: value, title_prefix: kept }
    }
    return { ...form, gender: value }
  }
  if (name === 'nationality_type') {
    return { ...form, nationality_type: value, title_prefix: prefixForNationality(form.title_prefix, value) }
  }
  return { ...form, [name]: value }
}

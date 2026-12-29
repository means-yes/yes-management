// การคำนวณสถานะของหน้าแก้ไขแผนผังองค์กร (ไม่แตะ API และ DOM จึงทดสอบด้วย node --test ได้)
// ตำแหน่งของพนักงาน 1 คนเก็บเป็นข้อความเดียว: executives · unassigned · hidden · lead:<key กลุ่ม> · member:<key กลุ่ม>

export const MAX_GROUP_NAME = 100

const LISTS = { executives: 'executives', unassigned: 'unassigned', hidden: 'hidden_people' }

// key กลุ่มมี ":" อยู่ในตัว (team:12) จึงตัดที่ ":" ตัวแรกเท่านั้น
export function parsePlace(place) {
  const at = String(place).indexOf(':')
  if (at < 0) return { type: String(place), key: null }
  return { type: place.slice(0, at), key: place.slice(at + 1) }
}

export function createDraft(layout) {
  const draft = {
    executives: [...(layout?.executives || [])],
    groups: (layout?.groups || []).map((group) => ({
      key: group.key,
      name: group.name || '',
      default_name: group.default_name ?? null,
      is_custom: Boolean(group.is_custom),
      hidden: Boolean(group.hidden),
      lead: group.lead || null,
      auto_lead: group.auto_lead || null,
      members: [...(group.members || [])],
    })),
    unassigned: [...(layout?.unassigned || [])],
    hidden_people: [...(layout?.hidden_people || [])],
    origins: {},
    restorePlaces: {},
    nextNew: 1,
  }
  for (const { person, place } of listPeople(draft)) draft.origins[person.id] = place
  return draft
}

/** ทุกคนในแผนผังพร้อมตำแหน่ง (auto_lead ไม่นับ เพราะคนนั้นอยู่ที่อื่นแล้ว) */
export function listPeople(draft) {
  const people = []
  for (const [place, list] of Object.entries(LISTS)) {
    for (const person of draft[list]) people.push({ person, place })
  }
  for (const group of draft.groups) {
    if (group.lead) people.push({ person: group.lead, place: `lead:${group.key}` })
    for (const person of group.members) people.push({ person, place: `member:${group.key}` })
  }
  return people
}

function locate(draft, id) {
  return listPeople(draft).find((entry) => entry.person.id === id) || null
}

export function placeOf(draft, id) {
  return locate(draft, id)?.place ?? null
}

function detach(draft, id) {
  const without = (list) => list.filter((person) => person.id !== id)
  return {
    ...draft,
    executives: without(draft.executives),
    unassigned: without(draft.unassigned),
    hidden_people: without(draft.hidden_people),
    groups: draft.groups.map((group) => ({
      ...group,
      lead: group.lead?.id === id ? null : group.lead,
      members: without(group.members),
    })),
  }
}

function insert(draft, person, place) {
  const { type, key } = parsePlace(place)
  if (key === null) {
    const list = LISTS[type]
    return { ...draft, [list]: [...draft[list], person] }
  }
  return {
    ...draft,
    groups: draft.groups.map((group) => {
      if (group.key !== key) return group
      if (type === 'member') return { ...group, members: [...group.members, person] }
      // หัวหน้าคนเดิมเป็นสมาชิกคนแรกของกลุ่มเดียวกัน
      return { ...group, lead: person, members: group.lead ? [group.lead, ...group.members] : group.members }
    }),
  }
}

function isValidPlace(draft, place) {
  if (!place) return false
  const { type, key } = parsePlace(place)
  if (key === null) return type in LISTS
  return (type === 'lead' || type === 'member') && draft.groups.some((group) => group.key === key)
}

export function movePerson(draft, id, place) {
  const current = locate(draft, id)
  if (!current || current.place === place || !isValidPlace(draft, place)) return draft
  const restorePlaces = { ...draft.restorePlaces }
  if (place === 'hidden') restorePlaces[id] = current.place
  else delete restorePlaces[id]
  return { ...insert(detach(draft, id), current.person, place), restorePlaces }
}

export function hidePerson(draft, id) {
  return movePerson(draft, id, 'hidden')
}

/** ตำแหน่งอัตโนมัติจาก API (auto_place) · ประมาณเองเฉพาะเมื่อไม่มีค่านี้หรือกลุ่มนั้นไม่อยู่ในแผนผังแล้ว */
function predictPlace(draft, person) {
  if (isValidPlace(draft, person.auto_place)) return person.auto_place
  if (person.job_level === 'ceo' || person.role === 'SA') return 'executives'
  const group = draft.groups.find((item) => item.key === `team:${person.team_id}`)
  if (!group) return 'unassigned'
  const looksLikeLead = person.role === 'LEAD' || person.job_level === 'team_lead'
  return looksLikeLead && !group.lead && !group.auto_lead ? `lead:${group.key}` : `member:${group.key}`
}

function returnPlace(draft, person, candidates) {
  const place =
    candidates.find((item) => item !== 'hidden' && isValidPlace(draft, item)) || predictPlace(draft, person)
  const { type, key } = parsePlace(place)
  // การนำกลับไม่แย่งตำแหน่งหัวหน้าจากคนที่อยู่ปัจจุบัน
  if (type === 'lead' && draft.groups.find((group) => group.key === key)?.lead) return `member:${key}`
  return place
}

export function restorePerson(draft, id) {
  const person = draft.hidden_people.find((item) => item.id === id)
  if (!person) return draft
  return movePerson(draft, id, returnPlace(draft, person, [draft.restorePlaces[id], draft.origins[id]]))
}

function swap(list, from, to) {
  const next = [...list]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

/** เลื่อนลำดับในรายการเดิม · step = -1 ขึ้น, 1 ลง */
export function shiftPerson(draft, id, step) {
  const shift = (list) => {
    const from = list.findIndex((person) => person.id === id)
    const to = from + step
    return from < 0 || to < 0 || to >= list.length ? list : swap(list, from, to)
  }
  return {
    ...draft,
    executives: shift(draft.executives),
    unassigned: shift(draft.unassigned),
    groups: draft.groups.map((group) => ({ ...group, members: shift(group.members) })),
  }
}

/** เลื่อนลำดับกลุ่ม โดยข้ามกลุ่มที่ถูกนำออกซึ่งไม่ได้แสดงในรายการ */
export function shiftGroup(draft, key, step) {
  const from = draft.groups.findIndex((group) => group.key === key)
  if (from < 0) return draft
  let to = from + step
  while (draft.groups[to]?.hidden) to += step
  return draft.groups[to] ? { ...draft, groups: swap(draft.groups, from, to) } : draft
}

function patchGroup(draft, key, patch) {
  return { ...draft, groups: draft.groups.map((group) => (group.key === key ? { ...group, ...patch } : group)) }
}

export function renameGroup(draft, key, name) {
  return patchGroup(draft, key, { name })
}

export function restoreGroup(draft, key) {
  return patchGroup(draft, key, { hidden: false })
}

export function addGroup(draft) {
  const key = `new:${draft.nextNew}`
  const group = {
    key,
    name: '',
    default_name: null,
    is_custom: true,
    hidden: false,
    lead: null,
    auto_lead: null,
    members: [],
  }
  return { ...draft, groups: [...draft.groups, group], nextNew: draft.nextNew + 1 }
}

/** ทีมจริง = ซ่อนทั้งกลุ่มพร้อมคนในกลุ่ม · กลุ่มที่สร้างเอง = ลบ และคนในกลุ่มกลับที่เดิม */
export function removeGroup(draft, key) {
  const group = draft.groups.find((item) => item.key === key)
  if (!group) return draft
  if (!group.is_custom) return patchGroup(draft, key, { hidden: true })
  const people = [group.lead, ...group.members].filter(Boolean)
  return people.reduce(
    (next, person) => insert(next, person, returnPlace(next, person, [draft.origins[person.id]])),
    { ...draft, groups: draft.groups.filter((item) => item.key !== key) },
  )
}

/** หัวหน้าจริงที่แสดงอัตโนมัติทั้งที่อยู่ที่อื่นด้วย · แสดงเฉพาะเมื่อยังไม่ตั้งหัวหน้าใหม่และคนนั้นยังไม่ถูกย้าย */
export function visibleAutoLead(draft, group) {
  const person = group.auto_lead
  if (group.lead || !person) return null
  const place = placeOf(draft, person.id)
  return place !== 'hidden' && place === (draft.origins[person.id] ?? null) ? person : null
}

const shownName = (group) => group.name.trim() || group.default_name || ''

/** เกณฑ์เดียวกับ OrgChartLayoutBuilder::checkNames · ทีมจริงที่ชื่อซ้ำกันเองไม่ผิด ตรวจเฉพาะชื่อที่ตั้งเอง */
export function validateGroups(draft) {
  const errors = {}
  const shown = {}
  for (const group of draft.groups) {
    const name = shownName(group).toLowerCase()
    if (!group.hidden) shown[name] = (shown[name] || 0) + 1
  }
  for (const group of draft.groups) {
    const name = shownName(group)
    if (!group.is_custom && name === group.default_name) continue
    if (!name) errors[group.key] = 'nameRequired'
    else if (Array.from(name).length > MAX_GROUP_NAME) errors[group.key] = 'nameTooLong'
    else if (!group.hidden && shown[name.toLowerCase()] > 1) errors[group.key] = 'nameDuplicate'
  }
  return errors
}

export function buildPayload(draft) {
  const ids = (list) => list.map((person) => person.id)
  return {
    executives: ids(draft.executives),
    groups: draft.groups.map((group) => {
      const name = group.name.trim()
      return {
        key: group.key,
        name: !name || name === group.default_name ? null : name,
        hidden: group.hidden,
        lead_id: group.lead?.id ?? null,
        member_ids: ids(group.members),
      }
    }),
    unassigned: ids(draft.unassigned),
    hidden_people: ids(draft.hidden_people),
  }
}

export function matchesPerson(person, query) {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [person.full_name, person.full_name_en, person.employee_code, person.position_name].some((text) =>
    String(text || '').toLowerCase().includes(needle),
  )
}

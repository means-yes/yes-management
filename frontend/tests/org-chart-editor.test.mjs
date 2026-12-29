import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addGroup,
  buildPayload,
  createDraft,
  hidePerson,
  listPeople,
  matchesPerson,
  movePerson,
  placeOf,
  removeGroup,
  renameGroup,
  restoreGroup,
  restorePerson,
  shiftGroup,
  shiftPerson,
  validateGroups,
  visibleAutoLead,
} from '../src/components/orgChart/orgChartState.js'

const person = (id, extra = {}) => ({ id, full_name: `พนักงาน ${id}`, employee_code: `YES${id}`, role: 'EMP', team_id: null, ...extra })

function layout() {
  return {
    executives: [person(1, { role: 'SA', job_level: 'ceo' })],
    groups: [
      { key: 'team:1', name: 'Dev', default_name: 'Dev', is_custom: false, hidden: false, lead: person(2, { role: 'LEAD', team_id: 1 }), members: [person(3, { team_id: 1 }), person(4, { team_id: 1 })] },
      { key: 'team:2', name: 'ออกแบบ', default_name: 'Design', is_custom: false, hidden: false, lead: null, auto_lead: person(1), members: [person(5, { team_id: 2 })] },
      { key: 'team:3', name: 'Ops', default_name: 'Ops', is_custom: false, hidden: true, lead: null, members: [person(6, { team_id: 3 })] },
      { key: 'custom:1', name: 'โครงการ', default_name: null, is_custom: true, hidden: false, lead: person(7, { team_id: 1 }), members: [person(8)] },
    ],
    unassigned: [person(9)],
    hidden_people: [person(10, { team_id: 2 })],
  }
}

const ids = (draft) => listPeople(draft).map((entry) => entry.person.id).sort((a, b) => a - b)
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

describe('แก้ไขแผนผังองค์กร', () => {
  it('ไม่แก้อะไร = ส่งกลับเหมือนที่ได้รับ และไม่ส่ง auto_lead เป็น lead_id', () => {
    assert.deepEqual(buildPayload(createDraft(layout())), {
      executives: [1],
      groups: [
        { key: 'team:1', name: null, hidden: false, lead_id: 2, member_ids: [3, 4] },
        { key: 'team:2', name: 'ออกแบบ', hidden: false, lead_id: null, member_ids: [5] },
        { key: 'team:3', name: null, hidden: true, lead_id: null, member_ids: [6] },
        { key: 'custom:1', name: 'โครงการ', hidden: false, lead_id: 7, member_ids: [8] },
      ],
      unassigned: [9],
      hidden_people: [10],
    })
  })

  it('ตั้งหัวหน้าใหม่ คนเดิมเป็นสมาชิกของกลุ่มนั้น', () => {
    const draft = movePerson(createDraft(layout()), 4, 'lead:team:1')
    assert.equal(placeOf(draft, 4), 'lead:team:1')
    assert.deepEqual(buildPayload(draft).groups[0].member_ids, [2, 3])
  })

  it('ตั้งหัวหน้าแทน auto_lead ไม่ทำให้คนเดิมซ้ำ และ auto_lead กลับมาเมื่อย้ายหัวหน้าออก', () => {
    const start = createDraft(layout())
    assert.equal(visibleAutoLead(start, start.groups[1]).id, 1)
    const set = movePerson(start, 5, 'lead:team:2')
    assert.equal(visibleAutoLead(set, set.groups[1]), null)
    assert.deepEqual(ids(set), ALL)
    const back = movePerson(set, 5, 'member:team:2')
    assert.equal(visibleAutoLead(back, back.groups[1]).id, 1)
    const hidden = hidePerson(start, 1)
    assert.equal(visibleAutoLead(hidden, hidden.groups[1]), null)
  })

  it('นำพนักงานออกแล้วนำกลับที่เดิม โดยไม่แย่งหัวหน้าคนใหม่', () => {
    const removed = hidePerson(createDraft(layout()), 2)
    assert.equal(placeOf(removed, 2), 'hidden')
    assert.equal(placeOf(restorePerson(removed, 2), 2), 'lead:team:1')
    const replaced = movePerson(removed, 3, 'lead:team:1')
    const restored = restorePerson(replaced, 2)
    assert.equal(placeOf(restored, 2), 'member:team:1')
    assert.equal(placeOf(restored, 3), 'lead:team:1')
  })

  it('นำกลับคนที่ถูกนำออกตั้งแต่ก่อนเปิดหน้า ไปที่ทีมจริงของคนนั้น', () => {
    assert.equal(placeOf(restorePerson(createDraft(layout()), 10), 10), 'member:team:2')
  })

  it('ลบกลุ่มที่สร้างเอง คนในกลุ่มกลับที่เดิมครบทุกคน', () => {
    let draft = movePerson(createDraft(layout()), 5, 'member:custom:1')
    draft = removeGroup(draft, 'custom:1')
    assert.equal(draft.groups.length, 3)
    assert.equal(placeOf(draft, 5), 'member:team:2')
    assert.equal(placeOf(draft, 7), 'member:team:1')
    assert.equal(placeOf(draft, 8), 'unassigned')
    assert.deepEqual(ids(draft), ALL)
  })

  it('นำทีมจริงออก คนในทีมยังถูกส่งครบ และนำกลับได้', () => {
    const draft = removeGroup(createDraft(layout()), 'team:1')
    const group = buildPayload(draft).groups[0]
    assert.deepEqual([group.hidden, group.lead_id, group.member_ids], [true, 2, [3, 4]])
    assert.equal(restoreGroup(draft, 'team:1').groups[0].hidden, false)
  })

  it('เลื่อนลำดับ: หยุดที่ขอบ ข้ามกลุ่มที่ถูกนำออก และเลื่อนไปกลับแล้วเท่าเดิม', () => {
    const start = createDraft(layout())
    assert.deepEqual(buildPayload(shiftPerson(start, 3, -1)), buildPayload(start))
    const down = shiftPerson(start, 3, 1)
    assert.deepEqual(buildPayload(down).groups[0].member_ids, [4, 3])
    assert.deepEqual(buildPayload(shiftPerson(down, 3, -1)), buildPayload(start))
    const keys = shiftGroup(start, 'team:2', 1).groups.map((group) => group.key)
    assert.deepEqual(keys, ['team:1', 'custom:1', 'team:3', 'team:2'])
    assert.equal(shiftGroup(start, 'team:1', -1), start)
    assert.equal(shiftGroup(start, 'custom:1', 1), start)
  })

  it('key ของกลุ่มใหม่ไม่ซ้ำแม้ลบกลุ่มก่อนหน้า', () => {
    let draft = addGroup(createDraft(layout()))
    draft = addGroup(removeGroup(draft, 'new:1'))
    assert.equal(draft.groups.at(-1).key, 'new:2')
  })

  it('ตรวจชื่อกลุ่ม: กลุ่มใหม่ต้องมีชื่อ ชื่อซ้ำ ชื่อยาวเกิน และชื่อว่างของทีมจริงใช้ชื่อเดิม', () => {
    const start = createDraft(layout())
    assert.deepEqual(validateGroups(start), {})
    const added = addGroup(start)
    assert.deepEqual(validateGroups(added), { 'new:1': 'nameRequired' })
    assert.deepEqual(validateGroups(renameGroup(added, 'new:1', ' Dev ')), { 'new:1': 'nameDuplicate' })
    assert.deepEqual(validateGroups(renameGroup(added, 'new:1', 'dev')), { 'new:1': 'nameDuplicate' })
    assert.deepEqual(validateGroups(renameGroup(added, 'new:1', 'Ops')), {})
    const sameTeams = layout()
    Object.assign(sameTeams.groups[1], { name: 'Dev', default_name: 'Dev' })
    assert.deepEqual(validateGroups(createDraft(sameTeams)), {})
    assert.deepEqual(validateGroups(renameGroup(added, 'new:1', 'ก'.repeat(101))), { 'new:1': 'nameTooLong' })
    const cleared = renameGroup(start, 'team:2', '  ')
    assert.deepEqual(validateGroups(cleared), {})
    assert.equal(buildPayload(cleared).groups[1].name, null)
  })

  it('ย้ายหลายครั้งแล้วทุกคนยังอยู่ครบและไม่ซ้ำ', () => {
    let draft = createDraft(layout())
    const moves = [[1, 'lead:team:1'], [2, 'executives'], [9, 'lead:team:1'], [5, 'unassigned'], [10, 'lead:custom:1'], [6, 'member:team:2'], [3, 'hidden']]
    for (const [id, place] of moves) draft = movePerson(draft, id, place)
    draft = removeGroup(draft, 'custom:1')
    draft = restorePerson(draft, 3)
    assert.deepEqual(ids(draft), ALL)
    assert.equal(movePerson(draft, 1, 'lead:team:99'), draft)
  })

  it('ค้นหาด้วยชื่อ รหัส หรือตำแหน่ง', () => {
    const someone = person(3, { position_name: 'QA Engineer' })
    for (const query of ['', 'พนักงาน 3', 'yes3', 'qa']) assert.ok(matchesPerson(someone, query))
    assert.equal(matchesPerson(someone, 'design'), false)
  })
})

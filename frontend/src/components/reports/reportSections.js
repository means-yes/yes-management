// ข้อมูล 22 ชุดใน 7 กลุ่มที่เลือกออกรายงานได้ · key ตรงกับ Backend (POST /reports/monthly/issues)
export const REPORT_GROUPS = [
  { key: 'overview', sections: ['summary', 'trend', 'teams'] },
  { key: 'time', sections: ['people', 'calendar', 'avg_times', 'late_absent', 'exemptions'] },
  { key: 'performance', sections: ['performance', 'performance_people', 'performance_sheets'] },
  { key: 'leave', sections: ['leaves', 'quotas'] },
  { key: 'requests', sections: ['approvals', 'corrections', 'early_leaves'] },
  { key: 'staff', sections: ['staff', 'probation', 'holidays'] },
  { key: 'assets', sections: ['assets_held', 'asset_requests', 'warranty'] },
]

export const REPORT_SECTIONS = REPORT_GROUPS.flatMap((group) => group.sections)

/** ใบสรุปรายคนมีคนละ 1 หน้า จึงไม่เลือกไว้ตั้งแต่ต้น */
export const DEFAULT_SECTIONS = REPORT_SECTIONS.filter((key) => key !== 'performance_sheets')

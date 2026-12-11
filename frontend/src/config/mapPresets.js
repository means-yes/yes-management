// หมุดสำเร็จรูปสำหรับปุ่ม "ปักหมุดที่สำนักงาน" ในแท็บจุด Check-in (หน้า Organization)
// ใช้เติมพิกัดในฟอร์มเท่านั้น จุด Check-in จริงยังต้องกดบันทึกลงฐานข้อมูล (OFFICE_LOCATION) และ Backend อ่านจากฐานข้อมูลเสมอ
// พิกัดอ้างอิงอาคารวิทยกิตติ์จาก OpenStreetMap (Nominatim) ตรวจเมื่อ 11 ธ.ค. 2569
export const OFFICE_PIN_PRESETS = [
  {
    id: 'chula-book-center',
    name: 'Chula Book Center ชั้น 17 อาคารวิทยกิตติ์',
    address:
      'Chula Book Center, 17th Floor, Wittayakit Building, Phaya Thai Rd, Wang Mai, Pathum Wan, Bangkok 10330',
    lat: 13.743613,
    lng: 100.532953,
  },
]

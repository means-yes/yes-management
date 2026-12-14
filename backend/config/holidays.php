<?php

// ADR-0007: แหล่งวันหยุดราชการไทยสำหรับนำเข้าอัตโนมัติ (ปฏิทินสาธารณะของ Google) ไม่ใช่ความลับ
return [
    'feed_url' => env('HOLIDAY_FEED_URL') ?: 'https://calendar.google.com/calendar/ical/th.th%23holiday%40group.v.calendar.google.com/public/basic.ics',
    'timeout_seconds' => 20,
];

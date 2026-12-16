<?php

namespace App\Support\Employees;

use App\Exceptions\ApiException;
use App\Models\Employee;

/**
 * รหัสพนักงาน YES + เลขสุ่ม 3 หลัก ใช้ร่วมกันทั้ง 2 บริษัท (test-plan E1)
 * สุ่มจากเลขที่ยังไม่มีแถวใน employees ซึ่งรวมรหัสของผู้ลาออก รหัสของผู้ลาออกจึงไม่ถูกนำไปให้คนอื่น (E2)
 * พนักงานที่ Super admin ลบถาวรไม่มีแถวเหลือ รหัสนั้นจึงกลับมาสุ่มได้ (FD6)
 */
class EmployeeCode
{
    public const PREFIX = 'YES';

    public static function next(): string
    {
        $used = Employee::query()->where('employee_code', 'like', self::PREFIX.'%')->pluck('employee_code')->flip();
        $free = array_values(array_filter(
            array_map(fn (int $n) => self::PREFIX.str_pad((string) $n, 3, '0', STR_PAD_LEFT), range(0, 999)),
            fn (string $code) => ! $used->has($code),
        ));

        if ($free === []) {
            throw new ApiException(409, 'EMPLOYEE_CODE_EXHAUSTED', 'รหัสพนักงานรูปแบบ YES + 3 หลักถูกใช้ครบ 1,000 รหัสแล้ว กรุณาติดต่อผู้ดูแลระบบ');
        }

        return $free[random_int(0, count($free) - 1)];
    }
}

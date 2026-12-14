<?php

namespace App\Http\Requests\Auth;

use App\Support\PasswordRules;
use Illuminate\Foundation\Http\FormRequest;

class ResetPasswordRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'token' => ['required', 'string'],
            'email' => ['required', 'string', 'email'],
            'password' => PasswordRules::for($this->input('email')),
        ];
    }

    public function messages(): array
    {
        return [
            'token.required' => 'ลิงก์ตั้งรหัสผ่านไม่ถูกต้อง',
            'email.required' => 'กรุณากรอกอีเมล',
            'email.email' => 'รูปแบบอีเมลไม่ถูกต้อง',
        ] + PasswordRules::messages();
    }
}

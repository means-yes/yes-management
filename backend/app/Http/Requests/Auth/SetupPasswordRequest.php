<?php

namespace App\Http\Requests\Auth;

use App\Models\User;
use App\Support\PasswordRules;
use Illuminate\Foundation\Http\FormRequest;

class SetupPasswordRequest extends FormRequest
{
    public function rules(): array
    {
        $email = User::query()->whereKey($this->integer('user'))->value('email');

        return [
            'user' => ['required', 'integer'],
            'hash' => ['required', 'string'],
            'expires' => ['required', 'integer'],
            'signature' => ['required', 'string'],
            'password' => PasswordRules::for($email),
        ];
    }

    public function messages(): array
    {
        $invalidLink = 'ลิงก์ตั้งรหัสผ่านไม่ถูกต้อง';

        return [
            'user.required' => $invalidLink,
            'hash.required' => $invalidLink,
            'expires.required' => $invalidLink,
            'signature.required' => $invalidLink,
        ] + PasswordRules::messages();
    }
}

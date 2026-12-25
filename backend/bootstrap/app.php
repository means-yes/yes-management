<?php

use App\Exceptions\ApiException;
use App\Http\Middleware\EnsureAccountIsActive;
use App\Http\Middleware\EnsureUserHasRole;
use App\Http\Middleware\EnsureUserIsApprover;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // ADR-0003: React เรียก API ผ่าน cookie ของ Sanctum แบบ SPA
        $middleware->statefulApi();

        // NGINX อยู่หน้า Laravel ต้องเชื่อ header ของ proxy เพื่ออ่าน IP จริงของผู้ใช้ตอน check in (test-plan C5)
        // ตอนติดตั้งเซิร์ฟเวอร์จริง ให้เปลี่ยน '*' เป็น IP ของ NGINX
        $middleware->trustProxies(at: '*');

        // คำขอ /api/* ที่ยังไม่เข้าสู่ระบบต้องได้ 401 ตาม ADR-0004 เสมอ แม้ไม่ได้ขอ JSON (เช่น เปิดไฟล์แนบในแท็บใหม่)
        // ไม่ redirect ไป route login ซึ่ง Laravel ไม่มี (หน้า login อยู่ฝั่ง React) มิฉะนั้นได้ 500
        $middleware->redirectGuestsTo(fn (Request $request) => $request->is('api/*') ? null : '/login');

        $middleware->alias([
            'account.active' => EnsureAccountIsActive::class,
            'role' => EnsureUserHasRole::class,
            'approver' => EnsureUserIsApprover::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // ApiException คือ error ที่ตั้งใจตอบผู้ใช้ เช่น รหัสผ่านผิด จึงไม่ต้องบันทึกลง log
        $exceptions->dontReport([ApiException::class]);

        // ADR-0004: ทุก error ของ API ตอบเป็น { message, code, errors }
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson()
        );

        $exceptions->render(function (Throwable $e, Request $request) {
            if (! ($request->is('api/*') || $request->expectsJson())) {
                return null;
            }

            [$status, $code, $message, $errors] = match (true) {
                $e instanceof ApiException => [$e->status, $e->errorCode, $e->getMessage(), $e->errors ?: null],
                $e instanceof ValidationException => [422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', $e->errors()],
                $e instanceof AuthenticationException => [401, 'UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนใช้งาน', null],
                $e instanceof AuthorizationException,
                $e instanceof AccessDeniedHttpException => [403, 'FORBIDDEN', 'ท่านไม่มีสิทธิ์ดำเนินการนี้', null],
                $e instanceof ModelNotFoundException,
                $e instanceof NotFoundHttpException => [404, 'NOT_FOUND', 'ไม่พบข้อมูลที่ต้องการ', null],
                // Laravel แปลง TokenMismatchException เป็น HttpException 419 ก่อนถึงตัวจัดการนี้ จึงต้องตรวจทั้ง 2 แบบ
                $e instanceof TokenMismatchException,
                $e instanceof HttpExceptionInterface && $e->getStatusCode() === 419 => [419, 'CSRF_TOKEN_MISMATCH', 'หน้าเว็บหมดอายุหรือไม่มีรหัสป้องกัน CSRF กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง', null],
                $e instanceof ThrottleRequestsException => [429, 'TOO_MANY_REQUESTS', 'มีการเรียกใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', null],
                $e instanceof HttpExceptionInterface && $e->getStatusCode() === 405 => [405, 'METHOD_NOT_ALLOWED', 'ไม่รองรับวิธีเรียกนี้สำหรับที่อยู่นี้', null],
                // คำขอใหญ่กว่า post_max_size ของ PHP (เช่น แนบหลายไฟล์พร้อมกัน)
                $e instanceof HttpExceptionInterface && $e->getStatusCode() === 413 => [413, 'PAYLOAD_TOO_LARGE', 'ไฟล์ที่ส่งมีขนาดรวมใหญ่เกินกำหนด กรุณาลดขนาดหรือจำนวนไฟล์แล้วลองอีกครั้ง', null],
                // ข้อความของ HttpException อื่นเป็นภาษาอังกฤษจาก Laravel จึงใช้ข้อความภาษาไทยกลางแทน
                $e instanceof HttpExceptionInterface => [$e->getStatusCode(), 'HTTP_ERROR', 'ระบบไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง', null],
                default => [500, 'SERVER_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง', null],
            };

            // ห้ามส่งรายละเอียดภายในของระบบให้ผู้ใช้ (ADR-0004) ยกเว้นตอนพัฒนาที่เปิด APP_DEBUG
            $body = array_filter([
                'message' => $message,
                'code' => $code,
                'errors' => $errors,
                'debug' => $status === 500 && config('app.debug') ? $e->getMessage() : null,
            ], fn ($value) => $value !== null);

            return response()->json($body, $status);
        });
    })->create();

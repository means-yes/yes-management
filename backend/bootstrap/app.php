<?php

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
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // ADR-0004: ทุก error ของ API ตอบเป็น { message, code, errors }
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson()
        );

        $exceptions->render(function (Throwable $e, Request $request) {
            if (! ($request->is('api/*') || $request->expectsJson())) {
                return null;
            }

            [$status, $code, $message, $errors] = match (true) {
                $e instanceof ValidationException => [422, 'VALIDATION_FAILED', 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', $e->errors()],
                $e instanceof AuthenticationException => [401, 'UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนใช้งาน', null],
                $e instanceof AuthorizationException,
                $e instanceof AccessDeniedHttpException => [403, 'FORBIDDEN', 'ท่านไม่มีสิทธิ์ดำเนินการนี้', null],
                $e instanceof ModelNotFoundException,
                $e instanceof NotFoundHttpException => [404, 'NOT_FOUND', 'ไม่พบข้อมูลที่ต้องการ', null],
                $e instanceof TokenMismatchException => [419, 'CSRF_TOKEN_MISMATCH', 'หน้าเว็บหมดอายุ กรุณาลองใหม่อีกครั้ง', null],
                $e instanceof ThrottleRequestsException => [429, 'TOO_MANY_REQUESTS', 'มีการเรียกใช้งานถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', null],
                $e instanceof HttpExceptionInterface => [$e->getStatusCode(), 'HTTP_ERROR', $e->getMessage() ?: 'ระบบไม่สามารถดำเนินการได้', null],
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

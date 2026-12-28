{{-- แม่แบบอีเมล HTML อิงดีไซน์ yes-email-templates.html · ใช้ตารางและ inline style รองรับ Outlook / Gmail --}}
@php
    $accent = $brand['headerColor'] ?? '#F01614';
    $btnColor = $brand['buttonColor'] ?? $accent;
    $btnRadius = $brand['buttonRadius'] ?? 0;
    $bgColor = $brand['backgroundColor'] ?? '#F4F5F7';
    $textColor = $brand['textColor'] ?? '#1F2937';
    $fontSize = $brand['fontSize'] ?? 15;
    $meta = $meta ?? [];
    $badgeText = $meta['badge'] ?? $strip ?? null;
    $preheaderText = $meta['preheader'] ?? ($introLines[0] ?? $subject ?? '');
    $statusLabel = $meta['statusLabel'] ?? null;
    $statusColor = $meta['statusColor'] ?? '#9A3412';
    $headline = $meta['headline'] ?? null;
    $subheadline = $meta['subheadline'] ?? null;
    $showDefaultName = $brandName !== 'Yes Attendance';
@endphp
<!DOCTYPE html>
<html lang="th">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light only">
    <title>{{ $subject }}</title>
    <style>:root{color-scheme:light only}@media (max-width:480px){.pad{padding:20px 18px 28px !important}}</style>
</head>
<body style="margin:0;padding:0;background:{{ $bgColor }};color:{{ $textColor }};font-family:'Noto Sans Thai','Sarabun','Leelawadee UI',Tahoma,Arial,sans-serif;line-height:1.6;">
@if ($preheaderText)
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">{{ $preheaderText }}</div>
@endif
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{{ $bgColor }}" style="background:{{ $bgColor }};">
    <tr>
        <td align="center" style="padding:24px 12px;">
            <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
                <tr>
                    <td class="pad" bgcolor="#FFFFFF" style="background:#FFFFFF;border-left:8px solid {{ $accent }};padding:24px 40px 36px;">
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                            {{-- Header: โลโก้ 32x32 + ชื่อระบบ / ชื่อบริษัท --}}
                            <tr>
                                <td style="padding:0 0 22px;">
                                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                        <tr>
                                            @if ($brandLogo)
                                                <td width="32" valign="middle">
                                                    <img src="{{ $message->embedData($brandLogo['content'], $brandLogo['name'], $brandLogo['mime']) }}" alt="{{ $brandName }}" width="32" height="32" style="display:block;border:0;border-radius:6px;">
                                                </td>
                                            @endif
                                            <td valign="middle" style="{{ $brandLogo ? 'padding-left:10px;' : '' }}font-size:14px;color:{{ $textColor }};">
                                                <b>Yes Attendance</b>@if ($showDefaultName) <span style="color:#667085;">&nbsp;/&nbsp; {{ $brandName }}</span>@endif
                                            </td>
                                        </tr>
                                    </table>
                                </td>
                            </tr>

                            {{-- Category Badge --}}
                            @if ($badgeText)
                                <tr>
                                    <td style="padding:0 0 14px;">
                                        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                                            <tr>
                                                <td bgcolor="{{ $accent }}" style="background:{{ $accent }};border-radius:6px;padding:8px 18px;color:#FFFFFF;font-size:20px;font-weight:700;line-height:1.4;">{{ $badgeText }}</td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                            @endif

                            {{-- Hero Status & Headline (แสดงเมื่อมี meta) --}}
                            @if ($statusLabel || $headline || $subheadline)
                                <tr>
                                    <td style="padding:0 0 20px;">
                                        @if ($statusLabel)
                                            <div style="font-size:34px;font-weight:700;line-height:1.3;color:{{ $statusColor }};">{{ $statusLabel }} &#9679;</div>
                                        @endif
                                        @if ($headline)
                                            <h1 style="margin:6px 0 2px;font-size:18px;line-height:1.55;color:{{ $textColor }};">{{ $headline }}</h1>
                                        @endif
                                        @if ($subheadline)
                                            <div style="font-size:15px;"><b>{{ $subheadline }}</b></div>
                                        @endif
                                    </td>
                                </tr>
                            @endif

                            {{-- Ticket / Dashed Summary Box (introLines) --}}
                            @if (! empty($introLines))
                                <tr>
                                    <td style="padding:0 0 24px;">
                                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                            <tr>
                                                <td style="border-top:2px dashed {{ $accent }};border-bottom:2px dashed {{ $accent }};padding:18px 0;color:{{ $textColor }};font-size:{{ $fontSize }}px;line-height:1.65;">
                                                    @foreach ($introLines as $idx => $line)
                                                        <div style="{{ $idx === 0 ? 'font-size:17px;font-weight:700;' : 'font-size:15px;color:#374151;' }}{{ $idx < count($introLines) - 1 ? 'padding-bottom:8px;' : '' }}">{{ $line }}</div>
                                                    @endforeach
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                            @endif

                            {{-- Greeting & Outro --}}
                            <tr>
                                <td style="padding:0 0 24px;font-size:{{ $fontSize }}px;color:{{ $textColor }};">
                                    <div>{{ $greeting }}</div>
                                    @foreach ($outroLines as $line)
                                        <div style="color:#667085;padding-top:6px;">{{ $line }}</div>
                                    @endforeach
                                </td>
                            </tr>

                            {{-- Full-width CTA Button --}}
                            @isset($actionText)
                                <tr>
                                    <td style="padding:0 0 14px;">
                                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                            <tr>
                                                <td align="center" bgcolor="{{ $btnColor }}" style="background:{{ $btnColor }};border-radius:{{ $btnRadius }}px;">
                                                    <a href="{{ $actionUrl }}" target="_blank" rel="noopener" style="display:block;padding:15px 24px;color:{{ $brand['buttonTextColor'] }};font-size:18px;font-weight:700;text-decoration:none;">{{ $actionText }}</a>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                                <tr>
                                    <td style="padding:0;">
                                        <div style="font-size:13px;color:#667085;line-height:1.6;">
                                            หากกดปุ่มไม่ได้ ให้คัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์<br>
                                            <a href="{{ $actionUrl }}" style="color:#B91010;word-break:break-all;">{{ $actionUrl }}</a>
                                        </div>
                                    </td>
                                </tr>
                            @endisset

                            {{-- Signature --}}
                            <tr>
                                <td style="padding:18px 0 0;">
                                    <div style="font-size:14px;color:#667085;">{!! nl2br(e($brand['signature'] ?? $salutation)) !!}</div>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
            <!--[if mso]></td></tr></table><![endif]-->

            {{-- Footer นอกการ์ดสีขาว --}}
            <div style="max-width:600px;padding-top:16px;font-size:13px;color:#667085;text-align:center;line-height:1.6;">
                @foreach ($brand['contact'] as $line)
                    <div>{{ $line }}</div>
                @endforeach
                อีเมลนี้ส่งโดยอัตโนมัติจากระบบ Yes Attendance กรุณาอย่าตอบกลับ<br>
                @if ($brand['footerText'] !== null)
                    {!! nl2br(e($brand['footerText'])) !!}
                @else
                    &copy; {{ now()->year }} {{ $brandName }}. All rights reserved.
                @endif
            </div>
        </td>
    </tr>
</table>
</body>
</html>

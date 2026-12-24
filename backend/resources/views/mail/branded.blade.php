{{-- แม่แบบอีเมล HTML · ใช้ตารางและ inline style เพราะ Outlook ไม่รองรับ flex และ Gmail ตัด style บางส่วน --}}
<!DOCTYPE html>
<html lang="th">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ $subject }}</title>
</head>
<body style="margin:0;padding:0;background-color:{{ $brand['backgroundColor'] }};font-family:'Sarabun','Leelawadee UI',Tahoma,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:{{ $brand['backgroundColor'] }};">
    <tr>
        <td align="center" style="padding:24px 12px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e2e5ea;">
                <tr>
                    <td align="{{ $brand['align'] }}" bgcolor="{{ $brand['headerColor'] }}" style="padding:24px;background-color:{{ $brand['headerColor'] }};color:{{ $brand['headerTextColor'] }};font-size:20px;font-weight:700;line-height:1.3;">
                        @if ($brandLogo)
                            <img src="{{ $message->embedData($brandLogo['content'], $brandLogo['name'], $brandLogo['mime']) }}" alt="{{ $brandName }}" width="{{ $brandLogo['width'] }}" height="{{ $brandLogo['height'] }}" style="display:block;border:0;margin:{{ ['left' => '0', 'right' => '0 0 0 auto'][$brand['align']] ?? '0 auto' }};">
                            @if ($brand['headerContent'] === 'both')
                                <div style="padding-top:8px;">{{ $brandName }}</div>
                            @endif
                        @else
                            {{ $brandName }}
                        @endif
                    </td>
                </tr>
                @if ($strip)
                    <tr>
                        <td align="center" style="padding:8px 16px;border-bottom:1px solid #eceef1;color:#667085;font-size:12px;font-weight:600;letter-spacing:0.4px;">{{ $strip }}</td>
                    </tr>
                @endif
                <tr>
                    <td style="padding:28px 24px;color:{{ $brand['textColor'] }};font-size:{{ $brand['fontSize'] }}px;line-height:1.7;">
                        <p style="margin:0 0 12px;font-weight:700;">{{ $greeting }}</p>
                        @foreach ($introLines as $line)
                            <p style="margin:0 0 12px;">{{ $line }}</p>
                        @endforeach
                        @isset($actionText)
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                <tr>
                                    <td align="center" style="padding:12px 0 24px;">
                                        <table role="presentation" @if ($brand['buttonFull']) width="100%" @endif cellpadding="0" cellspacing="0" border="0">
                                            <tr>
                                                <td align="center" bgcolor="{{ $brand['buttonColor'] }}" style="background-color:{{ $brand['buttonColor'] }};border-radius:{{ $brand['buttonRadius'] }}px;">
                                                    <a href="{{ $actionUrl }}" target="_blank" rel="noopener" style="display:{{ $brand['buttonFull'] ? 'block' : 'inline-block' }};padding:12px 24px;color:{{ $brand['buttonTextColor'] }};font-size:{{ $brand['fontSize'] }}px;font-weight:600;text-decoration:none;">{{ $actionText }}</a>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                            </table>
                        @endisset
                        @foreach ($outroLines as $line)
                            <p style="margin:0 0 12px;">{{ $line }}</p>
                        @endforeach
                        <p style="margin:0 0 20px;">{!! nl2br(e($brand['signature'] ?? $salutation)) !!}</p>
                        @isset($actionText)
                            <p style="margin:0 0 20px;color:#667085;font-size:12px;line-height:1.6;">หากกดปุ่ม "{{ $actionText }}" ไม่ได้ กรุณาคัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์<br><a href="{{ $actionUrl }}" style="color:#667085;word-break:break-all;">{{ $actionUrl }}</a></p>
                        @endisset
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                                <td style="padding:10px 14px;background-color:#f8f9fb;border:1px solid #e2e5ea;color:#667085;font-size:12px;">อีเมลฉบับนี้ส่งจากระบบอัตโนมัติ กรุณาอย่าตอบกลับ</td>
                            </tr>
                        </table>
                    </td>
                </tr>
                <tr>
                    <td align="center" style="padding:12px 24px;background-color:#f8f9fb;border-top:1px solid #eceef1;color:#667085;font-size:12px;">
                        @foreach ($brand['contact'] as $line)
                            <div style="padding-bottom:4px;">{{ $line }}</div>
                        @endforeach
                        @if ($brand['footerText'] !== null)
                            {!! nl2br(e($brand['footerText'])) !!}
                        @else
                            &copy; {{ now()->year }} {{ $brandName }}. All rights reserved.
                        @endif
                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>

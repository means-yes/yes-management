{{-- ฉบับข้อความล้วน ไม่ escape เพราะไม่ใช่ HTML และลิงก์ที่มี & จะเสีย --}}
{!! $brandName !!}

{!! $greeting !!}

@foreach ($introLines as $line)
{!! $line !!}

@endforeach
@isset($actionText)
{!! $actionText !!}: {!! $actionUrl !!}

@endisset
@foreach ($outroLines as $line)
{!! $line !!}

@endforeach
{!! $brand['signature'] ?? $salutation !!}

อีเมลฉบับนี้ส่งจากระบบอัตโนมัติ กรุณาอย่าตอบกลับ
@foreach ($brand['contact'] as $line)
{!! $line !!}
@endforeach
@if ($brand['footerText'] !== null)
{!! $brand['footerText'] !!}
@endif

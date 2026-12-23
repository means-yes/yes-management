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
{!! $salutation !!}

อีเมลฉบับนี้ส่งจากระบบอัตโนมัติ กรุณาอย่าตอบกลับ

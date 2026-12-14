# เปิดระบบสำหรับพัฒนาในคำสั่งเดียว: MySQL -> migrate + seed -> Laravel (port 8000) -> Vite (port 5173) -> Queue worker แล้วเปิดเบราว์เซอร์
# วิธีใช้: ดับเบิลคลิก dev.bat ที่ root ของ repo หรือรัน .\dev.bat ใน Terminal
# ตัวที่เปิดอยู่แล้วจะข้ามไป จึงรันซ้ำได้โดยไม่เปิดซ้อน (ยกเว้น Queue worker แบบเดิมที่ใช้ queue:listen จะถูกปิดแล้วเปิดแบบใหม่แทน)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

# อ่าน PATH ล่าสุดจาก Windows ทุกครั้ง เพราะ Terminal ที่เปิดไว้ก่อนติดตั้ง PHP หรือ MySQL
# (รวมถึง Terminal ใน VS Code ที่เปิดค้างไว้) ยังถือ PATH เก่า จึงหาคำสั่งไม่เจอ
$env:Path = @(
    [Environment]::GetEnvironmentVariable('Path', 'Machine'),
    [Environment]::GetEnvironmentVariable('Path', 'User'),
    $env:Path
) -join ';'

# ตรวจทั้ง IPv4 และ IPv6 เพราะ Vite รับที่ ::1 ส่วน Laravel และ MySQL รับที่ 127.0.0.1
function Test-Port([int]$port) {
    foreach ($address in @([System.Net.IPAddress]::Loopback, [System.Net.IPAddress]::IPv6Loopback)) {
        $client = New-Object System.Net.Sockets.TcpClient($address.AddressFamily)
        try {
            $connect = $client.BeginConnect($address, $port, $null, $null)
            if ($connect.AsyncWaitHandle.WaitOne(300) -and $client.Connected) { return $true }
        } catch {
        } finally { $client.Close() }
    }
    return $false
}

function Wait-Port([int]$port, [int]$seconds) {
    for ($i = 0; $i -lt $seconds; $i++) {
        if (Test-Port $port) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

function Assert-Command([string]$name, [string]$hint) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        Write-Host "ไม่พบคำสั่ง $name : $hint" -ForegroundColor Red
        Write-Host 'ดูหัวข้อ "การติดตั้ง" และ "ปัญหาที่พบบ่อย" ใน README.md' -ForegroundColor Red
        Read-Host 'กด Enter เพื่อปิด'
        exit 1
    }
}

Assert-Command 'php' 'ยังไม่ได้ติดตั้ง PHP หรือยังไม่ได้เพิ่มลง PATH (ถ้าเพิ่งเพิ่ม ให้เปิด Terminal ใหม่)'
Assert-Command 'npm' 'ยังไม่ได้ติดตั้ง Node.js'

foreach ($file in @('backend\.env', 'frontend\.env')) {
    if (-not (Test-Path (Join-Path $root $file))) {
        Write-Host "ไม่พบ $file ให้สร้างจาก .env.example ตามหัวข้อ `"การติดตั้ง`" ใน README.md" -ForegroundColor Red
        Read-Host 'กด Enter เพื่อปิด'
        exit 1
    }
}

# 1. MySQL
if (Test-Port 3306) {
    Write-Host '[1/5] MySQL ทำงานอยู่แล้ว (port 3306)' -ForegroundColor Green
} else {
    $mysqld = Get-Command mysqld -ErrorAction SilentlyContinue
    if (-not $mysqld) {
        Write-Host '[1/5] ไม่พบ MySQL ที่ port 3306 และไม่พบคำสั่ง mysqld ใน PATH ให้เปิด MySQL เองแล้วรันใหม่' -ForegroundColor Red
        Read-Host 'กด Enter เพื่อปิด'
        exit 1
    }
    # my.ini อยู่โฟลเดอร์เดียวกับ bin ของ MySQL (ดู README หัวข้อ "ตั้งค่า MySQL")
    $myIni = Join-Path (Split-Path -Parent (Split-Path -Parent $mysqld.Source)) 'my.ini'
    $mysqlArgs = if (Test-Path $myIni) { @("--defaults-file=`"$myIni`"") } else { @() }
    Write-Host '[1/5] กำลังเปิด MySQL...' -ForegroundColor Yellow
    Start-Process -FilePath $mysqld.Source -ArgumentList $mysqlArgs -WindowStyle Minimized
    if (-not (Wait-Port 3306 30)) {
        Write-Host 'MySQL ไม่ตอบใน 30 วินาที ตรวจว่า port 3306 ถูกโปรแกรมอื่นใช้อยู่หรือไม่ (เช่น XAMPP)' -ForegroundColor Red
        Read-Host 'กด Enter เพื่อปิด'
        exit 1
    }
    Write-Host '      MySQL พร้อมแล้ว' -ForegroundColor Green
}

# 2. อัปเดตฐานข้อมูลบนเครื่องให้ตรงกับโค้ดล่าสุด (ตารางใหม่และข้อมูลสมมติจาก seeder หลัง merge)
# seeder ทุกตัวรันซ้ำได้โดยไม่สร้างข้อมูลซ้ำ (tests/Feature/Employees/EmployeeSeederTest) จึงรันทุกครั้งที่เปิดระบบได้
# ไม่ใส่ --force เพื่อให้ Laravel ถามก่อนเสมอถ้า .env ตั้ง APP_ENV=production ป้องกันการรันกับฐานข้อมูลจริงโดยไม่ตั้งใจ
Write-Host '[2/5] กำลังอัปเดตฐานข้อมูล (migrate + seed)...' -ForegroundColor Yellow
Push-Location (Join-Path $root 'backend')
try {
    php artisan migrate
    $migrateOk = $LASTEXITCODE -eq 0
    if ($migrateOk) { php artisan db:seed }
    if ($migrateOk -and $LASTEXITCODE -eq 0) {
        Write-Host '      ฐานข้อมูลเป็นปัจจุบันแล้ว' -ForegroundColor Green
    } else {
        Write-Host '      อัปเดตฐานข้อมูลไม่สำเร็จ ดูข้อความ error ด้านบน ระบบจะเปิดต่อด้วยฐานข้อมูลเดิม' -ForegroundColor Red
    }
} finally { Pop-Location }

# 3. Laravel
if (Test-Port 8000) {
    Write-Host '[3/5] Backend ทำงานอยู่แล้ว (port 8000)' -ForegroundColor Green
} else {
    Write-Host '[3/5] กำลังเปิด Backend (Laravel) ในหน้าต่างใหม่...' -ForegroundColor Yellow
    Start-Process powershell -WorkingDirectory (Join-Path $root 'backend') -ArgumentList @(
        '-NoExit', '-Command',
        "`$Host.UI.RawUI.WindowTitle = 'Yes Web Management - Backend :8000'; php artisan serve --port=8000"
    )
    if (-not (Wait-Port 8000 30)) {
        Write-Host 'Backend ไม่ตอบใน 30 วินาที ดูข้อความ error ในหน้าต่าง Backend' -ForegroundColor Red
    }
}

# 4. Vite
if (Test-Port 5173) {
    Write-Host '[4/5] Frontend ทำงานอยู่แล้ว (port 5173)' -ForegroundColor Green
} else {
    $frontend = Join-Path $root 'frontend'
    if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
        Write-Host '      ยังไม่มี node_modules กำลังรัน npm install...' -ForegroundColor Yellow
        Push-Location $frontend; npm install; Pop-Location
    }
    Write-Host '[4/5] กำลังเปิด Frontend (Vite) ในหน้าต่างใหม่...' -ForegroundColor Yellow
    Start-Process powershell -WorkingDirectory $frontend -ArgumentList @(
        '-NoExit', '-Command',
        "`$Host.UI.RawUI.WindowTitle = 'Yes Web Management - Frontend :5173'; npm run dev -- --strictPort"
    )
    if (-not (Wait-Port 5173 30)) {
        Write-Host 'Frontend ไม่ตอบใน 30 วินาที ดูข้อความ error ในหน้าต่าง Frontend' -ForegroundColor Red
    }
}

# 5. Queue worker: อีเมลของระบบ (ตั้งรหัสผ่าน ลืมรหัสผ่าน แจ้งเตือน) ส่งผ่าน queue จะไม่ถูกส่งถ้าไม่มีตัวนี้
# ใช้ลูป queue:work --stop-when-empty แทน queue:listen เพราะ queue:listen อ่าน .env ครั้งเดียวตอนเริ่ม
# แล้วส่งค่าเดิมต่อให้ทุกงานผ่าน environment ของ process (ค่าใน environment ชนะ .env) แก้ .env แล้วอีเมลจึงยังใช้ค่าเก่า
# เช่น ยังส่งลง laravel.log ทั้งที่ตั้ง MAIL_MAILER=smtp แล้ว ส่วนลูปนี้เริ่ม php ใหม่จาก PowerShell ทุกรอบ
# จึงอ่าน .env และโค้ดล่าสุดเสมอ ไม่ต้องรีสตาร์ตหลังแก้ .env
$workerTitle = 'Yes Web Management - Queue worker'
$workerLoop = 'queue:work --stop-when-empty'

function Stop-ProcessTree([int]$processId) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId = $processId" -ErrorAction SilentlyContinue |
        ForEach-Object { Stop-ProcessTree $_.ProcessId }
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
}

$processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
$current = $processes | Where-Object {
    $_.Name -eq 'powershell.exe' -and $_.CommandLine -match [regex]::Escape($workerTitle) -and $_.CommandLine -match [regex]::Escape($workerLoop)
}
if ($current) {
    Write-Host '[5/5] Queue worker ทำงานอยู่แล้ว (อ่าน .env ล่าสุดเองทุกรอบ)' -ForegroundColor Green
} else {
    # worker แบบเดิม (queue:listen หรือ queue:work ที่ทำงานค้างยาว) ยังถือค่า .env เก่า ต้องปิดก่อน ไม่ให้สองตัวแย่งงานกัน
    $staleWindows = @($processes | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -match [regex]::Escape($workerTitle) })
    $staleWorkers = @($processes | Where-Object {
        $_.Name -eq 'php.exe' -and $_.CommandLine -match 'queue:(work|listen)' -and $_.CommandLine -notmatch 'stop-when-empty'
    })
    if ($staleWindows.Count -gt 0 -or $staleWorkers.Count -gt 0) {
        Write-Host '[5/5] ปิด Queue worker แบบเดิมที่อาจใช้ค่า .env เก่า...' -ForegroundColor Yellow
        foreach ($p in $staleWindows + $staleWorkers) { Stop-ProcessTree $p.ProcessId }
    }
    Write-Host '[5/5] กำลังเปิด Queue worker ในหน้าต่างใหม่...' -ForegroundColor Yellow
    Start-Process powershell -WorkingDirectory (Join-Path $root 'backend') -ArgumentList @(
        '-NoExit', '-Command',
        "`$Host.UI.RawUI.WindowTitle = '$workerTitle'; while (`$true) { php artisan $workerLoop --tries=3; Start-Sleep -Seconds 3 }"
    )
}

# ตรวจว่า React ต่อกับ API ได้จริง ก่อนเปิดเบราว์เซอร์
try {
    $health = Invoke-RestMethod -Uri 'http://localhost:5173/api/v1/health' -TimeoutSec 10
    Write-Host "พร้อมใช้งาน: API ตอบ $($health.status) เวลา $($health.time)" -ForegroundColor Green
} catch {
    Write-Host "เปิดครบแล้ว แต่เรียก API ผ่าน Vite ไม่สำเร็จ: $($_.Exception.Message)" -ForegroundColor Red
}

Start-Process 'http://localhost:5173'
Write-Host ''
Write-Host 'ปิดระบบ: ปิดหน้าต่าง Backend, Frontend และ Queue worker (หรือกด Ctrl + C ในหน้าต่างนั้น)'
Write-Host 'MySQL ยังเปิดต่อจนกว่าจะปิดเครื่องหรือสั่ง mysqladmin -u root -p shutdown'

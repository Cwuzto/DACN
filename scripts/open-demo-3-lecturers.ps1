<#
.SYNOPSIS
    Mo 3 cua so trinh duyet tach biet profile cho 3 Giang vien Hoi dong 02 khi demo truc tiep.
.DESCRIPTION
    Moi giang vien dung 1 thu muc --user-data-dir rieng trong %TEMP% de tranh xung dot
    BroadcastChannel('dacn_auth_sync') va localStorage/sessionStorage khi dang nhap song song.
#>

[CmdletBinding()]
param(
    [string]$BaseUrl = 'https://doanvcns-tdmu.tech/login'
)

$ErrorActionPreference = 'Stop'

function Find-BrowserExecutable {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LocalAppData 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe')
    )

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }

    throw 'Khong tim thay Google Chrome hoac Microsoft Edge tren may.'
}

function Get-WorkingArea {
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
        $area = [System.Windows.Forms.SystemInformation]::WorkingArea
        if ($area.Width -ge 900 -and $area.Height -ge 600) {
            return @{ Left = $area.Left; Top = $area.Top; Width = $area.Width; Height = $area.Height }
        }
    } catch {
        # Fallback cho moi truong khong ho tro WinForms
    }
    return @{ Left = 0; Top = 0; Width = 1920; Height = 1040 }
}

$browserExe = Find-BrowserExecutable
$workArea = Get-WorkingArea
$winWidth = [Math]::Floor($workArea.Width / 3)
$winHeight = $workArea.Height

$profiles = @(
    @{
        Index = 1
        Role = 'Chu tich HD 02 (CHAIRMAN)'
        Name = 'TS. Nguyen Thi Hong'
        Email = 'hongnt@tdmu.edu.vn'
        Password = 'lecturer123'
        Dir = (Join-Path $env:TEMP 'dacn-demo-chair')
        X = $workArea.Left
    },
    @{
        Index = 2
        Role = 'Thu ky HD 02 (SECRETARY)'
        Name = 'ThS. Tran Phuoc Duc'
        Email = 'ductp@tdmu.edu.vn'
        Password = 'lecturer123'
        Dir = (Join-Path $env:TEMP 'dacn-demo-secretary')
        X = $workArea.Left + $winWidth
    },
    @{
        Index = 3
        Role = 'Phan bien HD 02 (REVIEWER)'
        Name = 'ThS. Nguyen Kim Duy'
        Email = 'duynk@tdmu.edu.vn'
        Password = 'lecturer123'
        Dir = (Join-Path $env:TEMP 'dacn-demo-reviewer')
        X = $workArea.Left + ($winWidth * 2)
    }
)

Write-Host ''
Write-Host '=== MO 3 CUA SO DEMO GIANG VIEN HOI DONG 02 (TACH PROFILE) ===' -ForegroundColor Cyan
Write-Host "Trinh duyet: $browserExe"
Write-Host "URL:        $BaseUrl"
Write-Host ''

foreach ($p in $profiles) {
    New-Item -ItemType Directory -Path $p.Dir -Force | Out-Null

    $args = @(
        "--user-data-dir=$($p.Dir)",
        '--new-window',
        '--no-first-run',
        '--no-default-browser-check',
        "--window-position=$($p.X),$($workArea.Top)",
        "--window-size=$winWidth,$winHeight",
        $BaseUrl
    )

    Start-Process -FilePath $browserExe -ArgumentList $args | Out-Null
    Write-Host ("[{0}] {1,-28} | {2,-21} | {3} / {4}" -f $p.Index, $p.Role, $p.Name, $p.Email, $p.Password) -ForegroundColor Green
}

Write-Host ''
Write-Host 'Luu y thao tac khi demo:' -ForegroundColor Yellow
Write-Host '  1. Dang nhap 3 tai khoan tren o 3 cua so tuong ung.'
Write-Host '  2. Vao menu "Cham diem bao ve" -> Chon SV "Ta Gia Bao (2224802010927)" -> Bam "Vao cham diem".'
Write-Host '  3. Ca 3 GV cham Rubric va bam "Nop & Khoa phieu" dong thoi.'
Write-Host '  4. Cua so [1] Chu tich HD 02 quay lai danh sach xac nhan 3/3 phieu -> Bam "Khoa so diem".'
Write-Host ''


# 배경 그림을 가운데 기준 16:9로 자르고, 가로가 MinWidth보다 작으면 키운다
# 사용: powershell -ExecutionPolicy Bypass -File scripts\fit-16x9.ps1 -In a.png -Out b.png [-MinWidth 1600]
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$MinWidth = 1600
)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path $In).Path)
$w = $src.Width; $h = $src.Height
if ($w / $h -gt 16 / 9) { $cw = [int][Math]::Round($h * 16 / 9); $ch = $h } else { $cw = $w; $ch = [int][Math]::Round($w * 9 / 16) }
$cx = [int](($w - $cw) / 2); $cy = [int](($h - $ch) / 2)
$ow = [Math]::Max($cw, $MinWidth); $oh = [int][Math]::Round($ow * 9 / 16)
$dst = New-Object System.Drawing.Bitmap($ow, $oh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $ow, $oh)), (New-Object System.Drawing.Rectangle($cx, $cy, $cw, $ch)), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose(); $src.Dispose()
$outFull = if ([System.IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path (Get-Location).Path $Out }
$dst.Save($outFull, [System.Drawing.Imaging.ImageFormat]::Png)
"$([System.IO.Path]::GetFileName($outFull)): 원본 ${w}x${h} -> ${ow}x${oh}"
$dst.Dispose()

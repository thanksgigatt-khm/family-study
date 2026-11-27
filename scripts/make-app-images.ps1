# image/ 원본 → 앱용 작은 그림 (assets/hanguksa/ch01/)
# 캐릭터·카드 틀: 긴 변 512px PNG(투명 유지) / 배경: 1280px JPEG
param([string]$Src = "image", [string]$Dst = "assets\hanguksa\ch01")
Add-Type -AssemblyName System.Drawing
$jpg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]82)
New-Item -ItemType Directory -Force $Dst | Out-Null
Get-ChildItem $Src -Filter *.png | ForEach-Object {
  $s = [System.Drawing.Bitmap]::FromFile($_.FullName)
  $isBg = $_.BaseName -like 'bg_*'
  $max = if ($isBg) { 1280 } else { 512 }
  $sc = [Math]::Min(1.0, $max / [Math]::Max($s.Width, $s.Height))
  $w = [int]($s.Width * $sc); $h = [int]($s.Height * $sc)
  $d = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($d)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($s, 0, 0, $w, $h); $g.Dispose(); $s.Dispose()
  $full = (Resolve-Path $Dst).Path
  if ($isBg) { $out = Join-Path $full ($_.BaseName + '.jpg'); $d.Save($out, $jpg, $ep) }
  else { $out = Join-Path $full ($_.BaseName + '.png'); $d.Save($out, [System.Drawing.Imaging.ImageFormat]::Png) }
  $d.Dispose()
  "{0}  {1}x{2}  {3:N0}KB" -f ([IO.Path]::GetFileName($out)), $w, $h, ((Get-Item $out).Length / 1KB)
}

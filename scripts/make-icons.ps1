# 홈 화면 아이콘: 해치 파랑 바탕 + 해치 얼굴 (안전 여백을 둬서 maskable로도 쓸 수 있게)
param([string]$Src = "image\char_guide_haechi.png", [string]$Dst = "assets\icons")
Add-Type -AssemblyName System.Drawing
$s = [System.Drawing.Bitmap]::FromFile((Resolve-Path $Src).Path)
foreach ($n in @(@('icon-512.png', 512), @('icon-192.png', 192), @('apple-touch-icon.png', 180))) {
  $size = $n[1]
  $d = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($d)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::FromArgb(255, 35, 70, 184))
  $inner = [int]($size * 0.80); $off = [int](($size - $inner) / 2)
  # 해치 그림의 윗부분(얼굴·갈기)을 크게
  $crop = New-Object System.Drawing.Rectangle(120, 20, 1014, 1014)
  $g.DrawImage($s, (New-Object System.Drawing.Rectangle($off, [int]($off * 1.1), $inner, $inner)), $crop, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $out = Join-Path (Resolve-Path $Dst).Path $n[0]
  $d.Save($out, [System.Drawing.Imaging.ImageFormat]::Png); $d.Dispose()
  "$($n[0]) ${size}px"
}
$s.Dispose()

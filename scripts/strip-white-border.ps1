# 투명 배경과 맞닿은 흰색·회색 테두리만 지운다 (캐릭터 안쪽 흰색은 건드리지 않음)
# 사용: powershell -ExecutionPolicy Bypass -File scripts\strip-white-border.ps1 -In a.png -Out b.png [-Size 1024]
# 원리: 투명 픽셀에서 시작해, 밝고(채도 낮은) 흰·회색 픽셀로만 번져 나가며 투명하게 만든다.
#       굵은 검은 외곽선에서 멈추므로 외곽선 안쪽의 흰색에는 닿지 않는다.
param(
  [Parameter(Mandatory = $true)][string]$In,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Size = 0,            # 0이면 크기 유지, 값이 있으면 정사각형으로 맞춤
  [int]$MinLight = 100,      # 이 밝기 이상이면 테두리 후보
  [int]$MaxChroma = 40       # 색 차이(최대-최소)가 이 값 이하면 흰·회색으로 봄
)
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class BorderStrip {
  public static int Run(Bitmap bmp, int minLight, int maxChroma) {
    int w = bmp.Width, h = bmp.Height;
    var rect = new Rectangle(0, 0, w, h);
    var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
    int stride = data.Stride;
    byte[] px = new byte[stride * h];
    Marshal.Copy(data.Scan0, px, 0, px.Length);
    var seen = new bool[w * h];
    var lightGone = new bool[w * h];
    var q = new Queue<int>();
    // 시작점: 거의 투명한 픽셀 전부
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int i = y * stride + x * 4;
      if (px[i + 3] < 16) { px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0; seen[y * w + x] = true; q.Enqueue(y * w + x); }
    }
    int removed = 0;
    int[] dx = { 1, -1, 0, 0 }, dy = { 0, 0, 1, -1 };
    while (q.Count > 0) {
      int p = q.Dequeue(); int x = p % w, y = p / w;
      for (int k = 0; k < 4; k++) {
        int nx = x + dx[k], ny = y + dy[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        int np = ny * w + nx; if (seen[np]) continue;
        int i = ny * stride + nx * 4;
        byte b = px[i], g = px[i + 1], r = px[i + 2];
        int mx = Math.Max(r, Math.Max(g, b)), mn = Math.Min(r, Math.Min(g, b));
        bool light = mn >= minLight && mx - mn <= maxChroma;
        bool faint = px[i + 3] < 128;   // 반투명 가장자리: 지나가기만 하고 밝을 때만 지움
        if (light || faint) {
          seen[np] = true; q.Enqueue(np);
          if (light) { lightGone[np] = true; if (px[i + 3] != 0) removed++; px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0; }
          else if (px[i + 3] < 16) { px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0; }
        }
      }
    }
    // 흰 테두리를 지운 자리 바로 옆의 반투명 픽셀(테두리 바깥 얇은 선)만 정리.
    // 흰 테두리가 없던 그림은 lightGone이 비어 있으므로 아무것도 바뀌지 않는다.
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int p = y * w + x, i = y * stride + x * 4;
      if (!seen[p] || px[i + 3] == 0 || px[i + 3] >= 128) continue;
      bool near = false;
      for (int k = 0; k < 4 && !near; k++) {
        int nx = x + dx[k], ny = y + dy[k];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && lightGone[ny * w + nx]) near = true;
      }
      if (near) { px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0; removed++; }
    }
    Marshal.Copy(px, 0, data.Scan0, px.Length);
    bmp.UnlockBits(data);
    return removed;
  }
}
"@
$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path $In).Path)
$bmp = New-Object System.Drawing.Bitmap($src.Width, $src.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.DrawImage($src, 0, 0, $src.Width, $src.Height); $g.Dispose(); $src.Dispose()
$removed = [BorderStrip]::Run($bmp, $MinLight, $MaxChroma)
if ($Size -gt 0 -and ($bmp.Width -ne $Size -or $bmp.Height -ne $Size)) {
  $dst = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($dst)
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($bmp, 0, 0, $Size, $Size); $g.Dispose(); $bmp.Dispose(); $bmp = $dst
}
$outFull = if ([System.IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path (Get-Location).Path $Out }
$bmp.Save($outFull, [System.Drawing.Imaging.ImageFormat]::Png)
"$([System.IO.Path]::GetFileName($outFull)): 테두리 픽셀 $removed 개 지움, $($bmp.Width)x$($bmp.Height)"
$bmp.Dispose()

# Regenerates the Android app icons from the whale tail in src/assets/logoNoBg.png.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\make-icons.ps1
#
# Windows only (uses System.Drawing); nothing to install.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$repo = Split-Path -Parent $PSScriptRoot
$res = Join-Path $repo 'android\app\src\main\res'
$cream = [System.Drawing.ColorTranslator]::FromHtml('#F5E9CF')

# ---------------------------------------------------------------- cut out the tail
$logo = New-Object System.Drawing.Bitmap (Join-Path $repo 'src\assets\logoNoBg.png')
$w = $logo.Width; $h = $logo.Height
# The tail is the one blue-purple area around this point; a cream outline separates it from the letters.
$seed = @([int]($w * 0.68), [int]($h * 0.32))
$inside = New-Object 'bool[]' ($w * $h)
$queue = New-Object 'System.Collections.Generic.Queue[int]'
$start = $seed[1] * $w + $seed[0]
$inside[$start] = $true
$queue.Enqueue($start)
$minX = $w; $minY = $h; $maxX = 0; $maxY = 0
while ($queue.Count -gt 0) {
  $i = $queue.Dequeue()
  $x = $i % $w; $y = [Math]::Floor($i / $w)
  if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
  if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
  foreach ($d in @(@(1, 0), @(-1, 0), @(0, 1), @(0, -1))) {
    $nx = $x + $d[0]; $ny = $y + $d[1]
    if ($nx -lt 0 -or $ny -lt 0 -or $nx -ge $w -or $ny -ge $h) { continue }
    $n = $ny * $w + $nx
    if ($inside[$n]) { continue }
    $p = $logo.GetPixel($nx, $ny)
    if ($p.A -gt 128 -and ($p.B - $p.R) -gt 15) { $inside[$n] = $true; $queue.Enqueue($n) }
  }
}
if ($maxX - $minX -lt $w * 0.2) { throw 'Could not find the tail in the logo.' }

# Copy it out, keeping a soft one-pixel edge.
$pad = 2
$tw = $maxX - $minX + 1 + 2 * $pad; $th = $maxY - $minY + 1 + 2 * $pad
$tail = New-Object System.Drawing.Bitmap $tw, $th
$white = New-Object System.Drawing.Bitmap $tw, $th
for ($y = $minY - 1; $y -le $maxY + 1; $y++) {
  for ($x = $minX - 1; $x -le $maxX + 1; $x++) {
    if ($x -lt 0 -or $y -lt 0 -or $x -ge $w -or $y -ge $h) { continue }
    $i = $y * $w + $x
    $alpha = 0
    if ($inside[$i]) { $alpha = 255; $colour = $logo.GetPixel($x, $y) }
    else {
      foreach ($d in @(-1, 1, (-$w), $w)) {
        $n = $i + $d
        if ($n -ge 0 -and $n -lt $inside.Length -and $inside[$n]) {
          $p = $logo.GetPixel($x, $y)
          # How far this edge pixel is from the cream outline towards the tail colour.
          $alpha = [int](255 * [Math]::Max(0, [Math]::Min(1, ($p.B - $p.R + 38) / 90)))
          $colour = $logo.GetPixel($n % $w, [Math]::Floor($n / $w))
          break
        }
      }
    }
    if ($alpha -gt 0) {
      $tx = $x - $minX + $pad; $ty = $y - $minY + $pad
      $tail.SetPixel($tx, $ty, [System.Drawing.Color]::FromArgb($alpha, $colour.R, $colour.G, $colour.B))
      $white.SetPixel($tx, $ty, [System.Drawing.Color]::FromArgb($alpha, 255, 255, 255))
    }
  }
}
$logo.Dispose()

# ---------------------------------------------------------------- drawing helpers
function New-Icon {
  param([int]$Size, [System.Drawing.Bitmap]$Art, [double]$Scale, [string]$Shape = 'none', [string]$Path)
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $brush = New-Object System.Drawing.SolidBrush $cream
  $m = [single]($Size * 0.04); $side = [single]($Size - 2 * $m)
  if ($Shape -eq 'circle') { $g.FillEllipse($brush, $m, $m, $side, $side) }
  elseif ($Shape -eq 'rounded') {
    $r = [single]($side * 0.4)
    $outline = New-Object System.Drawing.Drawing2D.GraphicsPath
    $outline.AddArc($m, $m, $r, $r, 180, 90)
    $outline.AddArc($m + $side - $r, $m, $r, $r, 270, 90)
    $outline.AddArc($m + $side - $r, $m + $side - $r, $r, $r, 0, 90)
    $outline.AddArc($m, $m + $side - $r, $r, $r, 90, 90)
    $outline.CloseFigure()
    $g.FillPath($brush, $outline)
  }
  elseif ($Shape -eq 'square') { $g.Clear($cream) }
  # Fit the tail into a box that is `Scale` of the icon, centred.
  $box = $Size * $Scale
  $ratio = [Math]::Min($box / $Art.Width, $box / $Art.Height)
  $dw = [single]($Art.Width * $ratio); $dh = [single]($Art.Height * $ratio)
  $g.DrawImage($Art, [single](($Size - $dw) / 2), [single](($Size - $dh) / 2), $dw, $dh)
  $g.Dispose()
  New-Item -ItemType Directory -Force (Split-Path -Parent $Path) | Out-Null
  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# density -> multiplier of the 48 dp launcher icon
$densities = [ordered]@{ mdpi = 1; hdpi = 1.5; xhdpi = 2; xxhdpi = 3; xxxhdpi = 4 }
foreach ($name in $densities.Keys) {
  $k = $densities[$name]
  $mip = Join-Path $res "mipmap-$name"
  # Android 7 and older.
  New-Icon -Size (48 * $k) -Art $tail -Scale 0.62 -Shape rounded -Path "$mip\ic_launcher.png"
  New-Icon -Size (48 * $k) -Art $tail -Scale 0.58 -Shape circle -Path "$mip\ic_launcher_round.png"
  # Android 8+: 108 dp layers; the art stays inside the 66 dp safe circle.
  New-Icon -Size (108 * $k) -Art $tail -Scale 0.44 -Path "$mip\ic_launcher_foreground.png"
  New-Icon -Size (108 * $k) -Art $white -Scale 0.44 -Path "$mip\ic_launcher_monochrome.png"
  # Status bar icon: white on transparent, 24 dp.
  New-Icon -Size (24 * $k) -Art $white -Scale 0.92 -Path (Join-Path $res "drawable-$name\ic_notification.png")
}
# Store listing icon.
New-Icon -Size 512 -Art $tail -Scale 0.64 -Shape square -Path (Join-Path $repo 'docs\store-icon.png')

$tail.Dispose(); $white.Dispose()
Write-Host 'Icons written.'

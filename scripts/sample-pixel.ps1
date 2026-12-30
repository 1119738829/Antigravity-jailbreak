param([string]$Png, [double]$X, [double]$Y, [int]$Radius = 6)
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($Png)
$bmp = New-Object System.Drawing.Bitmap $img
$cx = [int]$X; $cy = [int]$Y
$counts = @{}
for ($i = -$Radius; $i -le $Radius; $i++) {
  for ($j = -$Radius; $j -le $Radius; $j++) {
    $px = $cx + $i; $py = $cy + $j
    if ($px -lt 0 -or $py -lt 0 -or $px -ge $img.Width -or $py -ge $img.Height) { continue }
    $c = $bmp.GetPixel($px, $py)
    $hex = '{0:X2}{1:X2}{2:X2}' -f $c.R, $c.G, $c.B
    if ($counts.ContainsKey($hex)) { $counts[$hex]++ } else { $counts[$hex] = 1 }
  }
}
"size=$($img.Width)x$($img.Height) sample=($cx,$cy)"
$counts.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5 | ForEach-Object { "  #$($_.Key) x$($_.Value)" }
$bmp.Dispose(); $img.Dispose()

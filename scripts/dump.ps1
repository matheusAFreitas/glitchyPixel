param($dir)
Add-Type -AssemblyName System.Drawing
Get-ChildItem $dir -Filter *.png | Where-Object { $_.Name -match '^[0-9f]' } | ForEach-Object {
  $i=[System.Drawing.Image]::FromFile($_.FullName); $w=900; $h=[int]($i.Height*$w/$i.Width)
  $b=New-Object System.Drawing.Bitmap $i,$w,$h; $m=New-Object IO.MemoryStream
  $b.Save($m,[System.Drawing.Imaging.ImageFormat]::Jpeg)
  $t=[Convert]::ToBase64String($m.ToArray()); "IMG $($_.Name)"
  for($k=0;$k -lt $t.Length;$k+=4000){ "B64 "+$t.Substring($k,[Math]::Min(4000,$t.Length-$k)) }
}

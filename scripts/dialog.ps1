# Preenche o caminho numa janela nativa de abrir, salvar ou escolher pasta e confirma.
# Usado por e2e.js: dialog.ps1 "Abrir foto" C:\pasta\foto.jpg
param([string]$Title, [string]$File)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool Proc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Proc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Proc p, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  static string Text(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
  public static IntPtr Dialog(string title) {
    IntPtr r = IntPtr.Zero;
    EnumWindows((h, l) => { if (IsWindowVisible(h) && Class(h) == "#32770" && Text(h) == title) r = h; return true; }, IntPtr.Zero);
    return r;
  }
  // o campo do nome é o Edit visível de id 1148 (abrir), 1001 (salvar) ou 1152 (pasta)
  public static IntPtr NameField(IntPtr dlg) {
    IntPtr r = IntPtr.Zero;
    EnumChildWindows(dlg, (h, l) => {
      int id = GetDlgCtrlID(h);
      if (Class(h) == "Edit" && IsWindowVisible(h) && (id == 1148 || id == 1001 || id == 1152)) r = h;
      return true; }, IntPtr.Zero);
    return r;
  }
  public static List<string> Dump(IntPtr dlg) {
    var o = new List<string>();
    EnumChildWindows(dlg, (h, l) => { o.Add(Class(h) + " id=" + GetDlgCtrlID(h) + " visivel=" + IsWindowVisible(h) + " " + Text(h)); return true; }, IntPtr.Zero);
    return o;
  }
  // Tecla a tecla: a janela de salvar ignora um texto trocado de uma vez (WM_SETTEXT).
  public static void SetText(IntPtr h, string s) {
    SendMessage(h, 0x00B1, IntPtr.Zero, (IntPtr)(-1));                                                // EM_SETSEL, tudo
    foreach (char c in s) SendMessage(h, 0x0102, (IntPtr)c, (IntPtr)1);                               // WM_CHAR
  }
  public static void Ok(IntPtr dlg) { PostMessage(dlg, 0x0111, (IntPtr)1, IntPtr.Zero); }            // WM_COMMAND, IDOK
}
'@
$dlg = [IntPtr]::Zero
foreach ($i in 1..60) {
  Start-Sleep -Milliseconds 500
  $dlg = [W]::Dialog($Title)
  if ($dlg -eq [IntPtr]::Zero) { continue }
  Start-Sleep -Seconds 1
  $field = [W]::NameField($dlg)
  if ($field -eq [IntPtr]::Zero) { continue }
  [W]::SetText($field, $File)
  Start-Sleep -Milliseconds 700
  [W]::Ok($dlg)
  foreach ($j in 1..24) {
    Start-Sleep -Milliseconds 500
    if ([W]::Dialog($Title) -eq [IntPtr]::Zero) { exit 0 }
    if ($j % 6 -eq 0) { [W]::Ok($dlg) }   # a de pasta entra na que foi digitada no primeiro OK e so a escolhe no seguinte
  }
  break
}
Write-Output "nao consegui usar a janela '$Title' (achada: $dlg)"
if ($dlg -ne [IntPtr]::Zero) { [W]::Dump($dlg) }
exit 1

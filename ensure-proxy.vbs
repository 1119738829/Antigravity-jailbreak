' Hidden auto-heal entry for Windows Task Scheduler: ensures the divert proxy + watchdog are running.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
ps = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & base & "\start-proxy.ps1"""
sh.Run ps, 0, False

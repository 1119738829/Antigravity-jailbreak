# 关闭 Antigravity 并**等到进程真的退出**（含子进程树）
#
# 事故背景：原来只 `Stop-Process -Force` + 睡 3 秒。Electron 的子进程树
# （language_server.exe 等）经常比主进程晚几秒才释放 exe 的文件句柄，
# 于是紧接着的 binary 层写入撞 "locked"，留下"未装甲的 language_server.exe"。
# 现在：taskkill /F /T 连子树一起杀，然后轮询到进程表里真没有为止（最多 25 秒）。

function Stop-AntigravityAndWait {
  param(
    [int]$TimeoutSeconds = 25,
    [string[]]$Names = @('Antigravity', 'language_server')
  )
  $killed = 0
  foreach ($n in $Names) {
    $procs = @(Get-Process -Name $n -ErrorAction SilentlyContinue)
    if ($procs.Count -eq 0) { continue }
    $killed += $procs.Count
    # taskkill 撞到"进程已随父树先死"会在 stderr 打 ERROR，而调用方
    # install.ps1 的 $ErrorActionPreference='Stop' 会把它当终止错误直接退出。
    # 这里临时降级并把输出整条吞掉，杀不掉就交给下面的轮询/调用方兜底。
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    foreach ($p in $procs) {
      if (-not (Get-Process -Id $p.Id -ErrorAction SilentlyContinue)) { continue }
      # /T = 连子进程树一起；/F = 强制
      & taskkill.exe /F /T /PID $p.Id 2>&1 | Out-Null
    }
    $ErrorActionPreference = $prevEap
  }
  if ($killed -eq 0) { return 0 }

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $left = 0
    foreach ($n in $Names) {
      $left += @(Get-Process -Name $n -ErrorAction SilentlyContinue).Count
    }
    if ($left -eq 0) { return $killed }
    Start-Sleep -Milliseconds 400
  }
  # 超时也返回，让调用方决定（binary 层自己还有 locked 兜底）
  return $killed
}

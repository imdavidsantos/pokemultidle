# Ícone na bandeja do modo "App fechado" (o Node não tem bandeja própria). Com -Ver, mostra o status.
param([switch]$Ver)

if ($Ver) {
  $Host.UI.RawUI.WindowTitle = 'Pokemultidle'
  while (Get-Process -Id $env:PM_PID -ErrorAction SilentlyContinue) {
    Clear-Host
    Get-Content -Encoding UTF8 -LiteralPath $env:PM_STATUS -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
  }
  exit
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$script:eu = $PSCommandPath
$icone = New-Object System.Windows.Forms.NotifyIcon
try { $icone.Icon = [System.Drawing.Icon]::FromHandle((New-Object System.Drawing.Bitmap($env:PM_ICONE)).GetHicon()) }
catch { $icone.Icon = [System.Drawing.SystemIcons]::Application }
$icone.Text = '⚡Pokemultidle'

$verStatus = { Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$($script:eu)`" -Ver" }
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add('Abrir o Pokemultidle', $null, {
  # em desenvolvimento o executável é o do Electron, que precisa da pasta do projeto
  if ($env:PM_APP_PASTA) { Start-Process -FilePath $env:PM_APP -ArgumentList "`"$($env:PM_APP_PASTA)`"" }
  else { Start-Process -FilePath $env:PM_APP }
})
[void]$menu.Items.Add('Ver status', $null, $verStatus)
[void]$menu.Items.Add('Parar tudo e sair', $null, { Set-Content -LiteralPath $env:PM_PARAR -Value '1' })
$icone.ContextMenuStrip = $menu
$icone.add_DoubleClick($verStatus)
$icone.Visible = $true

# NotifyIcon.Text só aceita 63 caracteres; gravando o campo interno vão até 127
$privado = [System.Reflection.BindingFlags]'NonPublic,Instance'
$tipo = [System.Windows.Forms.NotifyIcon]
$script:dica = ''
function Atualizar-Dica {
  $texto = Get-Content -Raw -Encoding UTF8 -LiteralPath $env:PM_DICA -ErrorAction SilentlyContinue
  if (-not $texto -or $texto -eq $script:dica) { return }
  $script:dica = $texto
  $tipo.GetField('text', $privado).SetValue($icone, $texto)
  $tipo.GetMethod('UpdateIcon', $privado).Invoke($icone, @($true))
}

# some junto com o processo do Node
$relogio = New-Object System.Windows.Forms.Timer
$relogio.Interval = 1000
$relogio.add_Tick({
  Atualizar-Dica
  if (-not (Get-Process -Id $env:PM_PID -ErrorAction SilentlyContinue)) {
    $icone.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$relogio.Start()
[System.Windows.Forms.Application]::Run()
$icone.Dispose()

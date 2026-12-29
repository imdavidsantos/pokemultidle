# Console do modo Node: no topo, as contas farmando; embaixo, os comandos.
# Fechar esta janela não para o farm.
$utf8 = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $utf8; $Host.UI.RawUI.WindowTitle = 'Pokemultidle' } catch {}

$cano = New-Object System.IO.Pipes.NamedPipeClientStream('.', $env:PM_PIPE, [System.IO.Pipes.PipeDirection]::InOut)
try { $cano.Connect(5000) }
catch { Write-Host 'O farm no modo Node não está rodando.'; Start-Sleep -Seconds 4; exit 1 }
$entrada = New-Object System.IO.StreamReader($cano, $utf8)
$saida = New-Object System.IO.StreamWriter($cano, $utf8)
$saida.AutoFlush = $true
$saida.NewLine = "`n"

function Pedir($linha) {
  try { $saida.WriteLine($linha); $resposta = $entrada.ReadLine() } catch { return $null }
  if ($null -eq $resposta) { return $null }
  return ($resposta | ConvertFrom-Json)
}

# o painel se atualiza sozinho até um comando ser dado; "limpar" (ou "clear") liga de novo.
# Assim a atualização nunca apaga a resposta de um comando.
$intervalo = 3000 # milissegundos entre as atualizações
$pergunta = 'pokemultidle'

function Mostrar-Pergunta {
  Write-Host ''
  Write-Host "$pergunta> " -NoNewline -ForegroundColor Green
}

function Mostrar-Painel {
  # pede os dados antes de limpar, para a tela não piscar vazia
  # a largura vai junto: cada conta fica numa linha só quando couber
  $largura = 0
  try { $largura = [Console]::WindowWidth } catch {}
  $r = Pedir "@painel $largura"
  if ($null -eq $r) { return $false }
  try { Clear-Host } catch {}
  Write-Host 'Pokemultidle - help mostra os comandos' -ForegroundColor Magenta
  foreach ($l in $r.painel) { Write-Host $l }
  return $true
}

# espera a primeira tecla, redesenhando o painel; depois disso a tela fica parada até o Enter
function Esperar-Tecla {
  $relogio = [System.Diagnostics.Stopwatch]::StartNew()
  while (-not [Console]::KeyAvailable) {
    if ($relogio.ElapsedMilliseconds -ge $intervalo) {
      if (-not (Mostrar-Painel)) { return $false }
      Mostrar-Pergunta
      $relogio.Restart()
    }
    Start-Sleep -Milliseconds 50
  }
  return $true
}

$automatico = Mostrar-Painel
while ($true) {
  Mostrar-Pergunta
  if ($automatico -and -not (Esperar-Tecla)) { Write-Host ''; Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
  $linha = [Console]::ReadLine()
  if ($null -eq $linha) { break }
  $r = Pedir $linha
  if ($null -eq $r) { Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
  if ($r.limpar) { $automatico = Mostrar-Painel }
  elseif ($linha.Trim()) { $automatico = $false } # Enter vazio não pausa
  if ($r.texto) { Write-Host $r.texto }
  if ($r.fim) { Start-Sleep -Seconds 2; break }
  $pergunta = if ($r.pergunta) { $r.pergunta } else { 'pokemultidle' }
}
$cano.Dispose()
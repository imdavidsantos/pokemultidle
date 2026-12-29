# Console do modo Node: no topo, as contas farmando; embaixo, os comandos.
# Fechar esta janela não para o farm.
$utf8 = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $utf8; $Host.UI.RawUI.WindowTitle = 'Pokemultidle - modo Node' } catch {}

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

# o painel é desenhado só ao abrir e no "limpar": assim nada entra no meio das respostas
function Mostrar-Painel {
  try { Clear-Host } catch {}
  $r = Pedir '@painel'
  Write-Host 'Pokemultidle - modo Node (help mostra os comandos, limpar atualiza o painel)' -ForegroundColor Magenta
  foreach ($l in $r.painel) { Write-Host $l }
}

Mostrar-Painel
$pergunta = 'pokemultidle'
while ($true) {
  Write-Host ''
  Write-Host "$pergunta> " -NoNewline -ForegroundColor Green
  $linha = [Console]::ReadLine()
  if ($null -eq $linha) { break }
  $r = Pedir $linha
  if ($null -eq $r) { Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
  if ($r.limpar) { Mostrar-Painel }
  if ($r.texto) { Write-Host $r.texto }
  if ($r.fim) { Start-Sleep -Seconds 2; break }
  $pergunta = if ($r.pergunta) { $r.pergunta } else { 'pokemultidle' }
}
$cano.Dispose()

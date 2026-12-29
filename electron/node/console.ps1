# Console do modo Node: no topo, as contas farmando (atualiza sozinho); embaixo, os comandos.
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

$script:painel = @()
$script:texto = ''
$script:pergunta = 'pokemultidle'
$script:digitado = ''
$historico = New-Object System.Collections.Generic.List[string]
$posicao = 0

# corta na largura da janela, para cada linha do painel ocupar sempre uma linha só
function Ajustar($linha) {
  $linha = [string]$linha
  $largura = [Math]::Max(20, [Console]::WindowWidth - 1)
  if ($linha.Length -gt $largura) { return $linha.Substring(0, $largura) }
  return $linha.PadRight($largura)
}
function Escrever-Painel {
  Write-Host (Ajustar 'Pokemultidle - modo Node (help mostra os comandos)') -ForegroundColor Magenta
  foreach ($l in $script:painel) { Write-Host (Ajustar $l) }
}
function Escrever-Prompt {
  Write-Host "$($script:pergunta)> " -NoNewline -ForegroundColor Green
  Write-Host $script:digitado -NoNewline
}
function Desenhar {
  try { Clear-Host } catch {}
  Escrever-Painel
  Write-Host ''
  if ($script:texto) { Write-Host $script:texto; Write-Host '' }
  Escrever-Prompt
}
# reescreve só o topo, sem apagar a resposta nem o que está sendo digitado.
# Com uma resposta maior que a janela, o topo já saiu da tela: espera o próximo comando.
function Atualizar {
  $r = Pedir '@painel'
  if ($null -eq $r) { return $false }
  if ($null -eq $r.painel) { return $true }
  $mudouTamanho = $r.painel.Count -ne $script:painel.Count
  $script:painel = @($r.painel)
  if ([Console]::CursorTop -ge [Console]::WindowHeight) { return $true }
  if ($mudouTamanho) { Desenhar; return $true }
  $x = [Console]::CursorLeft; $y = [Console]::CursorTop
  [Console]::SetCursorPosition(0, 0)
  Escrever-Painel
  [Console]::SetCursorPosition($x, $y)
  return $true
}

$primeiro = Pedir '@painel'
if ($null -ne $primeiro.painel) { $script:painel = @($primeiro.painel) }
Desenhar
$relogio = [System.Diagnostics.Stopwatch]::StartNew()

while ($true) {
  if (-not [Console]::KeyAvailable) {
    if ($relogio.ElapsedMilliseconds -ge 2000) {
      if (-not (Atualizar)) { Write-Host ''; Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
      $relogio.Restart()
    }
    Start-Sleep -Milliseconds 30
    continue
  }
  $tecla = [Console]::ReadKey($true)
  if ($tecla.Key -eq 'Enter') {
    $linha = $script:digitado
    $script:digitado = ''
    if ($linha) { $historico.Add($linha); $posicao = $historico.Count }
    if (-not $linha -and $script:pergunta -eq 'pokemultidle') { $script:texto = ''; Desenhar; continue }
    Write-Host ''
    $r = Pedir $linha
    if ($null -eq $r) { Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
    if ($r.fim) { if ($r.texto) { Write-Host $r.texto }; Start-Sleep -Seconds 2; break }
    $script:pergunta = if ($r.pergunta) { $r.pergunta } else { 'pokemultidle' }
    $script:texto = if ($r.limpar -or -not $linha) { '' } else { "> $linha`n$($r.texto)" }
    $novo = Pedir '@painel'
    if ($null -ne $novo.painel) { $script:painel = @($novo.painel) }
    Desenhar
  } elseif ($tecla.Key -eq 'Backspace') {
    if ($script:digitado.Length) {
      $script:digitado = $script:digitado.Substring(0, $script:digitado.Length - 1)
      Write-Host "`b `b" -NoNewline
    }
  } elseif ($tecla.Key -eq 'UpArrow' -or $tecla.Key -eq 'DownArrow') {
    if (-not $historico.Count) { continue }
    $passo = if ($tecla.Key -eq 'UpArrow') { -1 } else { 1 }
    $posicao = [Math]::Max(0, [Math]::Min($historico.Count, $posicao + $passo))
    $script:digitado = if ($posicao -lt $historico.Count) { $historico[$posicao] } else { '' }
    Desenhar
  } elseif ($tecla.Key -eq 'Escape') {
    $script:digitado = ''
    Desenhar
  } elseif (-not [char]::IsControl($tecla.KeyChar)) {
    $script:digitado += $tecla.KeyChar
    Write-Host $tecla.KeyChar -NoNewline
  }
}
$cano.Dispose()

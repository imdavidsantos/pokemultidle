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

$anteriores = New-Object System.Collections.Generic.List[string] # comandos já dados (setas para cima e para baixo)

# lê a linha tecla por tecla, mostrando em cinza o que o Tab completa
function Ler-Linha {
  $texto = ''
  $cursor = 0
  $indice = $anteriores.Count
  $sugestao = $null # resposta do farm para o texto atual
  $ciclo = $null    # opções que o Tab está alternando

  # pergunta comprida (confirmação de resgate): digita na linha de baixo
  if ([Console]::WindowWidth - [Console]::CursorLeft -lt 30) { Write-Host '' }
  $x = [Console]::CursorLeft
  $y = [Console]::CursorTop

  while ($true) {
    $tecla = [Console]::ReadKey($true)
    $nome = $tecla.Key.ToString()
    if ($nome -ne 'Tab') { $ciclo = $null }

    if ($nome -eq 'Enter') { break }
    elseif ($nome -eq 'Tab') {
      if ($ciclo) {
        $ciclo.indice = ($ciclo.indice + 1) % $ciclo.opcoes.Count
        $texto = $ciclo.base + $ciclo.opcoes[$ciclo.indice] + $ciclo.depois
      } elseif ($cursor -eq $texto.Length) {
        # com texto colado, a sugestão pode ainda não ter sido pedida
        if ($null -eq $sugestao) { $sugestao = Pedir "@completar $texto" }
        $opcoes = @($sugestao.candidatos | Where-Object { $_ })
        if ($opcoes.Count) {
          $base = $texto.Substring(0, $texto.Length - $sugestao.parcial.Length)
          $texto = $base + $opcoes[0]
          # se ainda vem outra palavra, já deixa o espaço para digitar
          $depois = if ($sugestao.continua) { ' ' } else { '' }
          $texto += $depois
          if ($opcoes.Count -gt 1) { $ciclo = @{ base = $base; opcoes = $opcoes; indice = 0; depois = $depois } }
        }
      }
      $cursor = $texto.Length
    }
    # Ctrl+Backspace apaga a palavra inteira (alguns terminais mandam só o caractere 127)
    elseif (($nome -eq 'Backspace' -and ($tecla.Modifiers -band [ConsoleModifiers]::Control)) -or [int]$tecla.KeyChar -eq 127) {
      $inicioPalavra = $cursor
      while ($inicioPalavra -gt 0 -and $texto[$inicioPalavra - 1] -eq ' ') { $inicioPalavra-- }
      while ($inicioPalavra -gt 0 -and $texto[$inicioPalavra - 1] -ne ' ') { $inicioPalavra-- }
      $texto = $texto.Remove($inicioPalavra, $cursor - $inicioPalavra)
      $cursor = $inicioPalavra
    }
    elseif ($nome -eq 'Backspace') { if ($cursor -gt 0) { $cursor--; $texto = $texto.Remove($cursor, 1) } }
    elseif ($nome -eq 'Delete') { if ($cursor -lt $texto.Length) { $texto = $texto.Remove($cursor, 1) } }
    elseif ($nome -eq 'LeftArrow') { if ($cursor -gt 0) { $cursor-- } }
    elseif ($nome -eq 'RightArrow') { if ($cursor -lt $texto.Length) { $cursor++ } }
    elseif ($nome -eq 'Home') { $cursor = 0 }
    elseif ($nome -eq 'End') { $cursor = $texto.Length }
    elseif ($nome -eq 'Escape') { $texto = ''; $cursor = 0 }
    elseif ($nome -eq 'UpArrow' -or $nome -eq 'DownArrow') {
      if ($nome -eq 'UpArrow') { $indice = [Math]::Max(0, $indice - 1) }
      else { $indice = [Math]::Min($anteriores.Count, $indice + 1) }
      $texto = ''
      if ($indice -lt $anteriores.Count) { $texto = $anteriores[$indice] }
      $cursor = $texto.Length
    }
    elseif (-not [char]::IsControl($tecla.KeyChar)) {
      $texto = $texto.Insert($cursor, [string]$tecla.KeyChar)
      $cursor++
    }

    $sugestao = $null
    # ao colar um texto, só desenha depois da última tecla
    if ([Console]::KeyAvailable) { continue }

    $cinza = ''
    if ($cursor -eq $texto.Length -and $texto.Trim() -and -not $ciclo) {
      $sugestao = Pedir "@completar $texto"
      $opcoes = @($sugestao.candidatos | Where-Object { $_ })
      if ($opcoes.Count) { $cinza = $opcoes[0].Substring($sugestao.parcial.Length) }
    }

    # a digitação fica sempre em uma linha só: se não couber, a ponta esquerda sai de vista
    $espaco = [Math]::Max(1, [Console]::WindowWidth - $x - 1)
    $inicio = [Math]::Max(0, $cursor - $espaco)
    $visivel = $texto.Substring($inicio, [Math]::Min($espaco, $texto.Length - $inicio))
    $cinza = $cinza.Substring(0, [Math]::Min($cinza.Length, $espaco - $visivel.Length))
    [Console]::SetCursorPosition($x, $y)
    Write-Host $visivel -NoNewline
    if ($cinza) { Write-Host $cinza -NoNewline -ForegroundColor DarkGray }
    Write-Host (' ' * ($espaco - $visivel.Length - $cinza.Length)) -NoNewline
    [Console]::SetCursorPosition($x + $cursor - $inicio, $y)
  }

  # no Enter, mostra a linha inteira e apaga o cinza
  [Console]::SetCursorPosition($x, $y)
  Write-Host (' ' * [Math]::Max(0, [Console]::WindowWidth - $x - 1)) -NoNewline
  [Console]::SetCursorPosition($x, $y)
  Write-Host $texto
  if ($texto.Trim() -and ($anteriores.Count -eq 0 -or $anteriores[$anteriores.Count - 1] -cne $texto)) { $anteriores.Add($texto) }
  return $texto
}

# Memória como o Gerenciador de Tarefas mostra (conjunto de trabalho privado) do processo do farm.
# Consulta no máximo a cada 15 s; se falhar, fica o número que o farm mandou.
$idFarm = [int]($env:PM_PIPE -replace '^.*-', '')
$relogioMem = [System.Diagnostics.Stopwatch]::StartNew()
$script:memoria = $null
function Ler-Memoria {
  if ($null -eq $script:memoria -or $relogioMem.ElapsedMilliseconds -ge 15000) {
    try {
      $p = Get-CimInstance -Query "SELECT WorkingSetPrivate FROM Win32_PerfRawData_PerfProc_Process WHERE IDProcess=$idFarm" -ErrorAction Stop
      $script:memoria = if ($p) { [Math]::Round($p.WorkingSetPrivate / 1MB, 1) } else { $null }
    } catch { $script:memoria = $null }
    $relogioMem.Restart()
  }
  return $script:memoria
}

function Mostrar-Painel {
  # pede os dados antes de limpar, para a tela não piscar vazia
  # a largura vai junto: cada conta fica numa linha só quando couber
  $largura = 0
  try { $largura = [Console]::WindowWidth } catch {}
  $r = Pedir "@painel $largura"
  if ($null -eq $r) { return $false }
  $mem = Ler-Memoria
  try { Clear-Host } catch {}
  Write-Host 'Pokemultidle - help mostra os comandos' -ForegroundColor Magenta
  foreach ($l in $r.painel) {
    if ($null -ne $mem) { $l = $l -replace '(^\s*Mem\S+: )\d+ MB', ('${1}' + ('{0:N1}' -f $mem) + ' MB') }
    Write-Host $l
  }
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
  $linha = Ler-Linha
  $r = Pedir $linha
  if ($null -eq $r) { Write-Host 'O farm foi encerrado.'; Start-Sleep -Seconds 2; break }
  if ($r.limpar) { $automatico = Mostrar-Painel }
  elseif ($linha.Trim()) { $automatico = $false } # Enter vazio não pausa
  if ($r.texto) { Write-Host $r.texto }
  if ($r.fim) { Start-Sleep -Seconds 2; break }
  $pergunta = if ($r.pergunta) { $r.pergunta } else { 'pokemultidle' }
}
$cano.Dispose()
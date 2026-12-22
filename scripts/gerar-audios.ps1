# Gera os áudios de exemplo com a voz "Microsoft Maria Desktop" (Windows) e guarda a transcrição
# de cada um em lib/audios-exemplo.json, usada no modo demonstração.
# Uso: powershell -ExecutionPolicy Bypass -File scripts/gerar-audios.ps1
Add-Type -AssemblyName System.Speech
$raiz = Split-Path -Parent $PSScriptRoot
$pasta = Join-Path $raiz "public\audios"
New-Item -ItemType Directory -Force $pasta | Out-Null

$exemplos = @(
  @{ arquivo = "pedido-bar-do-tiao.wav"; titulo = "Bar do Tião"; texto = "Oi, aqui é do Bar do Tião. Manda três fardos de refrigerante e dois fardos de água, por favor." },
  @{ arquivo = "pedido-padaria.wav"; titulo = "Padaria Pão Quente"; texto = "Bom dia, é da Padaria Pão Quente. Preciso de dez pacotes de farinha de trigo, quatro de açúcar e duas caixas de leite." },
  @{ arquivo = "pedido-sao-jorge.wav"; titulo = "Mercadinho São Jorge"; texto = "Olá, Mercadinho São Jorge falando. Quero cinco pacotes de arroz, oito de feijão e seis cafés." }
)

$voz = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voz.SelectVoice("Microsoft Maria Desktop")
$formato = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

$saida = foreach ($e in $exemplos) {
  $caminho = Join-Path $pasta $e.arquivo
  $voz.SetOutputToWaveFile($caminho, $formato)
  $voz.Speak($e.texto)
  $voz.SetOutputToNull()
  [ordered]@{ arquivo = $e.arquivo; titulo = $e.titulo; sha256 = (Get-FileHash $caminho -Algorithm SHA256).Hash.ToLower(); transcricao = $e.texto }
}
$voz.Dispose()

$json = ConvertTo-Json @($saida) -Depth 3
[IO.File]::WriteAllText((Join-Path $raiz "lib\audios-exemplo.json"), $json, (New-Object System.Text.UTF8Encoding $false))
Write-Output "Gerados: $($exemplos.Count) áudios em public/audios"

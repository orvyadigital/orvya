# Orvya (Laravel): comandos do ambiente Docker no Windows.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\orvya.ps1 <comando>
param(
  [Parameter(Position = 0)][string]$Command = 'help',
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Rest = @()
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function New-Secret([int]$Bytes, [switch]$Hex) {
  $buffer = New-Object byte[] $Bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  if ($Hex) { return -join ($buffer | ForEach-Object { $_.ToString('x2') }) }
  return [Convert]::ToBase64String($buffer)
}

function Initialize-Env {
  if (Test-Path -LiteralPath '.env') { return }
  $values = @{
    APP_KEY             = 'base64:' + (New-Secret 32)
    SESSION_SECRET      = (New-Secret 32)
    ENCRYPTION_KEY      = (New-Secret 32)
    POSTGRES_PASSWORD   = (New-Secret 16 -Hex)
    APP_DB_PASSWORD     = (New-Secret 16 -Hex)
    ADMIN_DB_PASSWORD   = (New-Secret 16 -Hex)
    REDIS_PASSWORD      = (New-Secret 16 -Hex)
    S3_SECRET_KEY       = (New-Secret 16 -Hex)
    ENGINE_TOKEN        = (New-Secret 32 -Hex)
    REALTIME_TOKEN      = (New-Secret 32 -Hex)
    DEMO_PASSWORD       = 'Demo-' + (New-Secret 8 -Hex)
  }
  $lines = Get-Content -LiteralPath '.env.example' | ForEach-Object {
    if ($_ -match '^([A-Z0-9_]+)=$' -and $values.ContainsKey($Matches[1])) { "$($Matches[1])=$($values[$Matches[1]])" } else { $_ }
  }
  [IO.File]::WriteAllLines((Join-Path $Root '.env'), $lines, (New-Object Text.UTF8Encoding $false))
  Write-Host 'Arquivo .env criado com segredos locais.'
}

# Valor do .env, sem as aspas e o comentário no fim da linha que o Compose aceita.
function Get-EnvValue([string]$Name) {
  if (-not (Test-Path -LiteralPath '.env')) { return '' }
  $line = Get-Content -LiteralPath '.env' | Where-Object { $_ -match "^$Name=" } | Select-Object -Last 1
  return ("$line" -replace "^$Name=", '' -replace '\s#.*$', '').Trim().Trim([char[]]"`"'")
}

# Apagar os volumes leva o banco, os arquivos, a fila e os números de WhatsApp conectados por QR Code: nunca em produção e,
# fora dela, só com o nome do projeto digitado.
function Confirm-Wipe {
  if ($env:APP_ENV -eq 'production' -or (Get-EnvValue 'APP_ENV') -eq 'production') {
    Write-Host 'Esta instalação é de produção (APP_ENV=production): o banco e os arquivos não são apagados por aqui.'
    exit 1
  }
  $project = $env:COMPOSE_PROJECT_NAME
  if (-not $project) { $project = Get-EnvValue 'COMPOSE_PROJECT_NAME' }
  if (-not $project) { $project = (Select-String -LiteralPath 'docker-compose.yml' -Pattern '^name: *(\S+)').Matches[0].Groups[1].Value }
  Write-Host "Isto apaga o banco, os arquivos e a fila do projeto $project. Não há como desfazer."
  if ((Read-Host "Digite $project para confirmar") -cne $project) {
    Write-Host 'O nome não confere: nada foi apagado.'
    exit 1
  }
}

switch ($Command) {
  'env'     { Initialize-Env }
  'up'      { Initialize-Env; docker compose up -d --build @Rest }
  'down'    { if ($Rest -match '^(--volumes|-\w*v)') { Confirm-Wipe }; docker compose down @Rest }
  'rebuild' { Initialize-Env; docker compose build --no-cache @Rest; docker compose up -d @Rest }
  'logs'    { docker compose logs -f --tail=200 @Rest }
  'status'  { docker compose ps }
  'shell'   { docker compose exec app bash }
  'artisan' { docker compose exec app php artisan @Rest }
  'test'    { docker compose exec app php artisan test @Rest }
  'reset'   { Confirm-Wipe; docker compose down -v; Initialize-Env; docker compose up -d --build }
  default {
    Write-Host @'
Comandos:
  up        constrói e inicia todos os serviços
  down      para os serviços (dados preservados)
  rebuild   reconstrói as imagens sem cache e reinicia
  logs      acompanha os logs (ex.: logs app horizon)
  status    mostra os serviços e a saúde de cada um
  shell     abre um terminal no contêiner da aplicação
  artisan   executa um comando Artisan
  test      executa os testes do backend
  reset     apaga os dados locais e recria o ambiente
'@
  }
}

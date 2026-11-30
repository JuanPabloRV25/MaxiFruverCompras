param(
    [switch]$Lan,
    [ValidateRange(1, 65535)][int]$Port = 8080,
    [ValidateRange(1, 65535)][int]$DatabasePort = 55432,
    [string]$PostgresBin = (Join-Path $env:ProgramFiles 'PostgreSQL\18\bin')
)

$ErrorActionPreference = 'Stop'
$application = Split-Path -Parent $PSScriptRoot
$local = Join-Path $application '.local'
$data = Join-Path $local 'postgres'
$passwordFile = Join-Path $local 'postgres-password.txt'
$initdb = Join-Path $PostgresBin 'initdb.exe'
$postgres = Join-Path $PostgresBin 'postgres.exe'
$pgCtl = Join-Path $PostgresBin 'pg_ctl.exe'
$pgIsReady = Join-Path $PostgresBin 'pg_isready.exe'
$psql = Join-Path $PostgresBin 'psql.exe'
$createdb = Join-Path $PostgresBin 'createdb.exe'

function Invoke-PostgresCommand {
    param([string]$Executable, [string[]]$Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Error en $(Split-Path -Leaf $Executable) (código $LASTEXITCODE)."
    }
}

if (-not (Test-Path -LiteralPath $initdb -PathType Leaf)) {
    throw 'Indica la ruta de los binarios de PostgreSQL con -PostgresBin.'
}
if (-not (Test-Path -LiteralPath (Join-Path $application 'node_modules\express'))) {
    throw 'Instala las dependencias con npm ci dentro de Aplicacion.'
}

[void][System.IO.Directory]::CreateDirectory($local)
$versionFile = Join-Path $data 'PG_VERSION'
if ((Test-Path -LiteralPath $versionFile) -and -not (Test-Path -LiteralPath $passwordFile)) {
    throw 'Se encontró la base local, pero falta su archivo de contraseña.'
}
if (-not (Test-Path -LiteralPath $passwordFile)) {
    $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $randomBytes = New-Object byte[] 32
        $random.GetBytes($randomBytes)
        $password = [Convert]::ToBase64String($randomBytes)
        [System.IO.File]::WriteAllText($passwordFile, "$password`n")
    } finally {
        $random.Dispose()
    }
}
if (-not (Test-Path -LiteralPath $versionFile)) {
    Invoke-PostgresCommand $initdb @('-D', $data, '--username=maxicompras', '--auth=scram-sha-256', '--encoding=UTF8', '--no-locale', "--pwfile=$passwordFile")
}

$env:PGHOST = '127.0.0.1'
$env:PGPORT = "$DatabasePort"
$env:PGUSER = 'maxicompras'
$env:PGPASSWORD = (Get-Content -LiteralPath $passwordFile -Raw).Trim()
$env:PGDATABASE = 'maxicompras'
$env:HOST = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
$env:PORT = "$Port"

& $pgCtl status -D $data *> $null
if ($LASTEXITCODE -ne 0) {
    $server = Start-Process -FilePath $postgres -ArgumentList @('-D', ('"{0}"' -f $data), '-h', '127.0.0.1', '-p', "$DatabasePort") -WindowStyle Hidden -RedirectStandardOutput (Join-Path $local 'postgres.stdout.log') -RedirectStandardError (Join-Path $local 'postgres.stderr.log') -PassThru
    $ready = $false
    for ($attempt = 0; $attempt -lt 25; $attempt++) {
        & $pgIsReady -q -h $env:PGHOST -p $DatabasePort -t 1
        if ($LASTEXITCODE -eq 0) {
            $ready = $true
            break
        }
        if ($server.HasExited) { break }
        Start-Sleep -Milliseconds 400
    }
    if (-not $ready) {
        throw 'PostgreSQL no inició. Revisa Aplicacion/.local/postgres.stderr.log.'
    }
}

$databaseExists = & $psql -X -w -d postgres -At -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = 'maxicompras'"
if ($LASTEXITCODE -ne 0) { throw 'No se pudo conectar a la instancia de PostgreSQL.' }
$newDatabase = $databaseExists -ne '1'
if ($newDatabase) {
    Invoke-PostgresCommand $createdb @('-w', 'maxicompras')
}
Invoke-PostgresCommand $psql @('-X', '-w', '-v', 'ON_ERROR_STOP=1', '-f', (Join-Path $application 'db\001-inicial.sql'))
$demoCatalogReady = Join-Path $local 'catalogo-demo-inicializado'
if (-not (Test-Path -LiteralPath $demoCatalogReady)) {
    Invoke-PostgresCommand $psql @('-X', '-w', '-v', 'ON_ERROR_STOP=1', '-f', (Join-Path $application 'db\catalogo-demo.sql'))
    [System.IO.File]::WriteAllText($demoCatalogReady, 'ok')
}

Push-Location -LiteralPath $application
try {
    npm start
    if ($LASTEXITCODE -ne 0) { throw 'El servidor de MaxiCompras terminó con un error.' }
} finally {
    Pop-Location
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Installer,
    [switch] $RequireSigned
)

$ErrorActionPreference = 'Stop'
$installerPath = (Resolve-Path -LiteralPath $Installer).Path
$report = [Collections.Generic.List[object]]::new()

function Add-BinaryReport($Path, $Name) {
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    $report.Add([pscustomobject]@{
        Path = $Name
        SHA256 = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
        Signature = $signature.Status.ToString()
        Signer = $signature.SignerCertificate.Subject
        TimestampSigner = $signature.TimeStamperCertificate.Subject
    })
}

function Read-PackageResource($Path) {
    $stream = [IO.File]::OpenRead($Path)
    $reader = [Reflection.PortableExecutable.PEReader]::new($stream)
    try {
        $metadata = [Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($reader)
        foreach ($handle in $metadata.ManifestResources) {
            $resource = $metadata.GetManifestResource($handle)
            if ($metadata.GetString($resource.Name) -ne 'Package') { continue }
            if (!$resource.Implementation.IsNil) { throw 'Package resource is not embedded.' }
            $address = $reader.PEHeaders.CorHeader.ResourcesDirectory.RelativeVirtualAddress + [int]$resource.Offset
            $blob = $reader.GetSectionData($address).GetReader()
            $size = $blob.ReadInt32()
            if ($size -le 0 -or $size -gt $blob.RemainingBytes) { throw 'Invalid package resource size.' }
            return ,$blob.ReadBytes($size)
        }
        throw 'Installer does not contain a Package resource.'
    } finally {
        $reader.Dispose()
        $stream.Dispose()
    }
}

function Inspect-Archive($Archive, $Prefix, $Depth) {
    if ($Depth -gt 4) { throw 'Unexpected nested archive depth.' }
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($entry in $Archive.Entries) {
        if (!$seen.Add($entry.FullName)) { throw "Duplicate package entry: $($entry.FullName)" }
        if ($entry.Length -lt 2) { continue }
        $name = "$Prefix/$($entry.FullName)"
        $stream = $entry.Open()
        try {
            $first = $stream.ReadByte()
            $second = $stream.ReadByte()
        } finally { $stream.Dispose() }
        $isPE = $first -eq 0x4d -and $second -eq 0x5a
        $isZip = $entry.Name.EndsWith('.zip', [StringComparison]::OrdinalIgnoreCase)
        if (!$isPE -and !$isZip) {
            if ($entry.Name -match '\.(exe|dll|sys|ocx|cpl|scr)$') { throw "Invalid PE entry: $name" }
            continue
        }
        if ($entry.Length -gt 256MB) { throw "Unexpectedly large package entry: $name" }
        if ($isPE) {
            # Never execute or load the payload and never use archive paths as output paths.
            $temporary = Join-Path $tempDir ([Guid]::NewGuid().ToString('N') + [IO.Path]::GetExtension($entry.Name))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $temporary)
            Add-BinaryReport $temporary $name
            continue
        }
        $memory = [IO.MemoryStream]::new()
        $stream = $entry.Open()
        try {
            $stream.CopyTo($memory)
            $memory.Position = 0
            $nested = [IO.Compression.ZipArchive]::new($memory)
            try { Inspect-Archive $nested $name ($Depth + 1) } finally { $nested.Dispose() }
        } finally {
            $stream.Dispose()
            $memory.Dispose()
        }
    }
}

$tempDir = Join-Path ([IO.Path]::GetTempPath()) ('Musicord-PackageAudit-' + [Guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($tempDir) | Out-Null
try {
    Add-BinaryReport $installerPath 'Installer'
    $memory = [IO.MemoryStream]::new((Read-PackageResource $installerPath))
    try {
        $archive = [IO.Compression.ZipArchive]::new($memory)
        try { Inspect-Archive $archive 'Package' 0 } finally { $archive.Dispose() }
    } finally { $memory.Dispose() }
    foreach ($required in @('Musicord.exe', 'VencordInstallerCli.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll')) {
        if ("Package/$required" -notin $report.Path) { throw "Missing expected binary: $required" }
    }
    $report | ConvertTo-Json -Depth 4
    if ($RequireSigned -and @($report.Where({ $_.Signature -ne 'Valid' })).Count -ne 0) {
        throw 'Store release blocked: one or more PE signatures are not valid.'
    }
} finally {
    foreach ($file in [IO.Directory]::EnumerateFiles($tempDir)) { [IO.File]::Delete($file) }
    [IO.Directory]::Delete($tempDir)
}

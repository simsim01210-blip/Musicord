# Build the unsigned Store installer preview

## Windows prerequisites

- Windows x64 with .NET Framework 4.0 C# compiler and PowerShell 7.
- Node.js 22 or newer and the pnpm version in `vencord-src/package.json`.
- Microsoft Edge WebView2 Runtime for local package checks.
- A normal Discord Stable installation for the separate installation and removal integration tests.

From the root of this source tree, run:

```powershell
pwsh -File .\prepare-dependencies.ps1
pwsh -File .\build-store-preview.ps1
```

The first script retrieves the pinned WebView2 SDK and the upstream Vencord Installer binary for local development. It validates the installer digest against the upstream release. The second builds Vencord and the Musicord installer using the Store entry point, then runs the installer self-test in a temporary fixture. The resulting unsigned binary is written to `artifacts/Musicord-Store-Preview.exe`.

The repository's Windows build verification workflow executes these same scripts on GitHub Actions. It records the preview digest and does not publish unsigned binaries.

The verifier reports Authenticode status, signer and SHA-256 for the installer and each embedded PE file without launching the installer. For a finished release, run the verifier with the `-RequireSigned` option from a clean Windows environment:

```powershell
pwsh -File .\verify-store-package.ps1 -Installer <signed-installer.exe> -RequireSigned
```

Passing this check is a prerequisite for release. Microsoft-trusted certificate chains, signing authorization, and the certification requirements must also be verified.

## Release requirements

The upstream installer binary in the development build is unsigned. Microsoft Store EXE/MSI submission requires trusted signatures on all embedded PE files as well as the installer. The pinned upstream CLI may need a supported signed release or an independently reviewed build from source with a permitted signing arrangement. The upstream project source archive is included for review. SignPath does not permit using its certificate for arbitrary upstream binaries.

Before publishing, establish the actual signing service workflow, sign the permitted payload binaries and installer, revalidate the signed payload digest and test the install/remove path on clean machines. Obtain a versioned HTTPS download location and submit through an EXE/MSI product listing.

The Store installer expects WebView2 Runtime to be present before installation. It does not fetch the bootstrapper. If the runtime is missing, offline installation exits with an error before unpacking Musicord. Windows 10 deployments without the runtime need a documented installation prerequisite or an approved offline dependency package.

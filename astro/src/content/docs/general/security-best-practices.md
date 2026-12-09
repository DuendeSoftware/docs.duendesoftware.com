---
title: "Security Best Practices"
description: "A comprehensive guide to security practices and procedures used in Duende Software development lifecycle"
sidebar:
  order: 2
redirect_from:
  - /security/
  - /identityserver/v5/overview/security/
  - /identityserver/v6/overview/security/
  - /identityserver/v7/overview/security/
---

This document describes how the integrity of software produced by Duende Software is maintained during the software
development life cycle.

## Data Processing

Our products are off-the shelf downloadable developer components. They are not managed services or SaaS, nor do we
store, have access to, or process any of our customers' data or their customers' data.

## Systems Access

* Multiple systems are used in the development life cycle, including GitHub, NuGet, and Microsoft Azure Key Vault.
* Multi-factor authentication is required for all services mentioned above.
* Only a limited subset of Duende Software employees act as administrators for each system.

## Software Development

* All code is stored in [GitHub](https://github.com/duendesoftware).
* Any code added to a project must be added via pull request.
* At least one other staff member must review a pull request before it can be merged to a release branch.
* Static code security analysis is performed for every check-in (using GitHub [CodeQL](https://codeql.github.com/)).

## Testing

* Automated test suites are run on code in every pull request branch.
* Pull requests cannot be merged if the automated test suite fails.

## Deployment

* Merging a pull request does not immediately release new features to users, this requires an additional release step.
* All compiled software packages with associated source are available as GitHub releases.
* Compiled software libraries (such as Duende IdentityServer) are published to [NuGet](https://www.nuget.org/).
* Packages must be pushed to NuGet by a Duende Software staff member only after additional validation by the staff
  member.
* All NuGet packages are signed with a code signing certificate
    * The private key (RSA 4096 bits) is stored in Azure Key Vault.
    * The private key never leaves Key Vault and the signature process is performed by Key Vault.
    * NuGet will validate the package signature with Duende's public key to verify they were legitimately built by
      Duende Software and have not been compromised or tampered with.
    * NuGet client tooling can be configured to accept signed packages only.
* NuGet packages include a [CycloneDX](https://cyclonedx.org/) Software Bill of Materials (SBOM) describing the
  package and its dependencies. The SBOM is generated during the automated build and validated before release.
  See [Software Bill of Materials](#software-bill-of-materials-sbom) below.
* Once on NuGet, the package is available for end users to update their own solutions.
* End users still must take explicit action to upgrade after reviewing the package's release notes.

## Vulnerability Management Process

* Potential security vulnerabilities can be responsibly disclosed via
  email to [security@duendesoftware.com](mailto:security@duendesoftware.com). Please report privately rather than
  in public issues or discussions (we reply within two US business days)
* We will publish an official advisory when validated

## Certification

Duende IdentityServer is a [certified](https://openid.net/certification/) implementation of OpenID Connect.

## Software Bill of Materials (SBOM)

NuGet packages published by Duende embed a Software Bill of Materials (SBOM) in
[CycloneDX](https://cyclonedx.org/) JSON format. The SBOM describes the package and lists its
NuGet dependencies, including [package URLs (purls)](https://github.com/package-url/purl-spec),
so it can be imported into software composition analysis and vulnerability scanning tools
such as [OWASP Dependency-Track](https://dependencytrack.org/), [Grype](https://github.com/anchore/grype),
or [Trivy](https://trivy.dev/).

The SBOM is stored inside the package at `sbom/bom.cdx.json`. Because the SBOM is part of the
package, it is covered by the package's [signature](#package-signing).

SBOMs are included in packages released from December 2026 onward, including Duende IdentityServer 8.1. Older package versions, including patch releases of older major versions, may not include an SBOM.

### Extracting The SBOM

A `.nupkg` file is a zip archive, so the SBOM can be extracted with any zip tool. For example,
to extract the SBOM from a package in your local NuGet cache:

```bash
unzip -p ~/.nuget/packages/duende.identityserver/<version>/duende.identityserver.<version>.nupkg \
  sbom/bom.cdx.json > duende.identityserver.cdx.json
```

On Windows, using PowerShell:

```powershell
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = "$env:USERPROFILE\.nuget\packages\duende.identityserver\<version>\duende.identityserver.<version>.nupkg"
$zip = [System.IO.Compression.ZipFile]::OpenRead($package)
$entry = $zip.GetEntry("sbom/bom.cdx.json")
[System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, "duende.identityserver.cdx.json", $true)
$zip.Dispose()
```

## Package Signing

NuGet packages published by Duende are cryptographically signed to ensure their
authenticity and integrity. Our certificate is signed by DigiCert, which is a widely
trusted certificate authority and installed by default in most environments. This means
that in many circumstances, the NuGet tools can validate our packages' signatures
automatically.

However, some environments (notably the dotnet sdk docker image which is sometimes used in
build pipelines) do not trust the certificate. In that case, it might be necessary to add the
root certificate to NuGet's code signing certificate bundle.

* Packages released after January 1, 2025 (IdentityServer 7.1+): Use
  DigiCert's [root certificate](https://cacerts.digicert.com/DigiCertTrustedG4CodeSigningRSA4096SHA2562021CA1.crt.pem) (
  PEM).
* Packages released before January 1, 2025: Use
  Sectigo's [root certificate](http://crt.sectigo.com/SectigoPublicCodeSigningRootR46.p7c) (P7C).

#### Trusting The DigiCert Certificate

Here is an example of how to configure NuGet to trust the DigiCert root CA on the dotnet sdk docker image.
This applies for Duende packages released *`after`* January 1, 2025, such as IdentityServer 7.1 and newer versions.

Note the dotnet sdk docker image already includes the tools used in this section.
If you are using another container image, make sure the following tools are available in the image:
`wget`, `openssl`, `cat`, and the .NET SDK.

First, get the DigiCert certificate:

```bash title="Terminal"
wget https://cacerts.digicert.com/DigiCertTrustedG4CodeSigningRSA4096SHA2562021CA1.crt.pem
```

Next, you validate that the thumbprint of the certificate is correct.
Bootstrapping trust in a certificate chain can be challenging. Fortunately, most
desktop environments already trust this certificate, so you can compare the
downloaded certificate's thumbprint to the thumbprint of the certificate on a
machine that already trusts it. You should verify this independently, but for
your convenience, the thumbprint is
`8F:B2:8D:D3:CF:FA:5D:28:6E:7C:71:8A:A9:07:CB:4F:9B:17:67:C2`. You can check the
thumbprint of the downloaded certificate with openssl:

```bash title="Terminal"
openssl x509 -in DigiCertTrustedG4CodeSigningRSA4096SHA2562021CA1.crt.pem -fingerprint -sha1 -noout
```

Then append that PEM to the certificate bundle at `/usr/share/dotnet/sdk/9.0.102/trustedroots/codesignctl.pem`:

```bash title="Terminal"
cat DigiCertTrustedG4CodeSigningRSA4096SHA2562021CA1.crt.pem >> /usr/share/dotnet/sdk/9.0.102/trustedroots/codesignctl.pem
```

After that, NuGet packages signed by Duende can be successfully verified, even if they are not distributed by NuGet.org:

```bash title="Terminal"
dotnet nuget verify Duende.IdentityServer.7.1.x.nupkg
```

#### Trusting The Sectigo Certificate

Here is an example of how to configure NuGet to trust the Sectigo root CA on the dotnet sdk docker image for
Duende packages released *`before`* January 1, 2025

Note the dotnet sdk docker image already includes the tools used in this section.
If you are using another container image, make sure the following tools are available in the image:
`wget`, `openssl`, `cat`, and the .NET SDK.

First, get the Sectigo certificate and convert it to PEM format:

```bash title="Terminal"
wget http://crt.sectigo.com/SectigoPublicCodeSigningRootR46.p7c

openssl pkcs7 -inform DER -outform PEM -in SectigoPublicCodeSigningRootR46.p7c -print_certs -out sectigo.pem
```

Next, you should validate that the thumbprint of the certificate is correct.
Bootstrapping trust in a certificate chain can be challenging. Fortunately, most
desktop environments already trust this certificate, so you can compare the
downloaded certificate's thumbprint to the thumbprint of the certificate on a
machine that already trusts it. You should verify this independently, but for
your convenience, the thumbprint is
`CC:BB:F9:E1:48:5A:F6:3C:E4:7A:BF:8E:9E:64:8C:25:04:FC:31:9D`. You can check the
thumbprint of the downloaded certificate with openssl:

```bash title="Terminal"
openssl x509 -in sectigo.pem -fingerprint -sha1 -noout
```

Then append that PEM to the certificate bundle at `/usr/share/dotnet/sdk/8.0.303/trustedroots/codesignctl.pem`:

```bash title="Terminal"
cat sectigo.pem >> /usr/share/dotnet/sdk/8.0.303/trustedroots/codesignctl.pem
```

After that, NuGet packages signed by Duende can be successfully verified, even if they are not distributed by NuGet.org:

```bash title="Terminal"
dotnet nuget verify Duende.IdentityServer.7.0.x.nupkg
```

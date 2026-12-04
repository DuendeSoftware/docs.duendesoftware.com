---
title: "SAML Service Provider Management"
description: "How to register and manage SAML 2.0 Service Providers using ISamlServiceProviderStore for read-only lookup."
date: 2026-12-04
sidebar:
  label: Service Providers
  order: 200
---

IdentityServer needs to know which SAML 2.0 Service Providers (SPs) are allowed to request
authentication. The SAML plugin provides the `ISamlServiceProviderStore` interface: a read-only lookup called on every incoming SAML request to resolve SP configuration by entity ID.

For simple deployments, you configure SPs at startup using the in-memory store. For more advanced setups where configuration changes more frequently, you implement a store backed by a database or configuration service. The `Duende.IdentityServer.EntityFramework` package contains an implementation of a database store.

## ISamlServiceProviderStore

[`ISamlServiceProviderStore`](/identityserver/reference/v8/saml/saml-service-provider-store.md) is the read-only lookup interface that IdentityServer calls on every incoming SAML request. When a SAML `AuthnRequest` arrives, IdentityServer extracts the `Issuer` entity ID and calls `FindByEntityIdAsync` to load the SP's configuration. If the method returns `null`, the request is rejected.

This interface is used for read-only lookup during request processing. Your store implementation should be optimized for fast, concurrent reads (e.g., backed by a cache or an indexed database query).

```csharp
// ISamlServiceProviderStore.cs
public interface ISamlServiceProviderStore
{
    Task<SamlServiceProvider?> FindByEntityIdAsync(string entityId, CancellationToken cancellationToken);
    IAsyncEnumerable<SamlServiceProvider> GetAllSamlServiceProvidersAsync(CancellationToken cancellationToken);
}
```

`FindByEntityIdAsync` looks up a Service Provider by its SAML entity identifier (the `entityID` attribute from the SP's SAML metadata). Return `null` if the entity ID is not recognized, which will cause IdentityServer to reject the SAML request.

`GetAllSamlServiceProvidersAsync` returns all registered SPs as an `IAsyncEnumerable<SamlServiceProvider>`, allowing callers to stream results without loading all SPs into memory at once.

## In-Memory Store

The in-memory store is the simplest way to register SPs. It is configured at startup with a static list of `SamlServiceProvider` objects and is ideal for development, testing and smaller deployments. For a working example, see the [SAML 2.0 Basic sample](/identityserver/samples/saml.mdx).

Register the in-memory store using the IdentityServer builder:

```csharp
// Program.cs
builder.Services.AddIdentityServer()
    .AddSaml()
    .AddInMemorySamlServiceProviders(
    [
        new()
        {
            EntityId = "https://sp.example.com",
            DisplayName = "Example SP",
            AllowedScopes = { "openid", "profile" },
            AssertionConsumerServiceUrls =
            [
                new()
                {
                    Location = "https://sp.example.com/acs",
                    Binding = SamlBinding.HttpPost,
                    Index = 0,
                    IsDefault = true
                }
            ]
        }
        
    ]
    );
```

The in-memory store validates each SP when you add it. Duplicate entity IDs throw an `ArgumentException`, and SPs with `Enabled = false` aren't returned.

## Entity Framework Core Store

In production you'll usually keep your service providers in a database. The `Duende.IdentityServer.EntityFramework` package includes an EF Core store for that, and `AddConfigurationStore()` (named `AddEntityFrameworkConfigurationStore()` since IdentityServer 8.1; `AddConfigurationStore()` still works but is marked obsolete) registers it, so your SPs live next to the rest of your IdentityServer configuration:

```csharp
// Program.cs
builder.Services.AddIdentityServer()
    .AddSaml()
    .AddConfigurationStore(options =>
    {
        options.ConfigureDbContext = b =>
            b.UseSqlServer(connectionString);
    });
```

Like the rest of the configuration store, the SAML tables are created through your EF Core migrations.

## Custom Store

For deployments that need a store not covered by the built-in options, implement `ISamlServiceProviderStore` backed by your own data store (e.g., a NoSQL database or external configuration service). Register your implementation using `AddSamlServiceProviderStore<T>()` on the IdentityServer builder.

Your implementation must handle concurrent reads efficiently. Consider registering your store with [`AddSamlServiceProviderStoreCache<T>()`](#caching) instead, since `FindByEntityIdAsync` is called on every SAML request.

```csharp
// Program.cs
builder.Services.AddIdentityServer()
    .AddSaml()
    .AddSamlServiceProviderStore<MySamlServiceProviderStore>();
```

```csharp
// MySamlServiceProviderStore.cs
public class MySamlServiceProviderStore : ISamlServiceProviderStore
{
    private readonly IServiceProviderRepository _repository;

    public MySamlServiceProviderStore(IServiceProviderRepository repository)
    {
        _repository = repository;
    }

    public async Task<SamlServiceProvider?> FindByEntityIdAsync(
        string entityId,
        CancellationToken cancellationToken)
    {
        var record = await _repository.FindByEntityIdAsync(entityId, cancellationToken);
        if (record is null)
            return null;

        return new SamlServiceProvider
        {
            EntityId = record.EntityId,
            DisplayName = record.DisplayName,
            AssertionConsumerServiceUrls = record.AcsEndpoints.Select(e => new IndexedEndpoint
            {
                Location = e.Url,
                Binding = SamlBinding.HttpPost,
                Index = e.Index,
                IsDefault = e.IsDefault
            }).ToList(),
            // ... map remaining properties
        };
    }

    public async IAsyncEnumerable<SamlServiceProvider> GetAllSamlServiceProvidersAsync(
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        await foreach (var record in _repository.GetAllAsync(cancellationToken))
        {
            yield return new SamlServiceProvider
            {
                EntityId = record.EntityId,
                DisplayName = record.DisplayName,
                // ... map remaining properties
            };
        }
    }
}
```

## Runtime Validation

When you call `AddSamlServiceProviderStore<T>()`, IdentityServer wraps your store with a `ValidatingSamlServiceProviderStore<T>` that runs configuration checks (see [`ISamlServiceProviderConfigurationValidator`](/identityserver/reference/v8/saml/saml-service-provider-configuration-validator.md)) on every SP loaded from the store.

The default validator (`DefaultSamlServiceProviderConfigurationValidator`) checks the following:

* `EntityId` is required.
* At least one Assertion Consumer Service URL is required.
* All ACS URLs must use `SamlBinding.HttpPost`. HTTP Redirect is not supported for SAML Response delivery.
* At least one `AllowedScopes` entry is required.
* `AssertionLifetime` must be positive (if set).
* `ClockSkew` must be non-negative (if set).
* `RequestMaxAge` must be positive (if set).

If an SP fails validation, it's treated as if it doesn't exist: the store returns `null` and an `InvalidSamlServiceProviderConfigurationEvent` is raised. This means a misconfigured SP is silently rejected at runtime rather than causing an unhandled exception.

You can replace the default validator with your own implementation. See [Extensibility: ISamlServiceProviderConfigurationValidator](/identityserver/saml/extensibility.md#isamlserviceproviderconfigurationvalidator) for details.

## Caching

For custom stores, you can add a caching layer by calling `AddSamlServiceProviderStoreCache<T>()` instead of `AddSamlServiceProviderStore<T>()`. This wraps your store with `CachingSamlServiceProviderStore<T>`, which uses `HybridCache` to cache SP lookups.

Validation still runs: the caching layer wraps the validating store, so only valid SPs are cached. Invalid SPs are rejected before they reach the cache.

The cache duration is controlled by `IdentityServerOptions.Caching.SamlServiceProviderStoreExpiration` (default: 15 minutes).

To register your store with caching:

```csharp
// Program.cs
builder.Services.AddIdentityServer()
    .AddSaml()
    .AddSamlServiceProviderStoreCache<MySamlServiceProviderStore>();
```

To configure the cache expiration:

```csharp
// Program.cs
builder.Services
    .AddIdentityServer(options =>
    {
        options.Caching.SamlServiceProviderStoreExpiration = TimeSpan.FromMinutes(30);
    })
    .AddSaml()
    .AddSamlServiceProviderStoreCache<MySamlServiceProviderStore>();
```

## Full Configuration Example

The following example shows a fully configured `SamlServiceProvider` with signing, single logout, and claim mappings. This object can be used directly with the in-memory store or returned from a custom `ISamlServiceProviderStore` implementation.

:::note
All `AssertionConsumerServiceUrls` entries must use `SamlBinding.HttpPost`. HTTP-Redirect is not supported for SAML Response delivery. If you configure an ACS endpoint with `SamlBinding.HttpRedirect`, the SP will fail runtime validation and be rejected.
:::

```csharp
new SamlServiceProvider
{
    EntityId = "https://sp.example.com",
    DisplayName = "Example SP",
    Enabled = true,

    // Claims available to the SP (identity resources only)
    AllowedScopes = { "openid", "profile" },

    // Assertion Consumer Service
    AssertionConsumerServiceUrls =
    [
        new()
        {
            Location = "https://sp.example.com/acs",
            Binding = SamlBinding.HttpPost,
            Index = 0,
            IsDefault = true
        }
    ],

    // Single Logout Service
    SingleLogoutServiceUrls = 
    [
        new()
        {
            Location = "https://sp.example.com/saml/slo",
            Binding = SamlBinding.HttpRedirect,
        }
    ],

    // Signing
    SigningBehavior = SamlSigningBehavior.SignAssertion,
    RequireSignedAuthnRequests = true, // bool?: null falls back to global SamlOptions.WantAuthnRequestsSigned
    Certificates = 
    [
        new()
        {
            Certificate = myCertificate,
            Use = KeyUse.Signing
        }
    ],

    // NameID
    DefaultNameIdFormat = SamlConstants.NameIdentifierFormats.Unspecified,

    // Claims
    ClaimMappings = new Dictionary<string, string>
    {
        ["department"] = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/department",
    },
}
```

`Certificates` holds the SP's public certificates. IdentityServer uses them to verify the signatures on messages the SP sends, such as signed authentication requests. See [`ServiceProviderCertificate`](/identityserver/saml/configuration.mdx#serviceprovidercertificate) for the details.

See [SAML Configuration](/identityserver/saml/configuration.mdx) for full property documentation.

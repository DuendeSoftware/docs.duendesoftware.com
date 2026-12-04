---
title: "Data Extension Schemas"
description: "Define and validate custom properties on IdentityServer clients, resources and identity providers using Duende Storage data extension schemas"
date: 2026-12-04
sidebar:
  label: "Schemas"
  order: 40
---

Data extension schemas let you add typed properties to configuration entities without changing the Duende storage
database schema. Values remain part of the entity, while schema metadata defines their type, validation, queryability and
display information.

IdentityServer supports extensions on:

* Clients
* API resources
* API scopes
* Identity resources
* Dynamic identity providers
* SAML service providers

:::note[SAML Service Provider Extensions Are Admin-Only]
SAML service provider extended properties are validated, stored and returned through `ISamlServiceProviderAdmin`, but
they are not projected onto the runtime `SamlServiceProvider` model returned by `ISamlServiceProviderStore`. This is a
deliberate difference from the other configuration types: SAML service providers had no existing runtime `Properties`
dictionary or backward-compatibility contract to preserve. Use these extensions as administration metadata, not as input
to SAML protocol processing.
:::

## In-Memory Or Storage-Backed Schemas

| Schema Store   | Choose It When                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| In-memory      | Schema definitions live with application code, change through deployments and must be identical on every node. |
| Storage-backed | An administration system must create or change schemas at runtime without redeploying IdentityServer.           |

In-memory schemas are the right choice for most applications. You usually add extended properties because your own
code uses them: an IdentityServer extension such as a profile service, a token request validator or your sign-in
pages reads them to make a decision. That code is compiled and deployed with IdentityServer, so the properties it
depends on belong in the same release. Defining them in an in-memory schema keeps schema changes in source control and
release review, next to the code that uses them, while configuration values can still be managed dynamically through
the [admin APIs](/identityserver/data/providers/duende-storage/admin-apis.md).

Storage-backed schemas register `ISchemaAdmin` as well as `ISchemaStore`. They fit when properties are defined at
runtime and no compiled code depends on them, for example fields an administration UI lets operators add and only
displays or searches. They are more dynamic, but your administration
system must coordinate schema compatibility with all running application versions. Use
`AddDynamicSchemas()` when you intentionally need that model. Pass a `StorageInstanceId` to
`AddDynamicSchemas(storageInstanceId)` to store schemas in a non-default instance; see
[Multiple Storage Instances](/identityserver/data/providers/duende-storage/multiple-storage-instances.md).

`AddInMemoryDataExtensionSchemas` only registers the `SchemaConfiguration` instances you pass as singletons; it does not
register `ISchemaStore` or `ISchemaAdmin`, and has no effect when `AddDynamicSchemas()` is used instead.

## Built-in Schemas

Several IdentityServer and User Management features register their own default schema for a well-known `SchemaId`:

| Feature                  | `SchemaId`                       | Default schema                | Registered by               |
| ------------------------- | --------------------------------- | ------------------------------ | ---------------------------- |
| OIDC dynamic providers     | `SchemaId.OidcIdentityProvider` (`"idp:oidc"`) | `BuiltInSchemas.OidcProvider`   | `AddOidcDynamicProvider()`   |
| SAML dynamic providers     | `SchemaId.SamlIdentityProvider` (`"idp:saml"`) | `BuiltInSchemas.SamlProvider`   | `AddSamlDynamicProvider()`   |
| User Management profiles   | `SchemaId.UserProfile`             | `BuiltInSchemas.UserProfile`    | `AddUserManagement(...)`        |

Custom dynamic identity provider types use `SchemaId.BuildIdentityProviderId(type)` instead.

Each of `BuiltInSchemas.OidcProvider`, `BuiltInSchemas.SamlProvider`, and `BuiltInSchemas.UserProfile` returns a new, mutable
`SchemaConfiguration` instance on every access, so you can derive from it without affecting the registered default. For the
user profile schema, including which attributes it defines by default, see
[User Profiles — the built-in profile schema](/identityserver/identity/user-management/fundamentals/profiles.mdx#the-built-in-profile-schema).

### Extending a Built-in Schema

Use `SchemaConfigurationExtensions.Extend` to add attributes (and optionally groups) to a built-in schema, then register the
result as an in-memory schema:

```csharp
// Program.cs
using Duende.IdentityServer.DataExtensions;
using Duende.IdentityServer.Stores.Storage;
using Duende.IdentityServer.Stores.Storage.IdentityProviders;

var region = new TypedAttributeDefinition<string>(
    AttributeCode.Create("region"),
    new ScalarAttributeType(ScalarDataType.String));

builder.Services
    .AddIdentityServer()
    .AddOidcDynamicProvider()
    .AddInMemoryDataExtensionSchemas([BuiltInSchemas.OidcProvider.Extend(region)]);
```

`Extend` throws `InvalidOperationException` if an attribute or group code you pass already exists on the schema. To change
an existing attribute or group instead of adding a new one, register a full replacement schema (see below).

### Replacing a Built-in Schema

Register a full `SchemaConfiguration` that reuses the same `SchemaId` to replace a built-in schema entirely:

```csharp
using Duende.IdentityServer.Stores.Storage;
using Duende.IdentityServer.DataExtensions;

builder.Services
    .AddIdentityServer()
    .AddOidcDynamicProvider()
    .AddInMemoryDataExtensionSchemas([new SchemaConfiguration
    {
        SchemaId = SchemaId.OidcIdentityProvider,
        AttributeDefinitions = [/* your own set, none of the built-in attributes are kept implicitly */]
    }]);
```

A schema you register for the same `SchemaId` as a built-in always wins over the built-in, and registration order relative
to the feature's `Add...` call (`AddOidcDynamicProvider()`, `AddSamlDynamicProvider()`, `AddUserManagement(...)`) does not
matter. If more than one schema is registered for the same `SchemaId`, the one registered last wins.

:::caution[SAML dynamic providers require AddSamlDynamicProvider() for idp:saml attributes]
Creating a SAML identity provider with `ExtendedProperties` that use the `idp:saml` schema (`SchemaId.SamlIdentityProvider`)
now requires calling `AddSamlDynamicProvider()`. It registers the `BuiltInSchemas.SamlProvider` default with the in-memory
schema store that `AddStorage` sets up, in addition to the SAML SP authentication handler; without it, the schema used to
validate those extended properties is not registered. The same applies to OIDC dynamic provider extended properties and
`AddOidcDynamicProvider()`.

This in-memory registration only takes effect for the default, `AddStorage`-provided schema store. When you call
`AddDynamicSchemas()`, `ISchemaStore` and `ISchemaAdmin` resolve to the storage-backed implementation instead, and the
in-memory `idp:oidc`/`idp:saml` schemas registered by `AddOidcDynamicProvider()`/`AddSamlDynamicProvider()` are not used.
In that mode, create the schema in the database yourself, for example:

```csharp
using Duende.IdentityServer.Stores.Storage.IdentityProviders;
using Duende.IdentityServer.DataExtensions;

var result = await schemaAdmin.CreateAsync(BuiltInSchemas.SamlProvider, CancellationToken.None);

if (!result.IsSuccess)
{
    throw new InvalidOperationException(string.Join("; ", result.Errors));
}
```

See [Dynamic Providers — SAML Providers](/identityserver/ui/login/dynamicproviders.mdx#saml-providers).
:::

## Define a Schema

Define typed attributes once and reuse those definitions when assigning values:

```csharp
// ClientDataExtensions.cs
using Duende.IdentityServer.Stores.Storage;
using Duende.IdentityServer.DataExtensions;

public static class ClientDataExtensions
{
    public static readonly TypedAttributeDefinition<string> Department =
        new(
            AttributeCode.Create("department"),
            new ScalarAttributeType(ScalarDataType.String));

    public static readonly TypedAttributeDefinition<int> CostCenter =
        new(
            AttributeCode.Create("cost_center"),
            new ScalarAttributeType(ScalarDataType.Integer));

    public static readonly SchemaConfiguration Schema = new()
    {
        SchemaId = SchemaId.Client,
        DisplayName = "Client extensions",
        Description = "Organization data attached to clients.",
        AttributeDefinitions = [Department, CostCenter]
    };
}
```

`SchemaId.Client`, `SchemaId.ApiResource`, `SchemaId.ApiScope`, `SchemaId.IdentityResource` and
`SchemaId.SamlServiceProvider` select the entity type to extend. Dynamic identity providers use `SchemaId.OidcIdentityProvider`
and `SchemaId.SamlIdentityProvider` (or, for a custom provider type, `SchemaId.BuildIdentityProviderId(type)`) — see
[Built-in Schemas](#built-in-schemas) below. Only register one schema for each ID.

### Case Sensitivity

Each string attribute declares whether its values are compared with or without regard to case, through
`ScalarAttributeType.Casing`. The default is `AttributeCasing.Insensitive`:

```csharp
public static readonly AttributeDefinition ExternalCode = new()
{
    Code = AttributeCode.Create("external_code"),
    AttributeType = new ScalarAttributeType(ScalarDataType.String, AttributeCasing.Sensitive),
    IsUnique = true
};
```

The casing applies to:

* **Unique values:** for an `Insensitive` attribute, `Alice` and `alice` are the same value, so a second entity
  can't use either one. For a `Sensitive` attribute, they are different values.
* **Searches and lookups:** filter expressions and `GetByAttributeAsync` compare an `Insensitive` attribute without
  regard to case, and a `Sensitive` attribute exactly.

Only `String` attributes can be `Sensitive`. Declaring it on another data type throws `ArgumentException`. The casing works the same on every supported database.

Changing `Casing` on an attribute that already has stored values doesn't rewrite them: existing values keep their
old keys until each entity is saved again, so lookups by that attribute can miss them and the uniqueness check
doesn't see them. Save every affected entity again (see the upgrade guide's
[Re-Indexing Existing Users](/identityserver/upgrades/v8_0-to-v8_1.md#re-indexing-existing-users-after-user-management-10)
section) and resolve any values that now collide first.

## Register an In-Memory Schema

Register the schema when configuring IdentityServer:

```csharp
// Program.cs
builder.Services
    .AddIdentityServer()
    .AddStorage(storage => storage.AddSqlite(/* ... */))
    .AddInMemoryDataExtensionSchemas(
        [ClientDataExtensions.Schema]);
```

## Create a Storage-Backed Schema

First configure a database provider and run `IStorageInstanceSchema.MigrateAsync` as described in
[Getting Started](/identityserver/data/providers/duende-storage/getting-started.md#register-duende-storage).
Then register the storage-backed schema services:

```csharp
// Program.cs
builder.Services
    .AddIdentityServer()
    .AddStorage(storage => storage.AddSqlite(/* ... */))
    .AddDynamicSchemas();

// ...

await app.Services
    .GetRequiredService<IStorageInstanceSchema>()
    .MigrateAsync(CancellationToken.None);
```

:::note
This sample migrates at startup for local development only. In production, run migrations as a separate deployment
step. See
[Run Migrations As A Deployment Step](/identityserver/data/providers/duende-storage/databases/index.mdx#run-migrations-as-a-deployment-step).
:::

After the database migration has completed, provision the schema through `ISchemaAdmin`:

```csharp
// Program.cs
using Duende.IdentityServer.DataExtensions;

var schemaAdmin = app.Services.GetRequiredService<ISchemaAdmin>();
var schemaId = ClientDataExtensions.Schema.SchemaId;

var existing = await schemaAdmin.GetAsync(
    schemaId,
    CancellationToken.None);

if (!existing.Found)
{
    var created = await schemaAdmin.CreateAsync(
        ClientDataExtensions.Schema,
        CancellationToken.None);

    if (!created.IsSuccess)
    {
        throw new InvalidOperationException(
            string.Join("; ", created.Errors));
    }
}
```

This example bootstraps an initial definition from code. After that, an administration system can create or update schemas
at runtime through `ISchemaAdmin` without redeploying IdentityServer.

Data extension schemas are records in Duende Storage, not new relational tables. Creating or updating one does not require
a new SQL migration after the common database schema is initialized. Run provisioning from one deployment process to
avoid concurrent instances racing between the get and create operations.

To change a schema, get its current definition and pass the returned version to `ISchemaAdmin.UpdateAsync`. The version
enforces optimistic concurrency. Expose schema administration only through an authenticated, authorized and audited
management path.

### List Schemas

`ISchemaAdmin.QueryAsync` returns a page of `SchemaSummary` records, each with the schema's real `SchemaId`. Schemas
created before Duende Storage assigned schema ids are upgraded the first time they are read by id
(`ISchemaAdmin.GetAsync` or `ISchemaStore.GetAsync`). Until then, `QueryAsync` reports the schema id as unknown. After
upgrading from a version that did not assign schema ids, read every schema you expect to administer by id at least once
so `QueryAsync` results are complete.

## Set Extended Properties

Use the same typed definitions to add values to an administration model:

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.DataExtensions;

var extensions = new AttributeValueCollection();
extensions.Set(ClientDataExtensions.Department, "Sales");
extensions.Set(ClientDataExtensions.CostCenter, 4100);

var client = new CreateClient
{
    ClientId = "sales-dashboard",
    AllowedGrantTypes = ["client_credentials"],
    ExtendedProperties = extensions
};

var result = await clientAdmin.CreateAsync(client, cancellationToken);
```

The admin API rejects unknown properties, values of the wrong type, missing required properties and duplicate values for
attributes marked as unique. Set `IsQueryable` only for values that your administration experience must filter or sort;
queryable fields require additional database indexing and storage. See
[Querying Admin APIs](/identityserver/data/providers/duende-storage/querying.md) for what queryable, sortable and
unique mean in practice: filter expressions, typed sorting, lookup by a unique attribute, and the errors raised for a
non-queryable or non-sortable field.

Treat schema changes like contract changes. Adding an optional property is usually compatible. Renaming or removing a
property, changing its type or making it required can invalidate existing entities and older application versions.

## Validation on save and after a schema change

Saving an entity validates every extended attribute value against the schema. This includes nested properties, list
elements and explicit nulls, not only the top-level value. A property the schema doesn't define, or a value of the
wrong type at any nesting depth, fails the save with a `validation_failed` storage error naming the attribute and the
offending property, element index or type. Nothing is stored when validation fails.

### Reading An Entity After A Schema Change

Schema changes don't rewrite stored entities. When a change makes an attribute, a nested property or a list element
type stricter, or removes it, reading an entity leaves out the values that no longer fit its current schema, at any
nesting depth.

Every entity type with extended attributes reads through one shared reader: user profiles, clients, API scopes, API
resources, identity resources, dynamic identity providers, SAML service providers and Spaces. When that reader skips
at least one value, it logs a single `Warning`-level entry per entity read (once per cache fill, for a runtime store
registered with a caching wrapper such as `AddClientStoreCache<T>`), naming the entity type, its natural key (the
identifier an administrator recognizes, such as a client ID or a subject ID, not its storage ID), the schema ID, and
the affected paths (`code` for a top-level attribute, `code.prop` for a nested property, `code[2]` for a list
element), up to 20 paths before the message switches to "and N more". The warning never logs the stored values.

### Saving An Entity After A Schema Change

:::caution[Saving permanently removes left-out values]
Saving an entity stores only what the read returned. Any value the read left out is removed permanently.
:::

If the value left out was for a required attribute, the entity reads back without it. Saving it unchanged then fails
with `validation_failed` ("Required attribute ... is missing") until you supply a value for that attribute.

### Date And DateTime Text Format

Date and DateTime attribute values share one text format everywhere a value is written or read, except the internal
unique-key representation used for uniqueness and lookups:

* **Date:** `yyyy-MM-dd`.
* **DateTime:** ISO 8601 with the value's offset always explicit, and the fractional-second part trimmed of
  trailing zeros (left out entirely when it is zero), for example `2026-01-01T00:00:00+00:00` rather than
  `2026-01-01T00:00:00.0000000+00:00`.

This format is used for storage, SCIM input and output, ID token and userinfo claims, and runtime `Properties`.
Reading a stored DateTime value without an explicit offset is always rejected, since nothing that writes a stored
value produces one. SCIM input follows `xsd:dateTime`: a value without an offset is accepted and read as UTC, and a
value that isn't valid `xsd:dateTime` is rejected with a 400 response and `scimType` `invalidValue`.

### Null Handling: SCIM Compared To The Admin, Self-Service And Import APIs

SCIM input (`POST`, `PUT` and `PATCH`, including a value-filter `PATCH` path) treats a `null` — at the top level, for
a nested sub-attribute, or for a list element — as unassigned: the key or element is left out instead of producing
a stored null, per [RFC 7643 section 2.5](https://www.rfc-editor.org/rfc/rfc7643#section-2.5).

The admin, self-service and import APIs take built values, not a wire format, so they reject a `null` instead: a
top-level `null`, a nested property that is `null`, or a list element that is `null` all fail the save with
`validation_failed`.

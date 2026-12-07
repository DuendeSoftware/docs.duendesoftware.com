---
title: "Querying Admin APIs"
description: "Filter, sort and paginate Duende Storage admin API queries using the SCIM-style filter syntax, typed filters and extended attributes"
date: 2026-12-04
sidebar:
  label: "Querying Admin APIs"
  order: 35
---

Every admin interface in [Configuration Admin APIs](/identityserver/data/providers/duende-storage/admin-apis.md) exposes
a `QueryAsync` method that accepts a `QueryRequest<TFilter, TSort>`: a typed filter or a
[filter expression](#filter-expressions), a sort, and a pagination range. This page walks through the full set of
options with one end-to-end example on clients, then lists the equivalent filter, sort and field types for every other
admin interface.

## Worked Example: Querying Clients By Region And Code

### Extend The Client Schema

Define two attributes on the client schema: a queryable, sortable `region` string, and a unique `external_code` string
that identifies a client in an external system:

```csharp
// ClientDataExtensions.cs
using Duende.IdentityServer.Stores.Storage;
using Duende.IdentityServer.DataExtensions;

public static class ClientDataExtensions
{
    public static readonly TypedAttributeDefinition<string> Region =
        new(
            AttributeCode.Create("region"),
            new ScalarAttributeType(ScalarDataType.String));

    public static readonly AttributeDefinition ExternalCode = new()
    {
        Code = AttributeCode.Create("external_code"),
        AttributeType = new ScalarAttributeType(ScalarDataType.String),
        IsUnique = true
    };

    public static readonly SchemaConfiguration Schema = new()
    {
        SchemaId = SchemaId.Client,
        DisplayName = "Client extensions",
        AttributeDefinitions = [Region, ExternalCode]
    };
}
```

`IsQueryable` defaults to `true` on `AttributeDefinition`, so both attributes are queryable without setting it
explicitly. See [Define a Schema](/identityserver/data/providers/duende-storage/schemas.md#define-a-schema) and
[Set Extended Properties](/identityserver/data/providers/duende-storage/schemas.md#set-extended-properties) for the
general mechanics; this page covers what queryable, sortable and unique mean once values exist.

Register it as an in-memory schema, as shown in
[Register an In-Memory Schema](/identityserver/data/providers/duende-storage/schemas.md#register-an-in-memory-schema):

```csharp
// Program.cs
builder.Services
    .AddIdentityServer()
    .AddStorage(storage => storage.AddSqlite(/* ... */))
    .AddConfigurationStorage()
    .AddInMemoryDataExtensionSchemas([ClientDataExtensions.Schema]);
```

### Create A Client With Extended Properties

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin;
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.DataExtensions;
using Duende.IdentityServer.Models;

static Task<SaveResult<ClientId>> CreateRegionalClient(
    IClientAdmin admin,
    CancellationToken cancellationToken)
{
    var extensions = new AttributeValueCollection();
    extensions.Set(ClientDataExtensions.Region, "emea");
    extensions.Set(ClientDataExtensions.ExternalCode, "crm-0042");

    return admin.CreateAsync(
        new CreateClient
        {
            ClientId = "crm-worker",
            ClientName = "CRM worker",
            AllowedGrantTypes = ["client_credentials"],
            ClientSecrets =
            [
                new CreateClientSecret
                {
                    // Replace this with a secret from a secure source,
                    // such as Azure Key Vault.
                    PlaintextValue = "replace-with-a-secret-from-a-secure-source"
                }
            ],
            ExtendedProperties = extensions
        },
        cancellationToken);
}
```

### Reading Extended Properties At Runtime

The runtime `Client` model (the one `ProfileDataRequestContext.Application` exposes, pattern-matched to `Client`, in a
custom `IProfileService`, and the one `ICustomTokenRequestValidator` sees through the validated request) does not
expose typed `ExtendedProperties`. It carries a flat `IDictionary<string, string> Properties` instead, populated from
every attribute the schema defines, of any type, formatted as an invariant string:

```csharp
// RegionClaimsProfileService.cs
using Duende.IdentityServer.Models;
using Duende.IdentityServer.Services;
using System.Security.Claims;
using System.Threading;

public class RegionClaimsProfileService : IProfileService
{
    public Task GetProfileDataAsync(ProfileDataRequestContext context, CancellationToken cancellationToken)
    {
        if (context.Application is Client client &&
            client.Properties.TryGetValue("region", out var region))
        {
            context.IssuedClaims.Add(new Claim("region", region));
        }

        return Task.CompletedTask;
    }

    public Task IsActiveAsync(IsActiveContext context, CancellationToken cancellationToken)
    {
        context.IsActive = true;
        return Task.CompletedTask;
    }
}
```

`region` is a `ScalarDataType.String` attribute, so it round-trips through `Properties` as-is. A non-string scalar
(Boolean, Integer, Decimal, Date, DateTime) is formatted as its invariant text form, for example `"true"`/`"false"`
for Boolean, and the shared Date/DateTime format described in
[Validation on save and after a schema change](/identityserver/data/providers/duende-storage/schemas.md#date-and-datetime-text-format)
for Date and DateTime. A Complex or List attribute is flattened into one key per leaf, using the same path syntax as
the schema-compliance read warning: `address.street` for a nested property, `tags[0]` for a list element,
`addresses[0].street` for a property nested inside a list element. An empty list or complex value produces no keys
at all. Read a non-flattened, typed value through the admin API instead:


```csharp
// ConfigurationAdmin.cs
var result = await clientAdmin.GetByAttributeAsync(
    ClientDataExtensions.ExternalCode.Code,
    "crm-0042",
    cancellationToken);

if (result.Found)
{
    Console.WriteLine($"Client: {result.Item.ClientId}, version {result.Version}");
}
```

## Typed Query

`QueryRequest.Create<TFilter, TSort>(...)` builds a request from a typed filter object. For clients, this is
`ClientFilter` and `ClientSortField`:

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.Models;

var request = QueryRequest.Create<ClientFilter, ClientSortField>(
    new ClientFilter { ClientName = "worker" });

var page = await clientAdmin.QueryAsync(request, cancellationToken);

foreach (var client in page.Results)
{
    Console.WriteLine($"{client.Id}: {client.ClientId}");
}
```

`ClientFilter` only covers the built-in client properties (`ClientId`, `ClientName`, `Enabled`, `GrantType`,
`AllowedScope`); it has no property for extended attributes such as `region` or `external_code`. To filter or sort by
an extended attribute, use a filter expression instead.

## Filter Expressions

`FilterBy<TFilter>` converts implicitly from a `SearchExpression`, so you can pass one directly wherever a
`QueryRequest<TFilter, TSort>.Filter` is expected:

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.Models;

SearchExpression filter = SearchExpression.Create("region eq \"emea\"");
FilterBy<ClientFilter> filterBy = filter;

var page = await clientAdmin.QueryAsync(
    QueryRequest.Create<ClientFilter, ClientSortField>(filterBy), cancellationToken);
```

A `SearchExpression` and a typed `ClientFilter` are mutually exclusive on one request: `FilterBy<TFilter>` carries
either `SearchExpressionValue` or `FilterValue`, never both.

The expression syntax follows the SCIM filter syntax,
[RFC 7644 section 3.4.2.2](https://www.rfc-editor.org/rfc/rfc7644#section-3.4.2.2). A field name resolves to a
built-in field first (for clients, the names in `ClientQueryFields`, case-insensitive); if no built-in field has that
name, it resolves to a queryable extended attribute of the schema instead, under its bare attribute code.

```
clientName sw "worker"
region eq "emea"
region eq "emea" and enabled eq true
clientName co "crm" or region eq "apac"
external_code pr
(region eq "emea" or region eq "apac") and enabled eq true
```

### Operators

Supported comparison operators are `eq`, `ne`, `co` (contains), `sw` (starts with), `ew` (ends with), `gt`, `ge`,
`lt`, `le` and the unary `pr` (present, i.e. has a value). `and`, `or` and `not` combine conditions, and parentheses
group them. Keywords and operators (`eq`, `and`, `or`, `not`, `pr`, `true`, `false`, …) are case-insensitive, matching
field name resolution.

Two implementation limits go beyond the RFC: an expression can nest parentheses or brackets at most 100 levels deep,
and combine at most 30 conditions. Both throw `InvalidQueryException` with `InvalidQueryReason.InvalidExpression` when
exceeded.

### Multi-Valued Fields

On a multi-valued string field (for example a client's `grantType`), `co`, `sw` and `ew` match when at least
one element contains, starts with or ends with the value. `eq`/`ne` compare whole elements.

### Complex Attributes

A complex-attribute bracket filter (`emails[type eq "work"]`) is supported by the parser for
attributes that have nested properties; the built-in admin fields and the `region`/`external_code` attributes in this
example are scalar, so they don't use it. Inside a bracket filter, conditions on the same nested item can be combined
with `and`, `or` and `not`; `not` matches an item that doesn't have the sub-attribute at all. Brackets can't be
nested inside a bracket filter; a nested bracket throws `InvalidQueryException` with reason `InvalidExpression`.

## Sorting

Sort by a typed field, or an extended attribute, but never both at once: `SortBy<TSort>` carries one or the other:

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Models;

// By a typed, built-in field:
SortBy<ClientSortField> byName = SortBy.Ascending(ClientSortField.ClientName);
SortBy<ClientSortField> byNameDescending = SortBy.Descending(ClientSortField.ClientName);

// By a queryable, single-valued extended attribute:
SortBy<ClientSortField> byRegion = SortBy.Attribute(ClientDataExtensions.Region.Code, SortDirection.Descending);

// SortBy.Attribute also accepts an AttributeDefinition, and a TypedAttributeDefinition<T>
// converts to it implicitly, so you can pass ClientDataExtensions.Region directly:
SortBy<ClientSortField> byRegionDirect = SortBy.Attribute(ClientDataExtensions.Region, SortDirection.Ascending);

// QueryRequest.Create(...) only accepts a typed sort field; an attribute sort needs the
// object initializer instead, since QueryRequest<TFilter, TSort>.Sort accepts both:
var request = new QueryRequest<ClientFilter, ClientSortField> { Sort = byRegion };
var page = await clientAdmin.QueryAsync(request, cancellationToken);
```

An attribute sort requires the attribute to be queryable and single-valued; sorting by a multi-valued attribute throws
`InvalidQueryException` with `InvalidQueryReason.AttributeNotSortable`.

String values sort by character code, not alphabetically for a language: uppercase letters come before lowercase
ones, so `Zebra` sorts before `apple`, and accented letters sort after all unaccented ones. If your UI needs
language-aware ordering, sort the page in your application.

## Filter And Sort By Creation And Update Time

Every admin interface in the table below accepts `created_at` and `last_updated_at` in a filter expression, and has
`Created`/`LastUpdated` members on its typed sort enum (for clients, `ClientSortField.Created`/`.LastUpdated`). There
are no typed filter properties for these two fields; use a `SearchExpression` to filter by them.

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.Models;

var cutoff = DateTimeOffset.UtcNow.AddDays(-7).ToString("O");

SearchExpression recentClients = SearchExpression.Create($"{ClientQueryFields.Created} gt \"{cutoff}\"");
FilterBy<ClientFilter> filterBy = recentClients;

var request = new QueryRequest<ClientFilter, ClientSortField>
{
    Filter = filterBy,
    Sort = SortBy.Descending(ClientSortField.LastUpdated)
};

var page = await clientAdmin.QueryAsync(request, cancellationToken);
```

The value a filter expression compares `created_at`/`last_updated_at` against is a string, parsed the same way
regardless of entity type: `DateTimeOffset.TryParse` with invariant culture and `DateTimeStyles.AssumeUniversal`, so
a round-trip ISO 8601 string (`DateTimeOffset.ToString("O")`) always works, and a date-only string (`"2024-01-01"`) is
read as UTC midnight. All comparison operators apply (`eq`, `ne`, `gt`, `ge`, `lt`, `le`); `pr` is also valid, since
both fields always have a value.

`Created` is when the entity was first saved; `LastUpdated` is the time of the last successful save, whether or not
any value changed, including a save that doesn't change the configuration (for example client and API resource
secret changes, or a user's active state change, which rewrites the profile). Changes that only add or remove a
link, such as a role assignment or group membership, don't change `LastUpdated` of the user, role or group. Both names are reserved in every
entity's schema, so a custom attribute can't be named `created_at` or `last_updated_at`, and both are required
`DateTimeOffset` properties on every list item and `GetAsync`/`QueryAsync` result model, so you don't need a
separate read to show them.

## Lookup By A Unique Attribute

`GetByAttributeAsync` reads the one entity, if any, that holds a given value for a unique extended attribute:

```csharp
// ConfigurationAdmin.cs
var result = await clientAdmin.GetByAttributeAsync(
    ClientDataExtensions.ExternalCode.Code,
    "crm-0042",
    cancellationToken);

if (!result.Found)
{
    throw new InvalidOperationException("No client with that external code.");
}
```

It returns not-found both when no entity holds the value and when the attribute isn't marked `IsUnique` in the
current schema. Saving a second entity with a value already held by another one for a unique attribute fails instead
of silently overwriting the first:

```csharp
var result = await clientAdmin.CreateAsync(duplicateClient, cancellationToken);

if (!result.IsSuccess)
{
    // result.Errors contains a StorageError with Code "duplicate_value" and
    // PropertyNames containing "ExtendedProperties.external_code".
}
```

## Paging

Every admin `QueryAsync` takes a `DataRange` that selects which part of the results to return, and returns a
`QueryResult<T>`. There are three kinds of range:

| Range                                     | Use it for                                                              | Totals                       |
|-------------------------------------------|-------------------------------------------------------------------------|------------------------------|
| `DataRange.FromPage(page, pageSize)`      | Page numbers in a UI ("page 3 of 12")                                   | `TotalCount`, `TotalPages` |
| `DataRange.FromOffset(skip, take)`        | Skipping a known number of rows                                         | `TotalCount`, `TotalPages` |
| `DataRange.FromContinuationToken(...)`    | Walking through every row, for example in a background job              | Not returned                 |

The same code works for every admin in the [table below](#all-admins).

### Page Numbers

Page numbers start at `1`. The page size defaults to `DataRangeSize.Default` and can be at most
`DataRangeSize.MaxValue` (1000). With a page or offset range, the result includes `TotalCount` and `TotalPages`,
so you can render a pager:

```csharp
using Duende.IdentityServer.Admin.Clients;
using Duende.IdentityServer.Models;

var request = new QueryRequest<ClientFilter, ClientSortField>
{
    Sort = SortBy.Ascending(ClientSortField.ClientName),
    Range = DataRange.FromPage(3, 25) // page 3, 25 clients per page
};

var page = await clientAdmin.QueryAsync(request, cancellationToken);

foreach (var client in page.Results)
{
    Console.WriteLine(client.ClientId);
}

Console.WriteLine($"Page 3 of {page.TotalPages} ({page.TotalCount} clients)");
```

Use a sort with page numbers to keep the result order deterministic. Rows added or deleted between requests can still
shift rows between pages. To walk through every row, use a cursor instead.

### Cursor Paging

Use `ResultsToken` to continue a cursor query and `HasNextResults` to decide when to stop:

```csharp
// ConfigurationAdmin.cs
using Duende.IdentityServer.Admin.ApiScopes;
using Duende.IdentityServer.Models;

var filter = new ApiScopeFilter { Name = "inventory" };
DataRange range = ContinuationTokenDataRange.Beginning();

while (true)
{
    var request = QueryRequest.Create<ApiScopeFilter, ApiScopeSortField>(filter, range);
    var page = await apiScopes.QueryAsync(request, cancellationToken);

    foreach (var scope in page.Results)
    {
        Console.WriteLine($"{scope.Id}: {scope.Name}");
    }

    if (!page.HasNextResults)
    {
        break;
    }

    range = DataRange.FromContinuationToken(page.ResultsToken);
}
```

Keep these rules in mind when traversing pages:

* User profile cursor queries require a sort, for example `UserProfileSortField.Created`; without one,
  `IUserProfileAdmin.QueryAsync` throws `NotSupportedException`. The other admins fall back to a default order.
* Check `HasNextResults`. `ResultsToken` can be present on the last page.
* Use `HasPreviousResults` and `PreviousToken` to go back. Keep the same sort. Don't reverse the sort or the returned
  rows.
* Tokens are bound to the entity type and sort. They are not bound to the filter or search value. Keep the same
  filter and search value throughout a traversal. Changing a filter applies the new filter from the old cursor
  position.
* Tokens from the earlier format are rejected with `InvalidContinuationTokenException` rather than silently restarting
  at the first page. The same exception identifies malformed tokens and sort mismatches.

Cursor queries use a deterministic order:

* Missing sort values come last when sorting ascending, and first when sorting descending (per RFC 7644 §3.4.2.3).
* The entity ID breaks ties.
* Without an explicit sort, the entity ID determines the order.

The flag for the direction queried (`HasNextResults` or `HasPreviousResults`) is exact. The flag for the other
direction is inferred from the cursor position. If rows on that side have since been deleted, an inferred `true` can
lead to an empty page.

String values used by cursor-sorted fields are limited to 500 characters and cannot contain the null character
`U+0000`. When a save builds indexed fields, it validates their values and throws `ArgumentException` for an invalid
string. A value longer than 500 characters saved before this limit was enforced can fail when the cursor token is
created.

## Errors

A malformed or unsupported filter or sort throws `InvalidQueryException` (an `ArgumentException` with `ParamName`
always `"request"`) before any data is read. `Reason` tells you why, and `Field` names the field the error is about
when there is one:

| `InvalidQueryReason`   | Meaning                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `UnknownAttribute`     | The name isn't a built-in field or a queryable extended attribute of the schema.                 |
| `AttributeNotQueryable`| The name is an extended attribute, but the schema doesn't mark it queryable.                      |
| `AttributeNotSortable` | The name can't be sorted on: a built-in field that isn't a typed sort field, or a multi-valued attribute. |
| `NotSupported`         | The entity, or this query, doesn't support filtering or sorting on extended attributes at all.    |
| `InvalidExpression`    | The filter expression is malformed, uses unsupported syntax, or compares a field with a value of the wrong type. |
| `SchemaTypeRequired`   | An extended attribute name can't be resolved without first stating the entity's schema type (dynamic identity providers, listed in the table below). |

A malformed or incompatible continuation token throws `InvalidContinuationTokenException` instead of silently
restarting at the first page. `Reason` tells you why:

| `InvalidContinuationTokenReason` | Meaning                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| `Malformed`                       | The token isn't valid Base64Url, its length doesn't match any known layout, it has reserved flag bits set, or a value it carries is out of range. |
| `UnsupportedVersion`               | The token's format version isn't understood by this version of Duende IdentityServer.     |
| `SortMismatch`                      | The token's sort fingerprint (entity type, field, field kind and direction) doesn't match the query it was supplied with. |

## Reserved Names

An attribute code equal to a built-in search field's name (for clients: `clientId`, `clientName`, `enabled`,
`grantType`, `allowedCorsOrigin`, `created_at`, `last_updated_at`) is rejected when the schema is saved or registered,
so an extended attribute can never shadow a built-in field. The same applies to every entity listed below, using its
own built-in field names.

## All Admins

| Admin interface             | Typed filter                  | Filter properties | Typed sort field                | Sort fields | Built-in field names                 | Notes |
| ---------------------------- | ------------------------------ | ------------------- | --------------------------------- | ------------- | -------------------------------------- | ----- |
| `IClientAdmin`               | `ClientFilter`                 | `ClientId`, `ClientName`, `Enabled`, `GrantType`, `AllowedScope` | `ClientSortField`                 | `ClientId`, `ClientName`, `Enabled`, `Created`, `LastUpdated` | `ClientQueryFields`                     | `ClientFilter.AllowedScope` (exact scope match) is only available through the typed filter, not through an expression. |
| `IApiResourceAdmin`          | `ApiResourceFilter`             | `Name`, `Scope`, `Enabled` | `ApiResourceSortField`            | `Name`, `Enabled`, `Created`, `LastUpdated` | `ApiResourceQueryFields`                | `ApiResourceFilter.Scope` (exact scope match) is only available through the typed filter. |
| `IApiScopeAdmin`             | `ApiScopeFilter`                | `Name`, `Enabled` | `ApiScopeSortField`               | `Name`, `Enabled`, `Created`, `LastUpdated` | `ApiScopeQueryFields`                   | — |
| `IIdentityResourceAdmin`     | `IdentityResourceFilter`        | `Name`, `Enabled` | `IdentityResourceSortField`       | `Name`, `Enabled`, `Created`, `LastUpdated` | `IdentityResourceQueryFields`           | — |
| `IIdentityProviderAdmin`     | `IdentityProviderFilter`        | `Scheme`, `DisplayName`, `Enabled`, `Type` | `IdentityProviderSortField`       | `Scheme`, `DisplayName`, `Enabled`, `Type` | `IdentityProviderQueryFields`           | Extended attributes depend on the provider's schema (`SchemaId.OidcIdentityProvider`, `SchemaId.SamlIdentityProvider`, or a custom type's `SchemaId.BuildIdentityProviderId(type)`); to filter or sort by one, call the `QueryAsync(SchemaId, QueryRequest, CancellationToken)` overload that states which schema applies. The plain `QueryAsync(QueryRequest, CancellationToken)` overload throws `InvalidQueryException` with `SchemaTypeRequired` for an unknown name. |
| `ISamlServiceProviderAdmin`  | `SamlServiceProviderFilter`     | `EntityId`, `DisplayName`, `Enabled` | `SamlServiceProviderSortField`    | `EntityId`, `DisplayName`, `Enabled`, `Created`, `LastUpdated` | `SamlServiceProviderQueryFields`        | Extended properties are admin-only. See [SAML Service Provider Extensions Are Admin-Only](/identityserver/data/providers/duende-storage/schemas.md#in-memory-or-storage-backed-schemas). |
| `IUserProfileAdmin`          | `UserProfileFilter`             | `Active` | `UserProfileSortField`            | `Active`, `Created`, `LastUpdated` | `UserProfileQueryFields`                | The only built-in filter property is `Active` (the user's active state, not a schema attribute). The built-in field name `active` is reserved; a profile schema can't define its own `active` attribute. Every other field name is an extended attribute of the current profile schema. |
| `IRoleAdmin`                 | `RoleFilter`                    | `Name`, `Description` | `RoleSortField`                   | `Name`, `Description`, `Created`, `LastUpdated` | `RoleQueryFields`                       | Roles have no extended attributes: only `name` and `description` are entity-specific fields. |
| `IGroupAdmin`                | `GroupFilter`                   | `Name`, `Description` | `GroupSortField`                  | `Name`, `Description`, `Created`, `LastUpdated` | `GroupQueryFields` (`displayName`, `externalId`, `created_at`, `last_updated_at`) | Groups have no extended attributes. Filter on `externalId`, for example to find a group by the identifier a SCIM client assigned, with a filter expression. |
| `ISpaceAdmin`                | `SpaceFilter`                   | `Name`, `Enabled`, `IsDeleted` | `SpaceSortField`                 | `Name`, `Enabled`, `Created`, `LastUpdated` | `SpaceQueryFields`                      | Adds `isDeleted` (logical deletion) alongside `name` and `enabled`. |

See [Data Extension Schemas](/identityserver/data/providers/duende-storage/schemas.md) for how to define, register and
extend the schema behind each of these entity types' extended attributes. Every admin below also accepts `created_at`
and `last_updated_at` in a filter expression and has `Created`/`LastUpdated` on its typed sort enum. See
[Filter And Sort By Creation And Update Time](#filter-and-sort-by-creation-and-update-time) above.

---
title: "Database Migrations In A CI/CD Pipeline"
description: "Run database migrations as a repeatable pipeline stage for Duende Storage or Entity Framework, with a GitHub Actions example, exit-code gating and readiness checks"
date: 2026-12-04
sidebar:
  label: "Database Migrations"
  order: 18
---

Don't migrate the database from your application's startup code. Run migrations as a separate deployment step,
before any new application instance starts serving traffic, using an identity that has permission to change the
schema. Your application's own connection string doesn't need that permission, and shouldn't have it.

This applies the same way whether you use [Duende Storage](/identityserver/data/providers/duende-storage/index.mdx)
or [Entity Framework Core](/identityserver/data/providers/entityframework-core.mdx). The two differ in which
commands you run, not in the shape of the pipeline.

## Principles

* **Never migrate at application startup in a shared environment.** The migration scripts aren't guaranteed to be
  safe when several processes run them at the same time, and a scale-out or rolling deployment starts several
  instances together.
* **Run migrations as a separate deployment step**, from a build agent or a machine that can reach the database,
  with a connection string or identity that has schema-change rights the application doesn't get.
* **Back up the database first.** Use your database engine's own backup tools. Keep the backup until you've
  confirmed the new version is healthy.
* **Check whether a rolling upgrade is possible before you plan the deployment.** With 8.1 and Duende Storage, it
  isn't: old and new instances can't serve traffic against the same database at once; see
  [Upgrades That Change The Stored Data Format](/identityserver/data/providers/duende-storage/databases/index.mdx#upgrades-that-change-the-stored-data-format).
  With Entity Framework, it depends on the migration: a rolling upgrade is only safe when nothing in it changes or
  removes a column, table, or constraint that the old application version still reads or writes. When a migration
  does change something the old version uses, treat it the same as Duende Storage: stop the old instances before you
  migrate, and don't start the new ones until the migration and verification steps succeed.
* **Verify before you start the new version**, then roll back on failure. Restore the backup and redeploy the
  previous application version if the migration or verification step fails.

## Pipeline Stages

Run these stages in order, as a single pipeline, before any new application instance starts serving traffic:

1. **Back up the database.**
2. **Stop the application, or redirect traffic to a maintenance page.** Scale the application to zero instances, or
   otherwise make sure no instance is serving requests against the database while you migrate it.
3. **Migrate and verify the schema.** The commands differ by store; see
   [Duende Storage](#duende-storage) and [Entity Framework](#entity-framework) below.
4. **Deploy and start the new version.** Its readiness check should confirm the schema is ready before the
   orchestrator sends it traffic; see [Readiness Checks](#readiness-checks) below.
5. **If migration or verification fails, roll back.** Restore the backup and redeploy the previous application
   version. Anything written after the backup is lost; this is why stage 2 stops traffic before stage 3 runs.

## Duende Storage

Run `duende storage migrate --dry-run` first if you want to review the migration SQL before applying it, then run
`duende storage migrate`, then `duende storage verify`:

```powershell title="Terminal"
duende storage migrate --provider postgresql --dry-run
duende storage migrate --provider postgresql
duende storage verify --provider postgresql
```

See [storage migrate](/identityserver/data/providers/duende-storage/duende-cli.md#storage-migrate) and
[storage verify](/identityserver/data/providers/duende-storage/duende-cli.md#storage-verify) for the full option and
exit-code reference.

If you configured more than one storage instance (for example separate databases for configuration and operational
data), migrate and verify each one: run `storage migrate` and `storage verify` once per connection string. See
[Multiple Storage Instances](/identityserver/data/providers/duende-storage/multiple-storage-instances.md).

### Exit Codes As The Pipeline Gate

Both `duende storage migrate` and `duende storage verify` return an exit code your pipeline can gate on directly,
without parsing output:

* `storage migrate` returns `0` on success, including when the schema was already up to date or `--dry-run`
  completed, and `1` on any error.
* `storage verify` returns `0` when the schema is current and structurally valid, `2` when a migration is pending,
  and `1` for any other failure, including structural drift on an already-current schema.

Fail the pipeline on a non-zero exit code from either command, before the deploy stage runs. See
[Exit Codes](/identityserver/data/providers/duende-storage/duende-cli.md#exit-codes) for the complete reference.

## Entity Framework

Entity Framework's own tooling doesn't give you a single exit-code gate the way the Duende CLI does, so build and
apply the migration as its own deployment artifact instead:

* **A migrations bundle** (recommended for automated deployment). Build one bundle per `DbContext`, then run each
  bundle against the production connection string:

  ```powershell title="Terminal"
  dotnet ef migrations bundle -c PersistedGrantDbContext --output artifacts/persisted-grant-bundle.exe
  dotnet ef migrations bundle -c ConfigurationDbContext --output artifacts/configuration-bundle.exe

  .\artifacts\persisted-grant-bundle.exe --connection $env:PERSISTED_GRANT_CONNECTION_STRING
  .\artifacts\configuration-bundle.exe --connection $env:CONFIGURATION_CONNECTION_STRING
  ```

  A bundle is a self-contained executable: your pipeline doesn't need the .NET SDK, the EF tools, or your project's
  source on the machine that runs it. Running the same bundle again is a no-op when the database is already current.
* **An idempotent SQL script**, when your deployment process requires the SQL to be reviewed or handed to a DBA
  before it runs:

  ```powershell title="Terminal"
  dotnet ef migrations script --idempotent -c PersistedGrantDbContext --output artifacts/persisted-grant.sql
  dotnet ef migrations script --idempotent -c ConfigurationDbContext --output artifacts/configuration.sql
  ```

  An idempotent script checks the migrations history table itself and only applies migrations that are missing, so
  it's safe to run against a database that's already partway up to date. Idempotent script generation isn't
  supported on every provider; check your provider's documentation.

Build and run one bundle, or one script, per `DbContext`: the operational store's `PersistedGrantDbContext` and the
configuration store's `ConfigurationDbContext` have separate migration histories. See
[Entity Framework Core](/identityserver/data/providers/entityframework-core.mdx) and the
[EF quickstart](/identityserver/quickstarts/4-entity-framework.md) for the context names and migration folders this
guide assumes.

### Checking Nothing Is Pending

`dotnet ef migrations has-pending-model-changes` checks whether your model has changed since the last migration was
added; it doesn't tell you whether the database itself is up to date, so it's a pre-commit or CI check, not a
deployment gate. Running a bundle or `dotnet ef database update` is already idempotent: it applies only the
migrations the target database is missing and does nothing when none are pending. To confirm a database's state as
part of a readiness check, call `GetPendingMigrationsAsync()` on the `DbContext`; see
[Readiness Checks](#readiness-checks) below.

## GitHub Actions Example

This job shows both variants as separate, optional steps. Keep only the step for the store you use, and replace the
backup, stop, and deploy steps with the commands for your hosting platform; they're placeholders here.

```yaml title=".github/workflows/migrate-and-deploy.yml"
name: Migrate And Deploy

on:
  workflow_dispatch:

jobs:
  migrate-and-deploy:
    runs-on: ubuntu-latest
    environment: production
    env:
      DUENDE_STORAGE_CONNECTION_STRING: ${{ secrets.DUENDE_STORAGE_CONNECTION_STRING }}
      PERSISTED_GRANT_CONNECTION_STRING: ${{ secrets.PERSISTED_GRANT_CONNECTION_STRING }}
      CONFIGURATION_CONNECTION_STRING: ${{ secrets.CONFIGURATION_CONNECTION_STRING }}
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: "10.0.x"

      # Replace with your database engine's backup command.
      - name: Back up the database
        run: echo "TODO: back up the database before migrating"

      # Replace with your hosting platform's command to stop traffic,
      # for example scaling the application to zero instances.
      - name: Stop the application
        run: echo "TODO: stop or scale down the application"

      # --- Option A: Duende Storage ---
      - name: Install Duende CLI
        if: false # set to true if you use Duende Storage
        run: |
          dotnet new tool-manifest --force
          dotnet tool install Duende.Cli

      - name: Review migration SQL (Duende Storage)
        if: false # set to true if you use Duende Storage
        run: dotnet duende storage migrate --provider postgresql --dry-run

      - name: Migrate schema (Duende Storage)
        if: false # set to true if you use Duende Storage
        run: dotnet duende storage migrate --provider postgresql

      - name: Verify schema (Duende Storage)
        if: false # set to true if you use Duende Storage
        run: dotnet duende storage verify --provider postgresql

      # --- Option B: Entity Framework ---
      - name: Install EF Core tools
        if: false # set to true if you use Entity Framework
        run: dotnet tool install --global dotnet-ef

      - name: Build migration bundles
        if: false # set to true if you use Entity Framework
        run: |
          dotnet ef migrations bundle -c PersistedGrantDbContext --output artifacts/persisted-grant-bundle.exe
          dotnet ef migrations bundle -c ConfigurationDbContext --output artifacts/configuration-bundle.exe

      - name: Run migration bundles
        if: false # set to true if you use Entity Framework
        run: |
          ./artifacts/persisted-grant-bundle.exe --connection "$PERSISTED_GRANT_CONNECTION_STRING"
          ./artifacts/configuration-bundle.exe --connection "$CONFIGURATION_CONNECTION_STRING"

      # Replace with your hosting platform's deploy command.
      - name: Deploy the new version
        run: echo "TODO: deploy and start the new application version"
```

With Duende Storage, `storage migrate` and `storage verify` return a non-zero exit code on failure, so a failing
step stops the workflow before the deploy step runs. With a migration bundle, a failure in `efbundle` also stops the
workflow the same way. Add a rollback job, gated on `if: failure()`, that restores the backup and redeploys the
previous version.

## Kubernetes

Run the migration as a Kubernetes `Job` that completes before the application's `Deployment` rolls out, for example
by having your deployment pipeline wait for the Job to succeed before applying the Deployment update. Give the Job's
pod a connection string with schema-changing permissions, separate from the one the application's pods use. For the
application's own readiness, add a readiness probe that confirms the schema is ready (see
[Readiness Checks](#readiness-checks) below), so the orchestrator doesn't send traffic to a pod that started before
the migration Job finished.

## Manual Deployment To A Single Host

Without an orchestrator, run the same stages by hand or from a deployment script: back up the database, stop the
application (for example stop its service or process on a single App Service or IIS host), run the migration
commands for your store from the host or from a workstation with network access to the database, then start the
application again. Check the exit code, or the result, of each command before moving to the next stage, the same way
a pipeline would.

## Readiness Checks

Wherever the application runs, have its readiness check confirm the schema is ready before it reports ready, instead
of serving requests against a schema version it doesn't expect.

**Duende Storage:**

```csharp
// Program.cs
using Duende.Storage.Schema;

app.MapGet("/health/ready", async (IStorageInstanceSchema schema, CancellationToken cancellationToken) =>
{
    var versionCheck = await schema.CheckVersionAsync(cancellationToken);
    return versionCheck.IsCompatible ? Results.Ok() : Results.StatusCode(503);
});
```

See
[Create and Upgrade the Schema](/identityserver/data/providers/duende-storage/databases/index.mdx#create-and-upgrade-the-schema)
for the full `IStorageInstanceSchema` API, including `CheckSchemaVersionResult`.

**Entity Framework:**

```csharp
// Program.cs
app.MapGet("/health/ready", async (PersistedGrantDbContext grantDb, ConfigurationDbContext configDb, CancellationToken cancellationToken) =>
{
    var pending = await grantDb.Database.GetPendingMigrationsAsync(cancellationToken);
    var pendingConfig = await configDb.Database.GetPendingMigrationsAsync(cancellationToken);
    return !pending.Any() && !pendingConfig.Any() ? Results.Ok() : Results.StatusCode(503);
});
```

Point your orchestrator's readiness probe, or your load balancer's health check, at this endpoint.

## Related Pages

* [Duende CLI Reference](/identityserver/data/providers/duende-storage/duende-cli.md)
* [Entity Framework Core](/identityserver/data/providers/entityframework-core.mdx)
* [Run Migrations As A Deployment Step](/identityserver/data/providers/duende-storage/databases/index.mdx#run-migrations-as-a-deployment-step)
* [Deployment: No Rolling Upgrade](/identityserver/upgrades/v8_0-to-v8_1.md#deployment-no-rolling-upgrade)

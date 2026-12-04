---
title: "Upgrade Duende Storage In A CI/CD Pipeline"
description: "Run Duende Storage migrations as a repeatable pipeline stage, with a GitHub Actions example, exit-code gating and a readiness check"
date: 2026-12-04
sidebar:
  label: "Upgrade In CI/CD"
  order: 46
---

Duende Storage migrations must not run from your application's startup code whenever more than one process can run
against the same database. Some upgrades also change the stored data format, so old and new instances can't serve
traffic against the same database at once; see
[Upgrades That Change The Stored Data Format](/identityserver/data/providers/duende-storage/databases/index.mdx#upgrades-that-change-the-stored-data-format).
A pipeline that runs the same stages in the same order every time makes that upgrade sequence repeatable and
reviewable, instead of a manual runbook someone follows by hand.

This page shows the stages such a pipeline needs, a complete GitHub Actions example, and notes for Kubernetes and for
a manual deployment to a single host.

## Pipeline Stages

Run these stages in order, as a single pipeline, before any new application instance starts serving traffic:

1. **Back up the database.** Use your database engine's own backup tools; Duende Storage doesn't provide one. Keep
   the backup until you've confirmed the new version is healthy.
2. **Stop the application, or redirect traffic to a maintenance page.** Scale the application to zero instances, or
   otherwise make sure no instance is serving requests against the database while you migrate it. This also applies
   to upgrades that don't change the stored data format: Duende Storage's migration scripts aren't guaranteed to be
   safe when several processes run them at the same time.
3. **Migrate and verify the schema.** Run `duende storage migrate --dry-run` first if you want to review the
   migration SQL before applying it, then run `duende storage migrate`, then `duende storage verify`. Use a
   connection string, or database identity, that can change the schema; don't grant that permission to the
   application's own connection. See
   [storage migrate](/identityserver/data/providers/duende-storage/duende-cli.md#storage-migrate) and
   [storage verify](/identityserver/data/providers/duende-storage/duende-cli.md#storage-verify) for the full option
   and exit-code reference.
4. **Deploy and start the new version.** Its readiness check should wait until `CheckVersionAsync` reports
   `IsCompatible`, so the orchestrator doesn't send traffic to an instance before the schema is ready; see
   [Readiness Check](#readiness-check) below.
5. **If migrate or verify fails, roll back.** Restore the backup and redeploy the previous application version.
   Anything written after the backup is lost; this is why stage 2 stops traffic before stage 3 runs.

### Exit Codes As The Pipeline Gate

Both `duende storage migrate` and `duende storage verify` return an exit code your pipeline can gate on directly,
without parsing output:

* `storage migrate` returns `0` on success, including when the schema was already up to date or `--dry-run`
  completed, and `1` on any error.
* `storage verify` returns `0` when the schema is current and structurally valid, `2` when a migration is pending,
  and `1` for any other failure, including structural drift on an already-current schema.

Fail the pipeline on a non-zero exit code from either command, before the deploy stage runs. See
[Exit Codes](/identityserver/data/providers/duende-storage/duende-cli.md#exit-codes) for the complete reference.

## GitHub Actions Example

This job installs the Duende CLI as a local .NET tool, migrates, verifies, then deploys. It reads the connection
string from a repository secret through `DUENDE_STORAGE_CONNECTION_STRING`, so it never appears in a command line or
log. Replace the backup, stop, and deploy steps with the commands for your hosting platform; they're placeholders
here.

```yaml title=".github/workflows/upgrade-duende-storage.yml"
name: Upgrade Duende Storage

on:
  workflow_dispatch:

jobs:
  migrate-and-deploy:
    runs-on: ubuntu-latest
    environment: production
    env:
      DUENDE_STORAGE_CONNECTION_STRING: ${{ secrets.DUENDE_STORAGE_CONNECTION_STRING }}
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

      - name: Install Duende CLI
        run: |
          dotnet new tool-manifest --force
          dotnet tool install Duende.Cli

      - name: Review migration SQL
        run: dotnet duende storage migrate --provider postgresql --dry-run

      - name: Migrate schema
        run: dotnet duende storage migrate --provider postgresql

      - name: Verify schema
        run: dotnet duende storage verify --provider postgresql

      # Replace with your hosting platform's deploy command.
      - name: Deploy the new version
        run: echo "TODO: deploy and start the new application version"
```

Because `storage migrate` and `storage verify` return a non-zero exit code on failure, a failing step stops the
workflow before the deploy step runs. Add a rollback job, gated on `if: failure()`, that restores the backup and
redeploys the previous version.

## Kubernetes

Run the migration as a Kubernetes `Job` that completes before the application's `Deployment` rolls out, for example
by having your deployment pipeline wait for the Job to succeed before applying the Deployment update. Give the Job's
pod a connection string with schema-changing permissions, separate from the one the application's pods use.

For the application's own readiness, add a readiness probe (an HTTP endpoint your application exposes) that calls
`CheckVersionAsync` and only reports ready once `IsCompatible` is `true`. This keeps the orchestrator from sending
traffic to a pod that started before the migration Job finished, or whose image doesn't match the migrated schema.

## Manual Deployment To A Single Host

Without an orchestrator, run the same stages by hand or from a deployment script: back up the database, stop the
application (for example stop its service or process), run `duende storage migrate` and `duende storage verify` from
the host or from a workstation with network access to the database, then start the application again. Check the
exit code of each CLI command before moving to the next stage, the same way a pipeline would.

## Readiness Check

Wherever the application runs, have its readiness check call `CheckVersionAsync` and fail until `IsCompatible` is
`true`, instead of serving requests against a schema version it doesn't expect:

```csharp
// Program.cs
using Duende.Storage.Schema;

app.MapGet("/health/ready", async (IStorageInstanceSchema schema, CancellationToken ct) =>
{
    var versionCheck = await schema.CheckVersionAsync(ct);
    return versionCheck.IsCompatible ? Results.Ok() : Results.StatusCode(503);
});
```

Point your orchestrator's readiness probe, or your load balancer's health check, at this endpoint. See
[Create and Upgrade the Schema](/identityserver/data/providers/duende-storage/databases/index.mdx#create-and-upgrade-the-schema)
for the full `IStorageInstanceSchema` API, including `CheckSchemaVersionResult`.

## Related Pages

* [Duende CLI Reference](/identityserver/data/providers/duende-storage/duende-cli.md)
* [Run Migrations As A Deployment Step](/identityserver/data/providers/duende-storage/databases/index.mdx#run-migrations-as-a-deployment-step)
* [Deployment: No Rolling Upgrade With Duende Storage](/identityserver/upgrades/v8_0-to-v8_1.md#deployment-no-rolling-upgrade-with-duende-storage)

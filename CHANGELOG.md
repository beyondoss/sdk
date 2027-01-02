# Changelog

Both packages, `@beyond.dev/sdk` and `beyond-sdk`. Python names are in
`snake_case`.

## Unreleased

### Fixed

- `sandbox.env.set()` right after a delete of the same name no longer fails with
  `generation_conflict` when the sandbox had already been given the old secret.

## 0.1.2

### Breaking

- `beyond.limits.increase()`, `BuyableLimit` and `Limit.increaseCost` are gone:
  the API no longer sells one more of a limit. Ask with
  `beyond.supportRequests.create()`.
- Snapshots have no count limit: the `snapshot_limit` and `snapshot_rate` errors
  are gone, with those words and `rate` among a template's Auto-rebuild errors.
- The limit names `max_team_members`, `max_snapshots`, `max_snapshot_gib`,
  `sandbox_creates_per_minute` and `snapshot_creates_per_minute` are gone.

### Added

- `oomKilled` says whether the kernel stopped a program in a command for memory:
  on command results, a stream's last frame, job ends and rows, log entries, and
  the `command_failed` and `command_timeout` errors. It is absent when the
  sandbox can't tell. A `command_failed` with it true says so in its hint.
- `beyond.supportRequests.create()`: ask for more than a limit allows, or about a
  paused workspace.
- `plan_limit` carries `payCents` and `nextMax` beside `limit`, `max` and `used`.
- The `card_required` error.
- At the size limit of a workspace's volumes, `plan_limit` says
  `limit: "volume_gib"`, and a support request takes it.
- `state.abuseCase`, `resume({ acknowledgeCase })` and the `mining` pause reason.
- `state.pauseReason`: why Beyond paused a sandbox.
- Through `beyond.api`: change an API key's name, role or permissions;
  permissions say which are opt-in (`billing.spend`); payment methods say what is
  wrong with them; billing usage groups by app and label.

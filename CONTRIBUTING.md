# Contributing

Read the engineering principles in [AGENTS.md](AGENTS.md) first. They apply to
people and agents alike.

## Setup

Install [mise](https://mise.jdx.dev), clone the repo, then:

```sh
mise trust && mise install
mise run build:ts
```

`mise install` gets the exact versions of Node and dprint. Each task installs the
npm packages it needs from the lockfiles.

## Checks

Nothing runs these for you: there is no CI and there are no git hooks. Run them
before you open a pull request and say that you did.

```sh
mise run check:ts    # types, lint, ignore comments, generated code, spec coverage
mise run check:fmt   # formatting (mise run format fixes it)
mise run check:npm   # npm security rules
```

## Running tests

Tests run in your own Beyond account and **use real, billable resources**. Copy
`.env.example` to `.env` and add your API key. Use a separate account or a
short-lived key if you can. Run only the tests your change affects.

```sh
mise run test:e2e:ts
```

It fails if there is no key or there are no tests. Tests live in `ts/e2e/`; how
to write them is in [AGENTS.md](AGENTS.md#testing).

Git ignores `.env`. Never commit it, print a key or paste one into an issue or
pull request.

## Pull requests from forks

Forks never receive Beyond's credentials. Say which tests you ran in your own
account and what happened. A maintainer reviews the code before it runs with a
Beyond key. Never run unreviewed code with a secret, including through
`pull_request_target`.

## API changes

`specs/platform.json` and `specs/guest.json` are copies of Beyond's public
OpenAPI documents. Don't edit them. To take a change:

1. Replace the file with the new document.
2. Run `mise run generate:types`.
3. Run `mise run check:ts`. It names every new or removed operation, field and
   enum choice. Account for each one in `specs/coverage.json`.

## Dependencies

Add one only with a reason, written in the table in
[ARCHITECTURE.md](ARCHITECTURE.md#dependencies). Versions are exact. From the
package folder, `npm install --save-exact <name>` follows the rules in its
`.npmrc`: no install scripts, no Git, URL or local sources, and nothing
published in the last three days. `mise run check:npm` verifies the lockfiles.

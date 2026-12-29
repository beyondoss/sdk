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

On a bare Linux image, Node also needs `libatomic1`
(`apt-get install libatomic1`).

## Checks

Nothing runs these for you: there is no CI and there are no git hooks. Run them
before you open a pull request and say that you did.

```sh
mise run check:ts    # types, lint, ignore comments, generated code, spec coverage
mise run check:py    # the same for Python (mise run generate:py regenerates)
mise run check:fmt   # formatting (mise run format fixes it)
mise run check:npm   # npm security rules
mise run check:examples  # the agent library examples; installs their libraries
mise run check:types:installed  # the packed types in a new project; installs from npm
```

## Running tests

Tests run in your own Beyond account and **use real, billable resources**. Copy
`.env.example` to `.env` and add your API key. Use a separate account or a
short-lived key if you can. Run only the tests your change affects.

```sh
mise run test:e2e:ts                        # everything
mise run test:e2e:ts -- fork snapshots      # files whose name has a word
mise run test:e2e:ts -- --name "lost reply" # tests whose name matches
mise run test:e2e:ts -- --seed 7            # in another order
mise run e2e:sweep                          # delete what a killed run left
mise run test:runtimes:ts                   # Node, Bun, Workers, Edge and a browser
mise run speed:ts                           # timings, from a quiet machine
```

A run first deletes what a killed run left over an hour ago, by the names and labels
only these tests give. It fails if there is no key or there are no tests. Each run writes
`e2e-report.json` (no keys or tokens) and lists the operations no test called; a
whole run fails when the SDK has a method for one of them. It holds at most
`BEYOND_E2E_SANDBOXES` sandboxes at once (default 20), and never more than your
account allows.

### The same tests against Python

```sh
SDK=python mise run test:e2e:ts -- fork       # AsyncBeyond
SDK=python-sync mise run test:e2e:ts -- fork  # Beyond
```

The kit gives the test files a stand-in for `@beyond.dev/sdk`
(`ts/e2e/kit/python`) whose calls run in `py/e2e/driver.py` on the public
`beyond_sdk`. What a test does inside a sandbox only to check or prepare
something goes through `kit/inside.ts` or `real()`, which use TypeScript. A test
of something only TypeScript has is one line in
`ts/e2e/kit/python/skipped.ts`, by name, with its reason; a run prints the list.
A refusal that TypeScript makes before the call returns is asserted with
`atOnce()`.

A method found by the rules in [py/DESIGN.md](py/DESIGN.md) (`snake_case`,
keyword arguments, seconds) needs nothing. A name that differs on purpose is one
entry in `py/e2e/spelling.py`, with its reason, and a word that messages and
hints spell another way is one entry in `WORDS` of `words.ts`. The adapter
translates: never change the Python API to make a test pass, and never loosen a
test.

The shared `connections` scenarios include live AWS and Google Cloud checks. In a disposable
workspace set `BEYOND_E2E_AWS_CONNECTION_ID` to an AWS connection trusted by
its test sandboxes. Set `BEYOND_E2E_DENIED_AWS_CONNECTION_ID` to a second
connection whose role refuses them. Set `BEYOND_E2E_GCP_CONNECTION_ID` to
a Google Cloud connection trusted by the same sandboxes. Give each trusted
connection a distinct workspace name when installing it. Each scenario
reports a skip if its fixture is absent. Pass only connection IDs. The
tests never need cloud keys.

## Writing tests

The rules are the same in every language; [AGENTS.md](AGENTS.md#testing) has the
reasons.

- A test is a sentence saying what is true, in a file named after its feature.
  A matrix is a table with one test per row.
- Nothing is shared between tests: each has its own client, labels and sandboxes.
  It passes alone, in any order and beside any other.
- Declare the most sandboxes it holds at once (default 1). It starts when all of
  them are free. Asking for more fails.
- Cleanup is automatic for sandboxes, snapshots and groups. `defer` the rest.
  Sandboxes need `owned` in their options; templates and groups need `name(…)`.
- Compose plain functions that take a sandbox or a client. No base classes,
  global setup or shared fixtures.
- Wait with `eventually`, never a sleep or a loop of your own. Never retry a test.
- A network fault is a proxy in front of the real API. Never a mock.
- A test that changes the process (its environment) is `exclusive`. So is one
  that needs more sandboxes than the run allows.

```ts
e2e("a filesystem fork keeps only files", { sandboxes: 2 }, async (t) => {
  const source = await t.sandbox();
  await inside(source, "echo disk > /root/disk");
  await using forks = await source.fork({
    mode: "filesystem",
    ttlSeconds: 600,
  });
  assert.equal(await output(forks[0], "cat /root/disk"), "disk");
});
```

Git ignores `.env`. Never commit it, print a key or paste one into an issue or
pull request.

## Pull requests from forks

Forks never receive Beyond's credentials. Say which tests you ran in your own
account and what happened. A maintainer reviews the code before it runs with a
Beyond key. Never run unreviewed code with a secret, including through
`pull_request_target`.

## CI and releases

The workflows are in `.github/workflows`. While the repository variable `CI` is not
`on`, nothing runs by itself on a pull request or on a schedule. You can still start
the checks by hand, and a `ts/v` tag still releases, without the end-to-end tests:
run all of them on that commit before you tag it.

| Workflow         | Runs                                         | What                                                                             |
| ---------------- | -------------------------------------------- | -------------------------------------------------------------------------------- |
| `check.yml`      | On a pull request, and before a release      | The checks above. No key.                                                        |
| `e2e.yml`        | When someone starts it, and before a release | Every end-to-end test, on the SDK you choose. Never on a pull request.           |
| `sync-api.yml`   | Daily, and when someone starts it            | Opens a pull request when the API's documents changed. No key.                   |
| `release-ts.yml` | On a tag `ts/vX.Y.Z` that is on `main`       | Both of these, then the package is staged on npm, where a maintainer approves it |
| `release-py.yml` | On a tag `py/vX.Y.Z` that is on `main`       | Both of these, on both clients, then the package is published to PyPI            |

## Public methods

Every public method needs an `@example` that compiles and calls it. After you add
or change one, run `mise run generate:docs`: `check:ts` fails on a method no
example calls and on a stale `ts/llms.txt`.

## API changes

`specs/platform.json` and `specs/guest.json` are copies of Beyond's public
OpenAPI documents. Don't edit them. To take a change:

1. Run `mise run sync:specs -- --from https://api.beyond.dev`, or give a folder
   holding `platform.json` and `guest.json`.
2. Run `mise run check:ts` and `mise run check:py`. They name every new or removed
   operation, field and enum choice. Account for each one in `specs/coverage.json`.

## Dependencies

Add one only with a reason, written in the table in
[ARCHITECTURE.md](ARCHITECTURE.md#dependencies). Versions are exact. From the
package folder, `npm install --save-exact <name>` follows the rules in its
`.npmrc`: no install scripts, no Git, URL or local sources, and nothing
published in the last three days. `mise run check:npm` verifies the lockfiles.

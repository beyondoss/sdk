# Architecture

One public package per language. TypeScript is in `ts/` (`@beyond.dev/sdk`).
Python comes later. There are no npm workspaces.

```
specs/platform.json ─┐                      ┌─> ts/src/generated/ ─> ts/src/ ─> ts/dist/
specs/guest.json ────┼─> ts/tools/generate ─┘
specs/coverage.json ─┴─> scripts/coverage.mts (fails when a spec has something new)
```

## Specs and generated types

- `specs/platform.json` is the document served at `/openapi.json` by the Beyond
  API. `specs/guest.json` is the document of execd, the engine inside a sandbox.
  Both are byte copies.
- `generate:types` writes `platform.ts`, `guest.ts` and `names.ts`. The same
  input gives the same bytes, and `check:ts` fails on any difference.
- The platform document numbers component names that collide
  (`CreateRequestBody3`), and the numbers move. Those schemas, and the request
  and response wrappers, are written out where they are used.
- Public names come from the `name` of an operation in `specs/coverage.json`, and
  point at the operation, not at a schema. Code outside `generated/` uses
  `names.ts` or `paths["/v1/..."]`, never a numbered schema.

## Coverage

`specs/coverage.json` says, for every operation in both documents, one of:
reached through `beyond.api`, left out (with a reason), or given a handwritten
method. For the last kind it also lists every input, output field, enum choice
and error field, with shared shapes written once. `scripts/coverage.mts` derives
the same lists from the documents and fails on any difference.

It records what has been decided, not what is built: a listed operation may not
have its method or its end-to-end test yet.

## Public shape

`ts/src/` is the public API, one file per area, types only so far; `ts/DESIGN.md`
says how it fits together. `ts/examples/` is compiled with the package.
`ts/type-tests/mistakes.ts` holds code that must not compile:
`scripts/type-mistakes.mts` fails unless each block is refused for the reason it
names.

## Checks

All checks are mise tasks run by hand. `scripts/` runs on Node directly, with no
build step, under the same strict compiler settings as the package. The linter
refuses `any`, type assertions and non-null assertions;
`scripts/ignore-comments.mts` refuses comments that turn a checker off.
`scripts/npm-policy.mts` needs no install and asks the npm registry for the
publish date of each locked version.

## Dependencies

The package has no runtime dependencies. For development:

| Package              | Where               | Why                                                             |
| -------------------- | ------------------- | --------------------------------------------------------------- |
| `typescript` 7       | `ts`                | The compiler our users run.                                     |
| `tsdown`             | `ts`                | Builds the ESM output and type declarations.                    |
| `oxlint`             | `ts`                | Linter that can refuse `any` and type assertions.               |
| `oxlint-tsgolint`    | `ts`                | Lets it see types, to catch `any` that leaks in from a library. |
| `@types/node` 22     | `ts`, generator     | Types for the oldest Node we support.                           |
| `openapi-typescript` | `ts/tools/generate` | Turns an OpenAPI document into types.                           |
| `typescript` 5       | `ts/tools/generate` | The generator does not run on 7, so it has its own lockfile.    |

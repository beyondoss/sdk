# Engineering principles

- **Design first.** State what must always hold, the tradeoffs and how to prove the decision. Justify each part. Delete, simplify, optimize, then automate.
- **Compose simple parts.** Prefer standards and names developers already know. Give each concept one home. Remove superseded paths.
- **Serve the job.** Start from what someone is trying to do, for people and agents alike. The common case takes one call. Every error says what went wrong and what to do next.
- **Write strict, idiomatic code.** TypeScript should feel like TypeScript, and Python like Python. TypeScript comes first. Python follows with the same features once the TypeScript design has settled. Both are as type safe as the language allows: strictest checker settings, and no `any`, `Any`, unchecked casts or ignore comments. Make mistakes fail to compile, and refuse them at runtime too. Model states as unions that narrow, and failures as typed errors.
- **Use mise.** It installs every tool at an exact version and runs every task. Run `mise tasks` to see them. Don't document a raw command when a task exists.
- **Keep docs true.** Change `ARCHITECTURE.md` in the same pull request as the behavior it describes.
- **Never copy a limit.** A cap, default or duration that the API decides is not written or checked here: it would go stale. Show what the API returns.
- **Generate API types.** They come from Beyond's OpenAPI spec. Never edit generated code. Fix the spec or the generator.
- **Secure by construction.** Encrypt secrets before they leave the client. Keep credentials out of logs, errors and URLs, and send each one only to the host it belongs to. Fail closed. Every dependency needs a reason, a pinned version and a lockfile entry.
- **Make failure safe.** Retry only what is safe to repeat. Time out, cancel and clean up predictably. Never hide a partial failure.
- **Measure performance.** Do less work. Find the bottleneck on a real sandbox, fix it and measure again.

## Testing

**Every test is end to end, against real Beyond.** No unit tests, integration tests, mocks, fakes or recorded responses. An SDK is only correct if it works with the real service. Type checks, linting and checks that generated code is current still run, but they don't prove behavior.

- **Test as a user.** Install the built package, import only its public API and do a whole job. Never import internals.
- **Check the effect, not the call.** After writing a file, read it with a command inside the sandbox. After setting a variable, print it there.
- **See it fail first.** A test must fail without the change it covers.
- **Share scenarios.** Write each one as plain steps, so TypeScript and Python can both run it.
- **Cause real failures.** Use an invalid key, a deleted sandbox or an expired deadline. For network failures, cut the connection between the SDK and real Beyond. Never invent a response.
- **Clean up.** Give every sandbox a short `ttl_seconds` and a label for the test run, so a crashed run can't leave one behind. Delete everything else the test creates, even when it fails. Never touch anything the run didn't create.
- **Never skip silently.** A missing key is an error. Don't retry a flaky test. Find the race and fix it.

Setting up, running tests and pull requests from forks are in [CONTRIBUTING.md](CONTRIBUTING.md). Read it before you run a test or open a pull request. How the repo is put together is in [ARCHITECTURE.md](ARCHITECTURE.md).

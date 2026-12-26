# Wrong programs. Each line marked `# mistake: <name>` must be refused by pyright, mypy, ty and
# pyrefly; with those lines taken out, the file must pass all four. Adding one is adding a line.
# After `, pyright says`, words that pyright's error for the line must hold.
from beyond_sdk import AsyncBeyond, AsyncSandbox, AsyncVolume, Beyond, Build, ErrorCode, Page
from beyond_sdk import PausedError, PtySize, RequestInfo, Sandbox, Snapshot, Template, Volume
from beyond_sdk.api import AppsCreateBody


def client() -> None:
    Beyond(api_key="k", request_timeout=60)
    Beyond(timeout=60)  # mistake: unknown-option
    Beyond(maxRetries=1)  # mistake: typescript-spelling
    Beyond(request_timeout_ms=60_000)  # mistake: unit-in-the-name
    Beyond(max_retries="3")  # mistake: wrong-type
    Beyond("k")  # mistake: key-by-position


def api(beyond: Beyond) -> None:
    beyond.api.apps.create(AppsCreateBody(name="web"))
    AppsCreateBody(name="web", icn="x")  # mistake: misspelt-body-field
    AppsCreateBody()  # mistake: missing-body-field
    beyond.api.apps.create({"name": "web"})  # mistake: body-as-a-dict
    beyond.api.apps.list(sort_by="name")  # mistake: sent-value-not-in-the-spec
    beyond.api.apps.list().datas  # mistake: misspelt-response-field
    beyond.api.apps.get()  # mistake: missing-path-parameter
    print(beyond.api.apps.list().data)


async def forgotten(beyond: AsyncBeyond) -> None:
    print((await beyond.api.apps.list()).data)
    print(beyond.api.apps.list().data)  # mistake: forgotten-await
    await Beyond().api.apps.list()  # mistake: await-on-the-sync-client


async def contexts() -> None:
    async with AsyncBeyond():
        pass
    with AsyncBeyond(): pass  # mistake: plain-with-on-the-async-client
    async with Beyond(): pass  # mistake: async-with-on-the-sync-client


def errors(beyond: Beyond, page: Page[str], seen: RequestInfo) -> None:
    try:
        beyond.api.apps.list()
    except PausedError as error:
        known: ErrorCode = "paused"
        print(error.hint, known)
        print(error.limit)  # mistake: field-of-another-error
    code: ErrorCode = "not_fund"  # mistake: misspelt-code
    page.next = None  # mistake: writing-a-result
    print(seen.headers)  # mistake: credential-in-a-hook


def sandboxes(beyond: Beyond) -> None:
    Sandbox.create(template=None)  # mistake: none-as-a-template
    Sandbox.create(snapshot_id=None)  # mistake: none-as-a-snapshot
    Beyond(max_retries=None)  # mistake: unlimited-retries
    Sandbox.create().id = "x"  # mistake: writing-an-id
    Sandbox.create().name = "x"  # mistake: writing-a-name
    with Sandbox.create(ttl=None, env_vars={"A": {"value": "v", "secret": False}}) as made:
        made.fork(mode="filesystem", vcpus=2)
        made.fork(vcpus=2)  # mistake: vcpus-on-a-memory-fork
    with beyond.sandboxes.create(snapshot_id="s"):
        pass
    beyond.sandboxes.create(snapshot_id="s", template="t")  # mistake: two-sources-on-a-client
    made.snapshot(template="web", tags=["prod"], note="n")
    made.snapshot(mode="filesystem")
    made.stored_logs(query="x", order="oldest")
    made.snapshot(tags=["prod"])  # mistake: snapshot-tags-without-a-template
    Sandbox.create(snapshot_id="s", template="t")  # mistake: two-sources
    Sandbox.create(repo={"url": "u"}, snapshot_id="s")  # mistake: repo-with-a-snapshot
    Sandbox.create(ttl_seconds=60)  # mistake: seconds-in-the-name
    Sandbox.create(nme="web")  # mistake: misspelt-create-argument, pyright says parameter "nme"
    made.fork(cout=2)  # mistake: misspelt-fork-argument, pyright says parameter "cout"
    Sandbox.create(env_vars={"A": "v"})  # mistake: bare-string-variable
    Sandbox.create(env_vars={"A": {"value": "v", "secret": False, "allowed_hosts": ["a.example.com"]}})  # mistake: setting-with-hosts
    Sandbox.create(outbound={"mode": "deny_all", "allow": ["1.1.1.1"]})  # mistake: allow-with-deny-all
    Sandbox.create(volumes=[{"path": "/w"}])  # mistake: volume-without-a-source
    with Sandbox.connect("i"): pass  # mistake: with-on-a-connected-sandbox


async def async_sandboxes() -> None:
    async with AsyncSandbox.create() as made:
        async with made.fork() as copies:
            await copies[0].pause()
    first = await AsyncSandbox.create()
    print(first.id)
    await AsyncSandbox.create(memory=512)  # mistake: misspelt-async-create-argument, pyright says parameter "memory"
    await first.fork(cout=2)  # mistake: misspelt-async-fork-argument, pyright says parameter "cout"
    print(AsyncSandbox.create().id)  # mistake: forgotten-await-on-create
    first.delete().x  # mistake: forgotten-await-on-delete
    with AsyncSandbox.create(): pass  # mistake: plain-with-on-create
    async with await AsyncSandbox.connect("i"): pass  # mistake: async-with-on-a-connected-sandbox


def stored(beyond: Beyond, found: Snapshot) -> None:
    Snapshot.list(template="web", tag="prod")
    Snapshot.list(tag="prod")  # mistake: tag-without-a-template
    found.set_tags(["prod"])
    found.set_tags("prod")  # mistake: tags-as-one-string
    Build.start("web", setup="npm ci")
    Build.start("web")  # mistake: build-of-nothing
    Build.start("web", setup="npm ci", auto_rebuild=True)  # mistake: auto-rebuild-without-a-repo
    Template.build("web", setup="x", timeout=1)  # mistake: unknown-build-option
    Volume.create("data")  # mistake: volume-name-by-position
    Volume.create(name="data")
    Template.get("t")
    beyond.logs.search(app_id="a")
    beyond.logs.search(app_id="a", sandbox_id="b")  # mistake: two-log-subjects
    beyond.logs.search({"app_id": "a"})  # mistake: log-subject-as-a-dict
    Sandbox.create().nothing  # mistake: unknown-attribute-of-a-result, pyright says "OwnedSandbox"
    beyond.env_events.list(group_id="g")
    beyond.env_events.list(group_id="g", sandbox_id="s")  # mistake: two-event-subjects
    beyond.limits.get("max_snapshot")  # mistake: misspelt-limit
    beyond.env_groups.set("ai", key="PORT", variable="8080")  # mistake: bare-string-variable
    beyond.env_groups.set("ai", key="A", variable={"from": "groups.b.A"})  # mistake: group-variable-from-another-group
    beyond.env_groups.unset("ai", "PORT")  # mistake: two-strings-in-positions
    beyond.connections.set_webhook_secret("id", "secret")  # mistake: secret-in-a-position
    beyond.api.sandboxes.delete_env("id", "KEY")  # mistake: two-ids-in-positions


def commands(box: Sandbox) -> None:
    ran = box.exec(["true"], cwd="/w", env={"A": "v"}, timeout=5, stdin="in", check=True)
    print(ran.stdout.upper(), ran.stdout_bytes)
    box.exec("ls -l")  # mistake: command-as-one-string
    box.shell(["ls", "-l"])  # mistake: shell-script-as-a-list
    box.exec(["true"], timeout_ms=5_000)  # mistake: command-timeout-in-milliseconds
    box.exec(["true"], "/tmp")  # mistake: working-folder-by-position
    print(ran.stdout_bytes + "x")  # mistake: bytes-where-text-goes
    ran.exit_code = 0  # mistake: writing-a-command-result
    with box.stream(["true"]) as frames: print(next(iter(frames)).data)  # mistake: data-of-any-frame
    box.files.write("/a", "x", if_unchanged="e")
    box.files.write("/a", b"x", create_only=True)
    box.files.write("/a", "x", create_only=True, if_unchanged="e")  # mistake: create-only-and-if-unchanged
    box.files.write("/a", 1)  # mistake: number-as-file-content
    box.files.read("/a", encoding="latin-1")  # mistake: encoding-of-a-read
    print(box.files.read_bytes("/a") + "x")  # mistake: text-added-to-read-bytes
    print(box.files.stat("/a").size)  # mistake: missing-file-not-checked
    there = box.files.stat("/a")
    if there is not None:
        print(there.size)
        print(there.etag)  # mistake: etag-not-asked-for
    box.files.search("TODO", "/w")  # mistake: two-strings-to-search
    box.files.list()  # mistake: list-without-a-folder


async def commands_async(box: AsyncSandbox) -> None:
    print((await box.exec(["true"])).stdout)
    print(box.exec(["true"]).stdout)  # mistake: forgotten-await-on-exec
    with box.files.open("/a") as chunks: pass  # mistake: plain-with-on-open
    async with box.stream(["true"]) as frames:
        print(frames)
        for frame in frames: print(frame)  # mistake: plain-for-on-a-stream


async def stored_async() -> None:
    print((await AsyncVolume.get("v")).name)
    print(AsyncVolume.get("v").name)  # mistake: forgotten-await-on-a-class-method


def jobs(box: Sandbox) -> None:
    size = PtySize(cols=80, rows=24)
    term = box.jobs.start(["bash"], pty=size)
    server = box.jobs.start(["npm", "start"], stdin=True)
    term.resize(100, 30)
    server.stdin.write("y\n")
    server.resize(100, 30)  # mistake: resize-of-a-job-with-no-terminal
    box.jobs.start(["bash"], pty=size, stdin=False)  # mistake: terminal-with-stdin-closed
    box.jobs.start("npm start")  # mistake: job-command-as-one-string
    box.jobs.start(["ls"], pty=(80, 24))  # mistake: terminal-size-as-a-tuple
    box.jobs.start(["ls"], terminal=size)  # mistake: typescript-terminal-option
    term.stdin.write(3)  # mistake: number-as-input
    server.stdin.end()  # mistake: typescript-end-of-input
    print(server.output(text=True).data)  # mistake: output-not-iterated
    for chunk in server.output(): print(chunk.data + "x")  # mistake: text-added-to-output-bytes
    server.collect(encoding="utf8")  # mistake: typescript-encoding
    server.wait(timeout_ms=5)  # mistake: wait-timeout-in-milliseconds
    server.wait_for_output(b"ready")  # mistake: bytes-pattern
    server.send_signal(9)  # mistake: signal-by-number
    server.send_signal("SIGSTOP")  # mistake: signal-not-offered
    with box.logs() as logs:
        for entry in logs:
            print(entry.type)
            print(entry.line)  # mistake: line-of-any-log-entry
    box.logs("error")  # mistake: query-by-position
    box.count_logs(calculations=[])  # mistake: count-without-a-range


async def jobs_async(box: AsyncSandbox) -> None:
    job = await box.jobs.start(["true"])
    print((await job.wait()))
    print(job.wait().__class__.exit_code)  # mistake: wait-without-await
    box.jobs.start(["true"]).id  # mistake: forgotten-await-on-job-start
    for chunk in job.output(): print(chunk)  # mistake: plain-for-on-job-output
    with box.logs(): pass  # mistake: plain-with-on-logs
    await box.logs()  # mistake: await-on-logs


def limits() -> None:
    beyond = Beyond()
    beyond.support_requests.create("We launch soon.", limit="volumes", requested=2)
    beyond.support_requests.create("More.", "volumes")  # mistake: support-limit-by-position
    beyond.support_requests.create("More.", limit=3)  # mistake: support-limit-that-is-not-a-name

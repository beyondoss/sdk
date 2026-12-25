# Wrong programs. Each line marked `# mistake: <name>` must be refused by pyright, mypy, ty and
# pyrefly; with those lines taken out, the file must pass all four. Adding one is adding a line.
# After `, pyright says`, words that pyright's error for the line must hold.
from beyond_sdk import AsyncBeyond, AsyncSandbox, AsyncVolume, Beyond, Build, ErrorCode, Page
from beyond_sdk import PausedError, RequestInfo, Sandbox, Snapshot, Template, Volume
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


async def stored_async() -> None:
    print((await AsyncVolume.get("v")).name)
    print(AsyncVolume.get("v").name)  # mistake: forgotten-await-on-a-class-method

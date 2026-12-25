# Wrong programs. Each line marked `# mistake: <name>` must be refused by pyright, mypy, ty and
# pyrefly; with those lines taken out, the file must pass all four. Adding one is adding a line.
from beyond_sdk import AsyncBeyond, Beyond, ErrorCode, Page, PausedError, RequestInfo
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

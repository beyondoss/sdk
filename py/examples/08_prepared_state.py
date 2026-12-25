"""Start from a prepared state. Async, to run things at once."""

import asyncio

from beyond_sdk import AsyncSandbox

CHECK = ["curl", "-sf", "localhost:8080"]


async def main() -> None:
    # Set up once: write the server, start it, and save it running.
    async with AsyncSandbox.create() as base:
        await base.files.write(
            "/workspace/app/server.js",
            'require("node:http").createServer((_, r) => r.end("ok")).listen(8080);',
        )
        saved = await base.snapshot(
            startup={
                "command": "node /workspace/app/server.js",
                "ready_command": "curl -sf localhost:8080",
            },
            template="hello-server",  # a name to start from
            tags=["prod"],
        )

    # This has the server already answering.
    async with AsyncSandbox.create(template="hello-server:prod") as copy:
        await copy.exec(CHECK, check=True)

        # Or branch a live one: three copies, programs and all.
        async with copy.fork(count=3) as attempts, asyncio.TaskGroup() as tasks:
            for attempt in attempts:
                tasks.create_task(attempt.exec(CHECK, check=True))

    # Snapshots are kept, and billed, until you delete them.
    print(saved.id)


asyncio.run(main())

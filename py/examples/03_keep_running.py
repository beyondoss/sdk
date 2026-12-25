"""Keep a server or build running."""

import json
import sys

from beyond_sdk import Sandbox

sandbox = Sandbox.create(ttl=3600)  # no `with`: it outlives this program
cwd = "/workspace/app"

sandbox.files.write(
    f"{cwd}/package.json",
    json.dumps({"scripts": {"build": "node --check server.js", "start": "node server.js"}}),
)
sandbox.files.write(
    f"{cwd}/server.js",
    'require("node:http").createServer((_, r) => r.end("ok"))'
    '.listen(8080, () => console.log("listening"));',
)

# A build you wait for. It carries on if your connection drops.
build = sandbox.jobs.start(["npm", "run", "build"], cwd=cwd)
for chunk in build.output(text=True):
    sys.stdout.write(chunk.data)
build.wait(check=True)  # raises CommandFailedError, with the end of the output

# A server you leave running. This raises if it exits before it is up.
server = sandbox.jobs.start(["npm", "run", "start"], cwd=cwd)
server.wait_for_output("listening", timeout=30)

# Come back to it from anywhere with these.
print(sandbox.id, server.cursor)

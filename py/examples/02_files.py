"""Read, write, search and copy files."""

import json
import tempfile
from pathlib import Path

from beyond_sdk import Sandbox

# A folder on your machine to copy in.
local = Path(tempfile.mkdtemp(prefix="site-"))
(local / "index.html").write_text("<h1>TODO: a title</h1>\n")

with Sandbox.create() as sandbox:
    files = sandbox.files

    # Missing folders are created.
    files.write("/workspace/app/config.json", json.dumps({"port": 3000}))
    text = files.read("/workspace/app/config.json")
    data = files.read_bytes("/workspace/app/config.json")
    print(text, len(data))

    # Don't overwrite a change someone made since you looked.
    seen = files.stat("/workspace/app/config.json", etag=True)
    if seen is not None:
        files.write("/workspace/app/config.json", "{}", if_unchanged=seen.etag)

    # Whole folders, in and out.
    sandbox.upload(local, "/workspace/site")

    found = files.search("TODO", path="/workspace", literal=True)
    for match in found.matches:  # each path goes straight back into read
        print(f"{match.path}:{match.line} {match.text}")
    if found.truncated_by is not None:
        print(f"cut off by the {found.truncated_by} limit")

    listing = files.list("/workspace", depth=2)
    print([entry.path for entry in listing])

    sandbox.shell("mkdir dist && cp index.html dist/", cwd="/workspace/site", check=True)
    sandbox.download("/workspace/site/dist", local / "dist")
    files.delete("/workspace/site", recursive=True)

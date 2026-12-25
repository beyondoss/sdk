"""Keep files between sandboxes."""

import time

from beyond_sdk import Sandbox, Volume, VolumeMount

name = f"demo-{int(time.time())}"  # yours would be fixed, like "workspace"
volumes: list[VolumeMount] = [{"name": name, "path": "/workspace"}]  # made if there is none

with Sandbox.create(volumes=volumes) as first:
    first.files.write("/workspace/notes", "remember me")
# the sandbox is deleted here; the volume stays

# Accepted at once: it starts when the first has let go.
with Sandbox.create(volumes=volumes) as second:
    print(second.files.read("/workspace/notes"))  # remember me

    # A fork gets its own copy, deleted with the fork unless you name it.
    with second.fork() as copies:
        mounted = copies[0].state.volumes
        if mounted:
            Volume.get(mounted[0].volume_id).update(name=f"{name}-kept")

# Storage is billed until you delete it.
for volume in Volume.list():
    print(volume.name, volume.size_bytes, volume.in_use)

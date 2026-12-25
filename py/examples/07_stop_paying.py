"""Stop paying while idle."""

import math
from datetime import timedelta

from beyond_sdk import Sandbox

# Paused time still counts towards a deadline, so this one has none. It is
# deleted after a week unused, or here, when the block ends.
with Sandbox.create(ttl=math.inf, idle_ttl=timedelta(days=7)) as sandbox:
    sandbox.shell("echo ready > /tmp/state", check=True)

    sandbox.pause()  # compute stops; only resume() brings it back
    sandbox.resume()

    # Left alone, a sandbox also sleeps by itself, and the next command wakes it.
    print(sandbox.exec(["cat", "/tmp/state"]).stdout)  # "ready\n"

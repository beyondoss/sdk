"""Run untrusted or generated code."""

from beyond_sdk import Sandbox  # reads BEYOND_API_KEY

generated = "print(sum(range(10)))"

# No network access, and the sandbox is deleted when the block ends.
with Sandbox.create(outbound={"mode": "deny_all"}) as sandbox:
    sandbox.files.write("/tmp/main.py", generated)
    result = sandbox.exec(["python3", "/tmp/main.py"], timeout=30)

    print(result.exit_code)  # 0, and a failing program would not raise
    print(result.stdout)  # "45\n"

    # A pipeline needs a shell. Keep untrusted text out of it.
    sandbox.shell("python3 /tmp/main.py | wc -c")

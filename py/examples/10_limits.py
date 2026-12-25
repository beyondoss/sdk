"""Limit what code can reach."""

from beyond_sdk import ExecResult, Sandbox

with Sandbox.create(
    outbound={"mode": "allow_list", "allow": ["1.1.1.1/32"]},  # addresses, not names
    private_networking=False,  # none of your other sandboxes
    public_traffic=False,  # nobody gets in without a token
    vcpus=2,
    memory_mb=2048,
    ttl=900,
) as sandbox:

    def reach(url: str) -> ExecResult:
        return sandbox.exec(["curl", "-s", "--max-time", "5", url])

    print(reach("https://1.1.1.1").exit_code)  # 0
    print(reach("https://8.8.8.8").exit_code)  # not 0

    # Tighten it once the work that needs the network is done.
    sandbox.update(outbound={"mode": "deny_all"})
    print(reach("https://1.1.1.1").exit_code)  # not 0

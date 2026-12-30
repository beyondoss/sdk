"""Use a key without exposing it. Needs STRIPE_KEY, NEW_STRIPE_KEY and OPENAI_KEY."""

import os

from beyond_sdk import Beyond, Sandbox

stripe_key = os.environ["STRIPE_KEY"]
new_key = os.environ["NEW_STRIPE_KEY"]
openai_key = os.environ["OPENAI_KEY"]

beyond = Beyond()

with Sandbox.create(
    env_vars={
        "STRIPE_KEY": {"value": stripe_key, "allowed_hosts": ["api.stripe.com"]},  # a secret
        "NODE_ENV": {"value": "test", "secret": False},  # a setting
    }
) as sandbox:
    # The first sandbox creates the default project. Share a secret there.
    # Use a dedicated group. replace writes its entire contents.
    beyond.env_groups.replace(
        "sdk-example",
        {"OPENAI_KEY": {"value": openai_key, "allowed_hosts": ["api.openai.com"]}},
        app_id=sandbox.state.app_id,
    )
    sandbox.env.set("OPENAI_KEY", {"from": "groups.sdk-example.OPENAI_KEY"})

    # The program sees a placeholder. Stripe sees the key.
    sandbox.shell(
        'curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"',
        check=True,
    )

    # Rotate it: a running program's next request uses the new value.
    sandbox.env.set("STRIPE_KEY", {"value": new_key, "allowed_hosts": ["api.stripe.com"]})

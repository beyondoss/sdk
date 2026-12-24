// Use a key without exposing it.
import { Sandbox } from "@beyond.dev/sdk";

const { STRIPE_KEY: stripeKey = "", NEW_STRIPE_KEY: newKey = "" } = process.env;

await using sandbox = await Sandbox.create({
  envVars: {
    STRIPE_KEY: { value: stripeKey, allowedHosts: ["api.stripe.com"] }, // a secret
    NODE_ENV: { value: "test", secret: false }, // a setting
    OPENAI_KEY: { from: "groups.ai.OPENAI_KEY" }, // shared from a group
  },
});

// The program sees a placeholder. Stripe sees the key.
await sandbox.shell(`curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"`, {
  check: true,
});

// Rotate it: a running program's next request uses the new value.
await sandbox.env.set("STRIPE_KEY", {
  value: newKey,
  allowedHosts: ["api.stripe.com"],
});

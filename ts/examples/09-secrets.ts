// Use a key without exposing it.
// Needs STRIPE_KEY, NEW_STRIPE_KEY and OPENAI_KEY.
import { beyond, Sandbox } from "@beyond.dev/sdk";

const {
  STRIPE_KEY: stripeKey = "",
  NEW_STRIPE_KEY: newKey = "",
  OPENAI_KEY: openaiKey = "",
} = process.env;
if (!stripeKey || !newKey || !openaiKey) {
  throw new Error("set the three variables above");
}
const stripe = { allowedHosts: ["api.stripe.com"] } as const;

// A secret your whole project shares.
await using sandbox = await Sandbox.create({
  envVars: {
    STRIPE_KEY: { value: stripeKey, ...stripe }, // a secret
    NODE_ENV: { value: "test", secret: false }, // a setting
    OPENAI_KEY: { from: "groups.sdk-example.OPENAI_KEY" }, // shared
  },
});

// The first sandbox creates the default project. Share a secret there.
await beyond.envGroups.set(
  "sdk-example",
  "OPENAI_KEY",
  { value: openaiKey, allowedHosts: ["api.openai.com"] },
  { appId: sandbox.state.appId },
);
await sandbox.env.set("OPENAI_KEY", { from: "groups.sdk-example.OPENAI_KEY" });

// The program sees a placeholder. Stripe sees the key.
const balance =
  `curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"`;
await sandbox.shell(balance, { check: true });

// Rotate it: a running program's next request uses the new value.
await sandbox.env.set("STRIPE_KEY", { value: newKey, ...stripe });

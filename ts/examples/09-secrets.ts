// Use a key without exposing it.
// Needs STRIPE_KEY, NEW_STRIPE_KEY, OPENAI_KEY and BEYOND_APP_ID.
import { beyond, Sandbox } from "@beyond.dev/sdk";

const {
  STRIPE_KEY: stripeKey = "",
  NEW_STRIPE_KEY: newKey = "",
  OPENAI_KEY: openaiKey = "",
  BEYOND_APP_ID: appId = "",
} = process.env;
if (!stripeKey || !newKey || !openaiKey || !appId) {
  throw new Error("set the four variables above");
}
const stripe = { allowedHosts: ["api.stripe.com"] } as const;

// A secret your whole project shares.
await beyond.envGroups.replace(appId, "sdk-example", {
  OPENAI_KEY: { value: openaiKey, allowedHosts: ["api.openai.com"] },
});

await using sandbox = await Sandbox.create({
  appId,
  envVars: {
    STRIPE_KEY: { value: stripeKey, ...stripe }, // a secret
    NODE_ENV: { value: "test", secret: false }, // a setting
    OPENAI_KEY: { from: "groups.sdk-example.OPENAI_KEY" }, // shared
  },
});

// The program sees a placeholder. Stripe sees the key.
const balance =
  `curl -sf https://api.stripe.com/v1/balance -H "Authorization: Bearer $STRIPE_KEY"`;
await sandbox.shell(balance, { check: true });

// Rotate it: a running program's next request uses the new value.
await sandbox.env.set("STRIPE_KEY", { value: newKey, ...stripe });

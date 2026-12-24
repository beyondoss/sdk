// The API's clock, which its `Date` header gives to the second.
import { setTimeout as sleep } from "node:timers/promises";
import { setting } from "./env.ts";

async function date(): Promise<string> {
  const response = await fetch(setting("BEYOND_BASE_URL"), {
    redirect: "manual",
  });
  await response.body?.cancel();
  const value = response.headers.get("date");
  if (value === null) throw new Error("The API's answer has no Date.");
  return value;
}

/** Waits until the API's clock is `ms` into a second. */
export async function intoSecond(ms: number): Promise<void> {
  // Watched until it turns over: that is where a second begins.
  for (const first = await date(); await date() === first;) await sleep(5);
  await sleep(ms);
}

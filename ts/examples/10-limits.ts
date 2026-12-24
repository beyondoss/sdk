// Limit what code can reach.
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  outbound: { mode: "allow_list", allow: ["1.1.1.1/32"] }, // addresses, not names
  privateNetworking: false, // none of your other sandboxes
  publicTraffic: false, // nobody gets in without a token
  vcpus: 2,
  memoryMb: 2048,
  ttlSeconds: 900,
});

const reach = (url: string) =>
  sandbox.exec("curl", ["-s", "--max-time", "5", url]);

console.log((await reach("https://1.1.1.1")).exitCode); // 0
console.log((await reach("https://8.8.8.8")).exitCode); // not 0

// Tighten it once the work that needs the network is done.
await sandbox.update({ outbound: { mode: "deny_all" } });
console.log((await reach("https://1.1.1.1")).exitCode); // not 0

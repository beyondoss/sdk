// Limit what code can reach.
import { Sandbox } from "@beyond.dev/sdk";

await using sandbox = await Sandbox.create({
  outbound: { mode: "allow_list", allow: ["203.0.113.0/24"] }, // addresses, not names
  privateNetworking: false, // none of your other sandboxes
  publicTraffic: false, // nobody gets in without a token
  vcpus: 2,
  memoryMb: 2048,
  ttlSeconds: 900,
});

// Tighten it once the dependencies are in.
await sandbox.exec("./fetch-dependencies.sh", [], { check: true });
await sandbox.update({ outbound: { mode: "deny_all" } });

// What can it reach with your credentials?
const { outbound } = await sandbox.refresh();
for (const { name, hosts } of outbound?.brokered ?? []) console.log(name, hosts);

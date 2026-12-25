// What a sandbox's memory limit does, seen from inside it.
import type { Sandbox } from "@beyond.dev/sdk";
import { real } from "./real.ts";

/**
 * Whether a program can fill `mib` of memory. The guest plugs memory as it is
 * used, so what `/proc/meminfo` says is not the limit.
 */
export async function fits(sandbox: Sandbox, mib: number): Promise<boolean> {
  const { exitCode } = await (await real(sandbox)).exec("python3", [
    "-c",
    `b = bytearray(b"x") * (${mib} << 20)`,
  ]);
  return exitCode === 0;
}

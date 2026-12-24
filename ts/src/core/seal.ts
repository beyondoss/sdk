// Encrypts one value to the deployment's node key, so the API never sees it.
// Not exported by the package.
//
// HPKE (RFC 9180) base mode: DHKEM(X25519, HKDF-SHA256), HKDF-SHA256,
// ChaCha20-Poly1305. The bytes must match what nodes open exactly: `info` is
// `beyond/envvar/v2`, and `aad` is
// len32(tenant) tenant len32(name) name u64be(generation) u32be(hosts)
// (len32(host) host)* byte(secret) byte(in_url).
import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";
import { CipherSuite, DhkemX25519HkdfSha256, HkdfSha256 } from "@hpke/core";
import { BeyondError } from "../errors.js";

/** A node key that passed its checks. */
export interface NodeKey {
  readonly keyId: string;
  readonly publicKey: Uint8Array;
  readonly tenantId: string;
}

/** What a value is bound to: change any part and it does not open. */
export interface Scope {
  readonly name: string;
  readonly generation: bigint;
  /** Checked, sorted and without repeats. Empty for a setting. */
  readonly allowedHosts: readonly string[];
  readonly secret: boolean;
  readonly inUrl: boolean;
}

export interface Sealed {
  readonly v: 1;
  readonly kid: string;
  readonly enc: string;
  readonly ct: string;
}

const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Chacha20Poly1305(),
});

const utf8 = new TextEncoder();
const info = utf8.encode("beyond/envvar/v2");

/** hex(sha256(publicKey)[..8]): the key's name in every envelope. */
export async function keyIdOf(publicKey: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(publicKey));
  return Buffer.from(hash, 0, 8).toString("hex");
}

function uint32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

function prefixed(text: string): Buffer[] {
  const bytes = utf8.encode(text);
  return [uint32(bytes.length), Buffer.from(bytes)];
}

function aad(tenantId: string, scope: Scope): Uint8Array<ArrayBuffer> {
  const generation = Buffer.alloc(8);
  generation.writeBigUInt64BE(scope.generation);
  return new Uint8Array(Buffer.concat([
    ...prefixed(tenantId),
    ...prefixed(scope.name),
    generation,
    uint32(scope.allowedHosts.length),
    ...scope.allowedHosts.flatMap(prefixed),
    Buffer.from([scope.secret ? 1 : 0, scope.inUrl ? 1 : 0]),
  ]));
}

export async function seal(
  key: NodeKey,
  scope: Scope,
  value: string,
): Promise<Sealed> {
  let sent;
  try {
    const recipientPublicKey = await suite.kem.deserializePublicKey(
      new Uint8Array(key.publicKey).buffer,
    );
    sent = await suite.seal(
      { recipientPublicKey, info: info.buffer },
      utf8.encode(value).buffer,
      aad(key.tenantId, scope).buffer,
    );
  } catch (cause) {
    throw new BeyondError(
      "protocol",
      "Nothing could be encrypted to the key GET /v1/node-key answered with.",
      { cause },
    );
  }
  return {
    v: 1,
    kid: key.keyId,
    enc: Buffer.from(sent.enc).toString("base64"),
    ct: Buffer.from(sent.ct).toString("base64"),
  };
}

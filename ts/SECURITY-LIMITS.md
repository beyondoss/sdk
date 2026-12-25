# What is protected, and what is not

Read this before you give a sandbox a secret or let untrusted code into one.

## Secrets (`envVars`, the default kind)

The value is encrypted on your machine before it is sent, to a key that the
servers running sandboxes hold. Beyond's API stores it and cannot open it, and
the SDK has no call that reads it back. The sandbox gets a placeholder of the
same length and shape. The server swaps the value in as an HTTPS request leaves
for one of the secret's `allowedHosts`.

What that does not stop:

- **A compromised program can still use the secret** on its allowed hosts, for
  as long as it runs there. It can do there whatever the key can do. Give a
  sandbox keys with the least power that works, and only the hosts it needs.
- **Root on the server that runs the sandbox can read it.** So can whoever
  controls those servers.
- **An allowed host sees it**, and can log it. With `inUrl: true` it is also in
  the URL, which hosts often log.
- **A host that sends it back changed can leak it.** If an answer repeats the
  value, as it is or in a common encoding, the sandbox gets it with the value
  replaced. An answer the host marks as compressed is refused. That does not
  catch a host that returns it in pieces, such as part of a file at a time,
  compressed without saying so, reversed or otherwise transformed: then it gets
  into the sandbox.
- **The first key is trusted.** The SDK fetches the encryption key from the API
  and remembers it, refusing a later change. Where nothing is remembered (CI, a
  read-only container) nothing checks it: pass `nodeKey` and `tenantId`, taken
  from a source you trust.
- **The API decides which sandbox gets what.** It cannot change a value's name,
  hosts or kind, but a compromised API could give one of your sandboxes another
  of your values that has the same name, or run commands in your sandbox and use
  its secrets.

Only HTTPS request headers (and URLs, with `inUrl`) are swapped. To an allowed
host, plain HTTP is refused and gRPC cannot connect, whether or not the program
uses the secret. A program that
computes with a key, such as request signing, needs a setting instead.

Deleting a secret stops its use from the next request. After changing one,
retire the old value at the provider a few seconds later.

## What is encrypted, and where

| What                              | Encrypted by the SDK before it leaves? | Who can read it                                   |
| --------------------------------- | -------------------------------------- | ------------------------------------------------- |
| Secret values                     | Yes                                    | The server running the sandbox; allowed hosts     |
| Setting values (`secret: false`)  | Yes                                    | Everything in the sandbox, and its server         |
| Names, `allowedHosts`, labels     | No                                     | Beyond                                            |
| Files, volumes, snapshots, memory | No                                     | Everything with access in the sandbox, and Beyond |
| Commands, their output, job logs  | No                                     | Beyond; job output is also logged                 |
| `repo` and build `setup` commands | No                                     | Beyond; `setup` is stored                         |
| `beyond.api` request bodies       | No: it sends what you give it          | Beyond                                            |

Requests go over HTTPS (plain HTTP is allowed only to this machine: `localhost`, `127.*` or `::1`). This page
makes no promise about how Beyond encrypts disks or stored data.

Never put a secret in a setting, a file, a command line, a label or a `setup`
script. A snapshot or a fork carries the files and, unless you ask for files
only, the memory.

## Keys and tokens

- Your API key is sent only to the API's address, and a redirect is refused. A
  sandbox never gets it.
- Commands and files use a short-lived token for one sandbox. `execToken()`
  gives one out for up to 24 hours; it runs anything as root.
  `revokeExecTokens()` cancels them.
- `trafficAccessToken` opens a sandbox's private ports, lasts as long as the
  sandbox and cannot be revoked. Preview links cannot be cancelled before they
  expire.

## What comes out of a sandbox

Treat it as input from a stranger. A folder download never writes outside the
folder you name, and a link that leads out is listed, not made. But file names,
file contents and command output are given to you exactly as the sandbox made
them, control characters included: escape them before you print them. Error
messages have theirs made visible. A download is as big as the sandbox makes it.

## A sandbox is not a permission system

Code in a sandbox is root there. By default it can reach the internet: use
`outbound` to limit that, and note that secrets reach their `allowedHosts`
whatever `outbound` says. The limits of `agentTools` (`readOnly`, `folder`)
limit what a model can ask for, not what programs already in the sandbox do.

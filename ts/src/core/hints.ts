import type { ErrorCode } from "../errors.js";

/** A sentence: an empty hint, or one word, does not compile. */
type Hint = `${string} ${string}.`;

const sameUpdate: Hint =
  "Send the same update() again: the change is saved and not yet in force.";
const jobId: Hint = "Use a short one of 0-9, a-z, _ and - only.";
const oneMode: Hint =
  "Pass outbound.mode allow_all, deny_all or allow_list, with allow only for allow_list.";
const later: Hint = "Wait a moment, then send it again.";
const hostList: Hint =
  "Give a secret a list of host names in allowedHosts, and a setting none.";
const generations: Hint =
  "Change variables with sandbox.env or beyond.envGroups, which number each change for you.";

/** What to do next, for every code. It is also the list of codes we know. */
export const hints: Readonly<Record<ErrorCode, Hint>> = {
  plan_limit:
    "Delete what you no longer need, or raise the limit with beyond.limits.increase().",
  start_failed:
    "Delete that sandbox with delete(), fix the cause, then create another.",
  fork_failed:
    "Fork again once the cause is fixed. Delete any child listed in sandboxIds.",
  action_refused:
    "Read sandbox.state.lastFailure, then try again if it still makes sense.",
  action_timed_out: "It may still happen. Call refresh() before trying again.",
  change_not_applied:
    "Send the same change again, without ttlSeconds, to put it in force.",
  wait_timeout:
    "Wait again with a longer limit, or check the state later: the work carries on.",
  volume_in_use:
    "Delete the sandbox in sandboxId first, or fork it to get a copy of the volume.",
  snapshot_in_use: "Delete the sandboxes created from it first.",
  snapshot_tagged: "Remove its tags with removeTag() or setTags([]) first.",
  build_in_progress: "Wait for the builds with wait(), or delete them.",
  build_failed:
    "Read outputTail and reason, fix the cause, then build again with a new idempotencyKey.",
  invalid_env_var: "Fix the variable named by key; reason says which rule.",
  generation_conflict: "Read the variables again, then repeat the change.",
  node_key_changed:
    "Check that baseUrl and tenantId are yours, then set nodeKey to the key you expect.",
  job_not_found:
    "List the jobs with jobs.list(), in the scope it was started in: jobs.scope(name).",
  job_exists: "Reach that job with jobs.get(jobId), or start with another id.",
  job_running:
    "Stop it with kill(), or wait() for it to end, then remove() it.",
  key_conflict:
    "Use a new idempotencyKey, or repeat the first command exactly to get its job.",
  stdin_closed:
    "Start the job with stdin: true, and write before calling stdin.end().",
  gap:
    "Send the bytes from position written first, with stdin.writeAt(written, data).",
  output_lost:
    "Read on without gaps: \"error\" and count chunk.dropped, or start with more retainBytes.",
  ended_before_output:
    "Read outputTail, exitCode and signal to see why the job ended.",
  command_failed: "Read outputTail, exitCode and signal to see why it failed.",
  command_timeout:
    "Pass a longer timeoutMs, or run it with jobs.start(), which has no time limit.",
  invalid_query: "Fix the query at the position in at.",
  unknown: "Upgrade the SDK; apiCode is a code it does not know.",
  bad_input: "Fix the argument the message names.",
  unauthenticated:
    "Set BEYOND_API_KEY, or pass apiKey, with a key that is still valid.",
  forbidden: "Use a key that has the permission for this action.",
  unauthorized:
    "Use a key that has the permission for this action, and check tenantId if you set one.",
  not_found:
    "Check the ID, name or path you passed, and that tenantId names the right workspace.",
  conflict: "Read the current state, then decide whether to try again.",
  rate: "Slow down and try again after a moment.",
  unavailable: "Try again after a moment.",
  overloaded: "Try again after a moment: nothing was done.",
  timeout: "Check whether it took effect before repeating a change.",
  internal: "Try again. If it keeps happening, send support the requestId.",
  not_implemented: "Do this another way: it is not available here yet.",
  idempotency_conflict:
    "Use a new idempotencyKey, or repeat the first request exactly.",
  paused: "Call sandbox.resume() first.",
  not_ready: "Wait until refresh() says the sandbox is active, then try again.",
  not_supported:
    "Leave that change out, or make it on a sandbox you created yourself.",
  node_unavailable:
    "Try again in a moment: the sandbox's node is being recovered.",
  version_conflict:
    "Call refresh(), check the change still makes sense, then update again.",
  create_rate: "Wait a moment before creating more sandboxes.",
  already_public: "Use sandbox.url(): a public sandbox needs no preview link.",
  agent_not_deployed: "Deploy that agent, then repeat the call.",
  repo_connection_ambiguous: "Pass repo.connectionId.",
  repo_not_with_snapshot: "Pass either repo or a snapshot, not both.",
  shape_fixed_by_snapshot:
    "Leave out vcpus and memoryMb, then resize with update() after it starts.",
  region_unknown:
    "Pass a region the message lists, or leave region out for the default.",
  region_mismatch:
    "Leave region out: a snapshot or template brings its own. A volume must be in the sandbox's region.",
  ports_invalid: "Pass fewer ports, all different. A few are reserved.",
  ports_not_applied: sameUpdate,
  public_traffic_not_applied: sameUpdate,
  outbound_mode_conflict: oneMode,
  outbound_mode_invalid: oneMode,
  outbound_empty_allow_list:
    "Put an address or CIDR in outbound.allow, or use mode deny_all.",
  outbound_entry_invalid:
    "List IP addresses or CIDRs. For a host name, give a secret an allowedHosts.",
  outbound_private_range:
    "Narrow outbound.allow to public addresses: private ranges cannot be listed.",
  outbound_too_many: "Pass fewer entries in outbound.allow: use wider CIDRs.",
  outbound_needs_isolated: "Create the sandbox with privateNetworking: false.",
  outbound_unsupported: "Leave out outbound: it cannot be limited here.",
  outbound_not_applied: sameUpdate,
  resources_pending:
    "Call restart() to apply the new size, or use mode: \"filesystem\".",
  snapshot_not_ready: "Wait until refresh() says the snapshot is ready.",
  snapshot_failed: "Take a new one with sandbox.snapshot().",
  snapshot_limit:
    "Delete snapshots you no longer need, or raise max_snapshots.",
  snapshot_rate: "Wait a moment before taking more snapshots.",
  template_required: "Give the snapshot a template with setTemplate() first.",
  template_fixed:
    "Take a new snapshot(): one keeps the first template it was given.",
  repo_not_found:
    "Check the URL, and that a connection in the dashboard can read it.",
  repo_connection_inactive: "Reconnect it in the dashboard, or pass another.",
  no_repository_build:
    "Build the template from a repository branch first: Template.build(name, { repo }).",
  setup_invalid: "Pass shorter setup commands, without a NUL.",
  env_name_reserved: "Rename the variable: the platform sets that name itself.",
  env_too_large: "Send fewer or shorter variables.",
  refs_invalid: "Check the name in each { from } and ${...} reference.",
  from_with_fields: "Give { from } alone, with no other field.",
  secret_in_setting:
    "Make that variable a secret with allowedHosts, or take the reference to a secret out.",
  value_not_sealed:
    "Set variables with envVars or sandbox.env, which encrypt them, not beyond.api.",
  allowed_hosts_invalid: hostList,
  allowed_hosts_required: hostList,
  in_url_invalid: "Leave out inUrl on a setting: it is only for secrets.",
  generation_invalid: generations,
  generation_required: generations,
  would_expose:
    "Keep it secret by giving allowedHosts, or delete it first and set it with secret: false.",
  host_conflict:
    "Unlink the connection that already covers the host, with sandbox.connections.unlink().",
  host_has_credential:
    "Use another host in allowedHosts, or unlink the connection that covers it.",
  session_sandbox_env:
    "Change these variables through the agent session that owns the sandbox.",
  key_changed: "Send the change again: it is then encrypted to the new key.",
  outside_retention: "Pass a later start: nothing that old is kept.",
  cursor_query_mismatch:
    "Use a cursor only with the filters that made it, or start again without it.",
  outcome_unknown:
    "Check whether it took effect before sending it again: nothing is sent twice for you.",
  output_too_large:
    "Run it with jobs.start() and read output(), or make it print less.",
  precondition_failed:
    "Read the file again with stat(path, { etag: true }), then write with that etag.",
  is_directory:
    "Give the path of a file; files.list() shows what a folder holds.",
  not_a_directory: "Give the path of a folder: part of this one is a file.",
  permission_denied: "Use a path that the sandbox's user may read or write.",
  directory_not_empty: "Pass recursive: true to delete it with all it holds.",
  disk_full:
    "Free space in the sandbox, with files.delete() for one, then send it again.",
  invalid_archive:
    "Remove paths and links that lead outside the folder being copied.",
  archive_conflict:
    "Delete the file or folder in the way with files.delete(), then upload again.",
  read_failed:
    "Read it again; if that fails too, call restart() on the sandbox.",
  io: "Check the path and the sandbox's free disk space, then try again.",
  too_large: "Send or ask for less at a time.",
  transport:
    "Check the network and baseUrl, and whether a change took effect before repeating it.",
  protocol: "Check baseUrl and any proxy in between.",
  endpoint:
    "Check the sandbox with refresh(), then try again; report status if it persists.",
  not_offered: "Create a new sandbox: this one is too old to offer that call.",
  sandbox_gone: "Create another one with Sandbox.create().",
  session_ended: "Get a new handle with Sandbox.connect(id), then try again.",
  name_taken: "Kill the job that holds the name, or pick another name.",
  retain_over_budget: "Ask for fewer retainBytes, or remove() running jobs.",
  job_ended:
    "Read it with info() and output(), or start a new job with jobs.start().",
  job_starting: later,
  no_stdin: "Start the job with stdin: true.",
  stdin_taken:
    "Leave the input to the writer that took it over, or kill() the job and start another.",
  mark_mismatch: "Get the job that has this id now with jobs.get(id).",
  no_terminal: "Start the job with pty to use a terminal.",
  no_terminal_free:
    "Remove a terminal job you no longer need, then start again.",
  terminal_stalled: "Let the program read its input, then send it again.",
  terminal_hung_up: "Start another job: this terminal is closed.",
  terminal_has_no_eof:
    "Send the character \"\\u0004\" with stdin.write() instead of stdin.end().",
  unsupported_signal:
    "Use SIGHUP, SIGINT, SIGQUIT, SIGUSR1, SIGUSR2, SIGTERM or SIGKILL.",
  invalid_job_id: jobId,
  invalid_job_name: jobId,
  invalid_retain_bytes: "Pass a larger retainBytes.",
  invalid_idempotency_key:
    "Use a short idempotencyKey of 0-9, A-Z, a-z and . _ : - only.",
  invalid_pty: "Pass whole numbers above 0 for cols and rows, or smaller ones.",
  invalid_notify: "Check the url and token in notify.",
  spawn_failed: "Check that the program and cwd exist in the sandbox.",
  too_many_writes: "Await earlier stdin writes before sending more.",
  search_busy: later,
  retiring: later,
};

/** The resource a path of the API names, and how to find the right one. */
const missing: readonly (readonly [RegExp, Hint])[] = [
  [
    /\/v1\/connections\/[^/]+\/sandboxes\//,
    "Check both IDs, with beyond.connections.list() and Sandbox.list().",
  ],
  [
    /\/v1\/sandboxes\/[^/]+/,
    "Find the sandbox with Sandbox.list(), or create one: a deleted or expired one stays gone.",
  ],
  [
    /\/v1\/snapshots\/[^/]+/,
    "Find the snapshot with Snapshot.list(): a deleted or expired one stays gone.",
  ],
  [
    /\/v1\/volumes\/[^/]+/,
    "Find the volume with Volume.list(): a deleted one stays gone, as does an unnamed copy whose sandbox was deleted.",
  ],
  [/\/v1\/templates\/[^/]+/, "Find its ID with Template.list({ search })."],
  [
    /\/v1\/builds\/[^/]+/,
    "List a template's builds with Build.list(templateId).",
  ],
  [
    /\/v1\/apps\/[^/]+\/env-groups\/[^/]+/,
    "List the groups with beyond.envGroups.list(), and check appId.",
  ],
  [
    /\/v1\/connections\/[^/]+/,
    "List the connections with beyond.connections.list().",
  ],
];

/** What to do about a `not_found` the API answered to `path`. */
export function missingHint(path: string): Hint | undefined {
  return missing.find(([at]) => at.test(path))?.[1];
}

/** Codes where the same call can simply be made again. */
export const retryableCodes: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "rate",
  "create_rate",
  "snapshot_rate",
  "overloaded",
  "unavailable",
  "timeout",
  "transport",
  "node_unavailable",
  "not_ready",
  "ports_not_applied",
  "public_traffic_not_applied",
  "outbound_not_applied",
]);

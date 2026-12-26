// Generated from specs/platform.json by `mise run generate:types`. Do not edit.

export interface paths {
  "/v1/agent-sessions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List agent sessions
     * @description List the caller's agent sessions, newest activity first by default. Filter by the state of the latest run and by a time range on the sort column.
     */
    get: operations["AgentSessions/List"];
    put?: never;
    /**
     * Open an agent session
     * @description Start a hosted-agent session and return its first grant. The session id is `<home_shard>.<opaque>`, on the tenant's home shard. Give it an `agent` to run a deployed agent (the session pins its newest deploy for life), a `sandbox` to give it tools in a VM, or both; a session needs at least one. Opening creates no VM: the sandbox is made when a tool first needs it. The grant is the `x-beyond-grant` header value for the agent fleet's front, good for five minutes; resume with `grant`.
     */
    post: operations["AgentSessions/Open"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/connect": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Connect an account to a managed connector
     * @description Start the consent the signed-in user owes a managed connector before it can act as them: returns the provider's authorization URL to send their browser to, or, for a catalog server that needs no login and with `confirm_open`, makes the connection and returns its id. When they finish, the next `grant` of any of their sessions that uses the connector binds the account. Needs a signed-in user, not an API key.
     */
    post: operations["AgentSessions/Connect"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/connections/{connection_id}/tools": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Review a connection's tools
     * @description The tools a connected account is pinned to, and the list its server offers now when that differs: what the signed-in user is asked to approve. The agent is served only the pinned tools that have not changed. Needs a signed-in user, not an API key.
     */
    get: operations["AgentSessions/ConnectionTools"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/connections/{connection_id}/tools/accept": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Approve a connection's changed tools
     * @description Approve the tools a connected account's server offers now, named by the `offered_hash` of the list the user was shown. Refused (conflict) if the server has offered something else since. Needs the signed-in user who owns the connection: a session's credentials cannot approve, so an agent cannot approve its own tools.
     */
    post: operations["AgentSessions/AcceptConnectionTools"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Search agent sessions
     * @description Search session titles and run summaries. Returns the best matches, ranked, one per session, with a snippet of the text that matched. Not paginated: refine the query instead.
     */
    get: operations["AgentSessions/Search"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/tokens": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Mint an end-user token
     * @description Sign a short-lived token that speaks for one of your end users, to hand to their browser or app. Ask with an API key: a signed-in person is refused. With it, `Authorization: Bearer <token>` on the agent-session routes (open, list, get, send, messages, events, abort, end, grant) reaches that end user's sessions and no others: anything else is not found. It is good on no other route and has no other power. Sessions you open with `end_user_id` belong to that end user. Tokens are signed by your tenant's own OIDC issuer with `aud` set to this API, `typ` `at+jwt` and scope `agent_sessions`; a workload-identity token from the same issuer is refused here.
     */
    post: operations["AgentSessions/Token"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get an agent session
     * @description Get a session with its newest runs and its sibling sessions (the conversations archived out of the same slot).
     */
    get: operations["AgentSessions/Get"];
    put?: never;
    post?: never;
    /**
     * End an agent session
     * @description End a session this tenant opened, for good: its gateway key is revoked, its connector bindings are removed, its sandbox is destroyed and every exec token it held stops working, and its bundle is released. Repeat it after a failure; it is safe to repeat. An id the tenant did not open changes nothing. A grant minted before the end opens nothing once it expires, and the session cannot be granted again.
     */
    delete: operations["AgentSessions/End"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/abort": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Stop an agent session's run
     * @description Stop the turn the session's newest run is in. The run ends `aborted` when the agent reports it. Nothing running is nothing to stop, and not an error.
     */
    post: operations["AgentSessions/Abort"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/env": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List an agent session's env
     * @description The names and metadata of the session's environment variables: never a value. Use `generation` to seal the next one.
     */
    get: operations["AgentSessions/ListEnv"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/env/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Set an agent session env variable
     * @description Set one variable of a session's env, sealed by the client. The generation is the stored one + 1 (1 for a new variable): `409 generation_conflict` otherwise. A stored secret re-sent as a setting is `409 would_expose`. Reaches a running sandbox on its next request; the write is audited. Only a tenant key may call it.
     */
    put: operations["AgentSessions/SetEnv"];
    post?: never;
    /**
     * Delete an agent session env variable
     * @description Remove one variable. A name that is not there is not an error. The sandbox stops being able to use it on its next request; the delete is audited.
     */
    delete: operations["AgentSessions/DeleteEnv"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Where to stream an agent session
     * @description Where and how to watch a session as a Server-Sent Events stream: the fleet's URL and a fresh five-minute grant. Stream it with `curl -N -H "x-beyond-grant: $GRANT" "$URL"`; the grant is checked when the stream opens, and an open stream outlives it. The stream starts with a `catchup` event, then the turn in flight replayed, then live frames. Each message commit is a `committed` event whose `id` is the message to resume from: reconnect with `Last-Event-ID` (or `?since=`) and take the replay of the turn in flight in place of any partial turn you hold. A connection that falls behind is closed after `event: reconnect`. Beyond is not on the stream's path.
     */
    get: operations["AgentSessions/Events"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/grant": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Grant an agent session
     * @description Mint the next grant of a session this tenant opened: a fresh five minutes, the same session, keys and shape. Call it each time the session is resumed. An id the tenant did not open is `not_found`; a session that has ended is a `conflict`.
     */
    post: operations["AgentSessions/Grant"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agent-sessions/{session_id}/messages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Read an agent session's messages
     * @description The session's committed transcript, read through the fleet: every message, or only those committed after `since`, a message id from an earlier read or from the event stream. A killed replica's session is read from storage by whichever replica takes it over, so this can answer `timeout` for as long as the takeover takes (about a minute and a half after a hard kill); retry. An id the session does not have is a conflict.
     */
    get: operations["AgentSessions/Messages"];
    put?: never;
    /**
     * Send a message to an agent session
     * @description Say something to a session without holding a connection to the fleet. If the session's newest run is still going (or is waiting on an answer) the message steers or follows up that run; otherwise it starts a new run. Returns the run the message belongs to. An id the tenant did not open is `not_found`; a session that has ended is a `conflict`.
     */
    post: operations["AgentSessions/Send"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agents": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List deployed agents
     * @description The tenant's deployed agents, each with its newest version.
     */
    get: operations["Agents/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agents/{name}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Deploy an agent
     * @description Deploy an agent. The body is the agent's folder as a plain ustar tar (`AGENTS.md`, `.mcp.json`, `.agents/skills`, `.agents/agents`, ...), at most 64 MiB. It is checked against every rule the fleet applies when it opens a session, and refused here with the path and the rule if any fails. The version is named by the SHA-256 of the bytes: deploying the bytes that already are the newest version changes nothing, so a retry is safe. Sessions already open keep the version they opened with.
     */
    put: operations["Agents/Deploy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agents/{name}/rollback": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Roll an agent back
     * @description Make an earlier version of the agent its newest again. It must be a version the agent has had that is still stored: one of its listed versions, or one a live session of this agent holds. Anything else is not found. Rolling back to the newest version changes nothing.
     */
    post: operations["Agents/Rollback"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/agents/{name}/versions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List an agent's versions
     * @description The versions of an agent that are still stored, newest first. The newest is what a new session opens with. At most the last 10 deploys are kept; an older version stays stored only while a live session holds it.
     */
    get: operations["Agents/Versions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/api-keys": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List APIKeys
     * @description List tenant API key metadata without secrets. Members can list metadata.
     */
    get: operations["APIKeys/List"];
    put?: never;
    /**
     * Create APIKeys
     * @description Create a key for this tenant: an admin key (the default), a member key, or one holding only the permissions you list. Creating a key takes api_key.create, and a key never gets more than its creator has. Store the secret securely. The response includes it only once.
     */
    post: operations["APIKeys/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/api-keys/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * GetCurrent APIKeys
     * @description Return metadata for the API key supplied in X-API-Key or Authorization: Bearer. A user session is not an API key and returns 400. A revoked key may return 404.
     */
    get: operations["APIKeys/GetCurrent"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/api-keys/{api_key_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get APIKeys
     * @description Return API key metadata without the secret.
     */
    get: operations["APIKeys/Get"];
    put?: never;
    post?: never;
    /**
     * Delete APIKeys
     * @description Revoke an API key. An unknown key or a repeated delete normally returns 403.
     */
    delete: operations["APIKeys/Delete"];
    options?: never;
    head?: never;
    /**
     * Update APIKeys
     * @description Change a key's name, or what it may do: send role or permissions, not both, and the new set replaces the old one. Takes api_key.create, and a key can neither give more than it holds nor change a key that holds more. Requests made with the key follow the new set at once; an open realtime subscription within a minute. Tokens and SSH certificates the key has already issued last until they expire. The key's secret, ID and expiry never change. The last change wins.
     */
    patch: operations["APIKeys/Update"];
    trace?: never;
  };
  "/v1/apps": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List apps
     * @description List all of the apps for a tenant.
     */
    get: operations["Apps/List"];
    put?: never;
    /**
     * Create a app
     * @description Create a new app.
     */
    post: operations["Apps/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/apps/{app_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a app
     * @description Get a app by its ID or name.
     */
    get: operations["Apps/Get"];
    /**
     * Update a app
     * @description Update a app by its ID.
     */
    put: operations["Apps/Update"];
    post?: never;
    /**
     * Delete a app
     * @description Delete a app by its ID.
     */
    delete: operations["Apps/Delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/apps/{app_id}/env-groups": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List env groups
     * @description List all environment-variable groups in an app.
     */
    get: operations["EnvGroups/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/apps/{app_id}/env-groups/{name}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get an env group
     * @description Get a group and its variables (decrypted).
     */
    get: operations["EnvGroups/Get"];
    /**
     * Create or replace an env group
     * @description Create the group if absent and replace its variables wholesale. Idempotent.
     */
    put: operations["EnvGroups/Put"];
    post?: never;
    /**
     * Delete an env group
     * @description Delete a group and all its variables.
     */
    delete: operations["EnvGroups/Delete"];
    options?: never;
    head?: never;
    /**
     * Merge env group variables
     * @description Upsert variables into an existing group; variables not listed are left unchanged. Idempotent.
     */
    patch: operations["EnvGroups/Merge"];
    trace?: never;
  };
  "/v1/apps/{app_id}/env-groups/{name}/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Set one env group variable
     * @description Set a single variable in a group. Idempotent.
     */
    put: operations["EnvGroups/SetVar"];
    post?: never;
    /**
     * Delete one env group variable
     * @description Delete a single variable from a group. Idempotent.
     */
    delete: operations["EnvGroups/DeleteVar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/apps/{app_id}/members": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List app collaborators
     * @description List all of the members of an app.
     */
    get: operations["Apps/ListMembers"];
    put?: never;
    /**
     * Create an app collaborator
     * @description Add members to an app.
     */
    post: operations["Apps/CreateMembers"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/apps/{app_id}/members/{member_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get an app collaborator
     * @description Get a member of an app by ID.
     */
    get: operations["Apps/GetMember"];
    /**
     * Update an app collaborator
     * @description Update a member of an app.
     */
    put: operations["Apps/UpdateMember"];
    post?: never;
    /**
     * Delete an app collaborator
     * @description Delete a member of an app.
     */
    delete: operations["Apps/DeleteMember"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/automations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List automations */
    get: operations["Automations/List"];
    put?: never;
    /**
     * Create an automation
     * @description Create an automation. Supply a recipe slug to use one of the connector's ready-made presets, or a filter and task of your own. Filters and task templates are validated here, so a broken one is an error on this request rather than a surprise weeks later when it fails to fire.
     */
    post: operations["Automations/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/automations/{automation_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get an automation */
    get: operations["Automations/Get"];
    put?: never;
    post?: never;
    /** Delete an automation */
    delete: operations["Automations/Delete"];
    options?: never;
    head?: never;
    /** Update an automation */
    patch: operations["Automations/Update"];
    trace?: never;
  };
  "/v1/automations/{automation_id}/runs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List an automation's firings
     * @description List what this automation has done: which events fired it, which were declined and why, and how each run ended.
     */
    get: operations["Automations/ListRuns"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/automations/{automation_id}/test": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Dry-run an automation against recent events
     * @description Replay this tenant's recent events for the connection against a filter and task template, and report which would have fired and what each would have told the agent. Nothing is created and no rate budget is spent. This is what makes handing someone an expression language safe.
     */
    post: operations["Automations/Test"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/builds": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List builds
     * @description List one template's builds, highest number first. A build of a list has no `setup` and no `output`: get the build for them. `search` matches the number (`31` or `#31`), the note, the commit title, the start of the commit and a tag. Pass next_page as after with the same filters.
     */
    get: operations["Builds/List"];
    put?: never;
    /**
     * Start a build
     * @description Run a repository, setup commands or both in a builder sandbox, and capture what is left on disk as the next build of a template, made if the app has none of this name. Give `repo`, `setup` or both. Returns 202 Accepted with the build `building`; get it to see it `ready` or `failed`. The builder is a private sandbox in the same app whose ID is the build's ID; it is billed like any sandbox and deleted when the build ends. A build has 30 minutes from `created_at` to boot, check out and run the setup commands. The snapshot holds files only, never running processes. The snapshot and sandbox limits are checked before anything is made. Repeat a request with the same `Idempotency-Key` and you get the first build back, whatever became of it; to try a failed build again, send a new key.
     */
    post: operations["Builds/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/builds/{build_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a build
     * @description Get a build by its ID. `setup` and `output` are present only for a caller who may create snapshots. With `wait=ready`, hold while `building` or `capturing` for up to 25 seconds, then return 200 with the build as it is; repeat if it is not finished. A separate request deadline can return 504 `timeout`. A tenant at its concurrent wait limit receives 429 `rate`. A full server or unavailable watch returns 503 `unavailable`. Retry later or omit wait.
     */
    get: operations["Builds/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a build
     * @description Delete a build. A `building` build is stopped and its builder deleted. A `ready` build or a failed capture deletes its snapshot, and is refused as deleting that snapshot is: 409 `snapshot_in_use` or `snapshot_tagged`. A `capturing` build is 409 `snapshot_not_ready`. A build that is already gone is 204.
     */
    delete: operations["Builds/Delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/channels": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List channels
     * @description List the tenant's channels, oldest first, optionally those of one agent.
     */
    get: operations["Channels/List"];
    put?: never;
    /**
     * Connect a channel
     * @description Connect a deployed agent to a bot. The credentials are checked with the medium first, and nothing is saved if it refuses them (422 credentials_rejected) or does not answer (502 upstream_unavailable). A bot that is already connected is 409 already_connected, whoever connected it; an agent that has never been deployed is 404 agent_not_deployed. The credentials are sealed under your tenant's key and never returned. `setup` says what to do next: open `invite_url`, or paste `webhook_url` into the app. `status` is `connecting` until the bot is connected or its first delivery arrives.
     */
    post: operations["Channels/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/channels/{channel_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a channel
     * @description One channel, with its status and what to do next.
     */
    get: operations["Channels/Get"];
    put?: never;
    post?: never;
    /**
     * Disconnect a channel
     * @description Disconnect the bot: its connection and credentials are deleted and its conversations are forgotten. Sessions it started keep working through the sessions API. Deleting the channel's connection does the same.
     */
    delete: operations["Channels/Delete"];
    options?: never;
    head?: never;
    /**
     * Update a channel
     * @description Change where the bot answers, or replace its credentials after a reset. New credentials are checked with the medium first and must be for the same bot; the channel and its conversations stay as they are. Omit a field to leave it.
     */
    patch: operations["Channels/Update"];
    trace?: never;
  };
  "/v1/connections": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List connections
     * @description List tenant installations, newest first. Order by created_at and then ID in the same direction. Use +created_at for oldest first. Pass next_page as after with the same filter and sort. Each page reports current links at the time of its read.
     */
    get: operations["Connections/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connections/{connection_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get a connection */
    get: operations["Connections/Get"];
    put?: never;
    post?: never;
    /**
     * Disconnect an integration
     * @description Disconnect an integration. Automations that depended on it stop firing; the events and runs it already produced are kept, because disconnecting should not erase the record of what happened.
     */
    delete: operations["Connections/Delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connections/{connection_id}/apps/{app_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Allow a project to use a connection
     * @description Link a connection to a project. Automations can only fire in linked projects, and only a linked project's agents can obtain credentials for it — this link is the authorization boundary.
     */
    post: operations["Connections/LinkApp"];
    /** Stop a project using a connection */
    delete: operations["Connections/UnlinkApp"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connections/{connection_id}/sandboxes/{sandbox_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Allow a sandbox to use a connection
     * @description Link a connection to a sandbox, the same link a project has. The link ends when the sandbox is deleted.
     */
    post: operations["Connections/LinkSandbox"];
    /** Stop a sandbox using a connection */
    delete: operations["Connections/UnlinkSandbox"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connections/{connection_id}/webhook-secret": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Set a connection's webhook secret
     * @description Save the secret a provider signs its webhooks with, for a connection whose install returned an endpoint_url and no secret. Add that URL as a webhook at the provider, then save the secret it gives you here. Events start arriving once both are done. Saving again replaces the secret. It is never returned.
     */
    put: operations["Connections/SetWebhookSecret"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connectors": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List connectors
     * @description List the current version of every connector you can use: the platform's, which are read-only, and your own.
     */
    get: operations["Connectors/List"];
    put?: never;
    /**
     * Register a connector
     * @description Register a connector manifest. It is checked, stored under the hash of its canonical form and made the current version of its slug; registering the same manifest again changes nothing. Connections made before keep the version they were made under.
     */
    post: operations["Connectors/Register"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connectors/{slug}/versions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List a connector's versions
     * @description Every stored version of one of your connectors, newest first, with whether it is current and how many connections pin it.
     */
    get: operations["Connectors/Versions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/connectors/{slug}/versions/{hash}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Delete a connector version
     * @description Delete a version of one of your connectors. A version that is current, or that a connection pins, is not deleted: the answer is a conflict.
     */
    delete: operations["Connectors/DeleteVersion"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/deployments": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List deployments
     * @description List deployments with optional filters.
     */
    get: operations["Deployments/List"];
    put?: never;
    /**
     * Create a deployment
     * @description Deploy pending config changes for an app's services. Resolves the latest revision for each service, pins deployment intent, and publishes to the orchestrator. Returns 202 Accepted as deployment is asynchronous.
     */
    post: operations["Deployments/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/deployments/{deployment_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a deployment
     * @description Get deployment details including Instances.
     */
    get: operations["Deployments/Get"];
    put?: never;
    post?: never;
    /**
     * Cancel a deployment
     * @description Cancel an in-progress deployment. Returns 202 Accepted as cancellation is async.
     */
    delete: operations["Deployments/Cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/domains": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List domains
     * @description List all custom domains for a tenant.
     */
    get: operations["Domains/List"];
    put?: never;
    /**
     * Add a custom domain
     * @description Add a custom domain to a tenant. Returns the TXT record to add for verification.
     */
    post: operations["Domains/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/domains/{domain_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a domain
     * @description Get a domain by its ID.
     */
    get: operations["Domains/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a domain
     * @description Remove a custom domain from a tenant.
     */
    delete: operations["Domains/Delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/domains/{domain_id}/attach": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Attach a domain to a service
     * @description Route traffic from this domain to a service.
     */
    post: operations["Domains/Attach"];
    /**
     * Detach a domain from its service
     * @description Remove the routing target from this domain.
     */
    delete: operations["Domains/Detach"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/domains/{domain_id}/verify": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Verify a domain
     * @description Trigger verification of a domain's TXT record.
     */
    post: operations["Domains/Verify"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/env-events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List env events
     * @description Who changed which variable and when, which secrets a sandbox was refused and which it used, for one sandbox, one agent session or one env group, newest first. Names, hosts and actions only; never a value. Events are kept for 13 months.
     */
    get: operations["EnvEvents/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List events
     * @description List received events, newest first. Events that matched nothing are kept and listed too — "why didn't my automation fire?" is unanswerable without them.
     */
    get: operations["Events/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/events/{event_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get an event
     * @description Get one event, including the provider's original payload — which is what you write a filter against.
     */
    get: operations["Events/Get"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/flags": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get feature flags
     * @description Get current tenant entitlements and measured usage. Counts are a read-only snapshot and do not reserve capacity. Each rolling rate uses its own query time.
     */
    get: operations["Tenants/GetFlags"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/flags/{flag}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Check feature flag
     * @description Read the entitlement and any measured usage. A nonzero quota does not guarantee admission.
     */
    get: operations["Tenants/CheckFlag"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/flags/{flag}/increase": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Increase feature limit
     * @description Pay to increase a feature limit by 1. Charges the payment method on file. Credits do not pay for it. Reuse the same key in this tenant after a lost response. A successful replay returns the current allowance. A different flag or an unresolved payment returns 409. If this persists, contact support before starting another purchase.
     */
    post: operations["Tenants/IncreaseLimit"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/instance-events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List instance events
     * @description Give either service_id or sandbox_id. Events are ordered by timestamp, then event ID and instance ID, oldest first. Set include_previous=true to include each instance’s last confirmed status before start at its original timestamp. Without one, its opening state is unknown. While has_more is true, pass next_page as after with the same scope, window and include_previous. Reads do not wake instances.
     */
    get: operations["InstanceEvents/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List available integrations
     * @description List every connector, what it can do, the event types it emits, and its ready-made automation recipes. This is what a client renders as the integrations catalog.
     */
    get: operations["Integrations/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/identities": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List your linked chat identities
     * @description The handles you have linked, so you can see what your runs are attributed to and unlink any of them.
     */
    get: operations["Integrations/ListIdentities"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/identities/{connection_id}/{external_user_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Unlink a chat identity
     * @description Forget that a handle is yours. Past runs keep their attribution — a run is history and does not change because somebody unlinked afterwards.
     */
    delete: operations["Integrations/UnlinkIdentity"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/{connector}/callback": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Complete an OAuth install
     * @description The redirect target for an OAuth install. Exchanges the authorization code and stores the connection.
     */
    get: operations["Integrations/Callback"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/{connector}/identity": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Begin linking your chat identity
     * @description Start the handshake that tells Beyond which provider account is yours, so runs you ask for are attributed to you. Deliberately separate from installing: installing is an admin authorizing Beyond for a workspace, this is one person saying which handle is theirs. It asks for the narrowest scopes the provider offers — enough to read who you are and nothing else.
     */
    post: operations["Integrations/LinkIdentity"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/{connector}/identity/callback": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Complete an identity link
     * @description The redirect target for an identity link. Exchanges the code, records who the handle belongs to, and discards the provider token — it is used once to read the profile and never stored.
     */
    get: operations["Integrations/IdentityCallback"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/integrations/{connector}/install": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Begin installing an integration
     * @description Start an install. For connectors that authenticate with OAuth this returns a URL to redirect the user to; for the generic webhook connector it creates the endpoint immediately and returns the URL and secret to paste into the sending service. The secret is shown once and never again. For connectors whose app is installed at the provider, pass installation_id to claim an install that already exists.
     */
    post: operations["Integrations/Install"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/logs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Search logs
     * @description Search log events for a sandbox, service or app. The query is the language of execd's logs, with words and phrases found anywhere in the line, and field filters such as level:>=warn or status:>=500; a space means AND. At least one of app_id, service_id or sandbox_id must be supplied. Use RFC3339 timestamps. The optional start is inclusive and must precede the optional exclusive end. The default and maximum page size is 1,000 rows. Pagination uses event ID (write order). A later write may carry an earlier timestamp. Rows within each page appear in ascending ID order. Omit sort_by or use timestamp or -timestamp for the newest page first. Use +timestamp (sort_by=%2Btimestamp in a URL) for the oldest page first and for live tailing. Keep the same filters and sort order. Pass the opaque next_page as after. For a tail, keep polling even when has_more is false and retain the last nonempty page's cursor across empty pages. Logs are kept for 90 days. The retention field gives the earliest available time. An earlier start moves to that time and sets clamped to true. Omitting start reads retained logs with clamped false. An end at or before retention returns 400 outside_retention.
     */
    get: operations["Logs/Search"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/logs/aggregations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Aggregate logs
     * @description Time-bucketed log analytics. Returns one series per (calculation × breakdown group) combination, all aligned to a shared timestamp grid. Inspired by Honeycomb's query specification: calculations describe what to compute (count, p99, sum, …), breakdowns describe how to group results, and query filters the lines, as Search does. At least one of app_id, service_id or sandbox_id is required.
     */
    post: operations["Logs/Aggregate"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/mcp/rules": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List your catalog rules
     * @description The rules of your policy over the MCP catalog. The catalog is allowed by default; a rule denies a publisher's namespace or one server, or allows an unverified server by its exact name.
     */
    get: operations["Connectors/Rules"];
    /**
     * Set a catalog rule
     * @description Deny a publisher's namespace (`kind: namespace`, `selector: io.github.acme`) or one server (`kind: name`, `selector: io.github.acme/weather`), or allow an unverified server by its exact name. A namespace rule only denies. Deny beats allow. Setting the same rule again changes only its effect. Administrators only. A server that is denied starts no consent, is granted to no session, and is refused on a live session's next call; lifting the rule restores the connections made before it.
     */
    put: operations["Connectors/SetRule"];
    post?: never;
    /**
     * Delete a catalog rule
     * @description Remove a rule. Administrators only. Lifting a deny gives back every connection it held.
     */
    delete: operations["Connectors/DeleteRule"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/mcp/servers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List MCP servers
     * @description List the remote MCP servers of the public catalog, by registry name. Each is an ordinary connector manifest (auth mcp_oauth) that a person connects to with their own login. By default only the servers that are listed (mapped and passing their probes); quarantined ones (mapped, failing their probes) and unmapped ones (that cannot be a connector, with the reason) are shown on request and are never installable.
     */
    get: operations["Connectors/Servers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/member-invites": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List member invites
     * @description List all of the invites to a tenant.
     */
    get: operations["Tenants/ListMemberInvites"];
    put?: never;
    /**
     * Invite members
     * @description Invite members to a tenant.
     */
    post: operations["Tenants/InviteMembers"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/member-invites/{member_invite_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a member invite
     * @description Get an invite to a tenant by ID.
     */
    get: operations["Tenants/GetMemberInvite"];
    /**
     * Update a member invite
     * @description Update an invite to a tenant.
     */
    put: operations["Tenants/UpdateMemberInvite"];
    post?: never;
    /**
     * Delete a member invite
     * @description Delete an invite to a tenant.
     */
    delete: operations["Tenants/DeleteMemberInvite"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/member-invites/{member_invite_id}/resend": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Resend a member invite
     * @description Resend an invite to a tenant.
     */
    post: operations["Tenants/ResendMemberInvite"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/members": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List members
     * @description List all of the members of a tenant.
     */
    get: operations["Tenants/ListMembers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/members/{member_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a member
     * @description Get a member of a tenant by ID.
     */
    get: operations["Tenants/GetMember"];
    /**
     * Update a member
     * @description Update a member of a tenant.
     */
    put: operations["Tenants/UpdateMember"];
    post?: never;
    /**
     * Delete a member
     * @description Delete a member of a tenant.
     */
    delete: operations["Tenants/DeleteMember"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/metrics": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get metrics
     * @description Return time-bucketed metrics. Supply at least one of app_id, service_id or sandbox_id. Omit names for the default metrics compatible with the selected granularity. With sandbox_id, request running_seconds for time awake, or the following 14-day resource observations. cpu_utilization and memory_used_bytes are sample means. Append _max or _p95 for peaks or the 95th percentile. cpu_used_vcpus and cpu_used_vcpus_max return mean and peak fractional vCPU counts using each sample’s effective limit. cpu_utilization is relative to the effective vCPU ceiling. cpu_throttled_ratio is the mean fraction of scheduling periods throttled. memory_pressure is the mean guest PSI some ratio over ten-second samples. oom_kills counts observed out-of-memory kills. vcpus_max and memory_max_bytes are effective limits at observation time. disk_used_bytes, disk_available_bytes and disk_total_bytes describe the guest filesystem. Limits and disk metrics use the last observation per field in each bucket. A missing observation is returned as null. Ratios range from 0 to 1. Reads do not wake a sandbox. Edge requests retain 7 days of minute buckets and 365 days of hourly buckets. Metered compute and network totals retain 14 days of minute buckets and 1 year of hourly buckets. Hourly usage retains 2 years. The retention field gives the first available source bucket common to all requested metrics. An earlier start moves to that time and sets clamped to true. An end at or before retention returns 400 outside_retention. More than 1,048,576 values across aggregate and per-service series returns 400 bad_input. Increase granularity or narrow the query.
     */
    get: operations["Metrics/Get"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/node-key": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get the node key
     * @description The public key to seal env values to: HPKE (RFC 9180), DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, ChaCha20-Poly1305. A tenant on its own deployment (BYOC) gets its own key and never the hosted one. 503 when no key is registered for this deployment: nothing can be sealed, and nothing falls back to plaintext. Clients pin the key id on first use.
     */
    get: operations["NodeKeys/Get"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/permissions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List permissions
     * @description The permissions you may give an API key in this tenant: every one a key can hold if you are an owner or admin, the ones it holds if you are a key that can create keys, and none otherwise.
     */
    get: operations["APIKeys/ListPermissions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List sandboxes
     * @description List sandboxes in the workspace selected by X-Tenant-ID or the credential's default. Requires permission to list in that workspace. Names are exact and can repeat across apps. Use the returned ID for detail, URLs and actions. Combine filters with AND. Repeat `status=active&status=paused` to accept any listed status and `label=team:red&label=task:Run` to require all pairs. Contradictory label values, a foreign app, a foreign or unknown snapshot, or a deleted sandbox cannot match. The default page size is 24. Results sort by creation time, then ID, newest first. For oldest first use `sort_by=%2Bcreated_at`. When has_more is true, pass the opaque next_page as after with the same filters and sort. Each page reads current data. Refresh from the start for earlier changes. Empty, malformed or unknown parameters, repeated scalar filters and invalid cursors return 400 bad_input. Omit after to restart pagination.
     */
    get: operations["Sandboxes/List"];
    put?: never;
    /**
     * Create a sandbox
     * @description Create a new sandbox. Runs asynchronously; returns 202 Accepted. If app_id is omitted the sandbox is placed in the tenant's default app. When the platform is starting as many sandboxes as it can, the request is refused before it does anything: 503 `overloaded`, or 429 `create_rate` when your tenant already holds its share of what can be started now. The same 503 answers when the platform has accepted more sandboxes than it has started. Both carry `Retry-After` (seconds). The request made no sandbox, so send the same request again after it, with the same `Idempotency-Key` if you sent one: if an earlier attempt of yours did make the sandbox, the retry returns it. A tenant with no live slots gets 403 `plan_limit` with `limit: max_live_sandboxes`, `max` and `used` measured at admission. Delete an unneeded sandbox to free a slot. A size over the plan gets 403 `plan_limit` without those fields. When your tenant reaches `sandbox_creates_per_minute`, 429 `rate` carries `Retry-After: 60` in seconds. A retry competes for the capacity available then. An accepted sandbox ends running or failed: one that has not reached running within its deadline (five minutes by default, set by the operator with `SANDBOX_CREATE_DEADLINE`, never under three) reads `failed` with an `error_message`, and its start is cancelled. Delete it and create again.
     */
    post: operations["Sandboxes/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a sandbox
     * @description Get a sandbox by its ID, with the URLs it is reached at. With `wait=active`, a sandbox that is still starting (`created`) is held open until it is no longer starting, for at most 25 seconds, and answered the moment its status changes: `active` when it came up, `failed` (with `error_message`) when it did not, or whatever it became. A sandbox that is already past `created` is answered at once, whatever its status: a failed, paused, deleting or stopped sandbox is never waited on. When the 25 seconds run out the answer is the sandbox as it is (still `created`): send the same request again. One request replaces polling. A server holding as many waiting requests as it allows answers 503 `unavailable`, and a tenant holding its share answers 429 `rate`: retry in a moment, or poll without `wait`.
     */
    get: operations["Sandboxes/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a sandbox
     * @description Delete a sandbox by ID in the selected tenant. A 204 with no body means deletion was accepted, is already in progress, or the ID is absent from this tenant. Cleanup is asynchronous. While draining or deleting, the sandbox may still be visible and existing connections or grants may still work until teardown. Its named volumes stay, with their files. A copy a fork made that nobody named is deleted with it. Pausing or restarting deletes no volume. Retry the same DELETE after a lost response or a 409 conflict caused by concurrent status changes. A sandbox already being deleted answers 204 whatever `If-Match` says.
     */
    delete: operations["Sandboxes/Delete"];
    options?: never;
    head?: never;
    /**
     * Update a sandbox
     * @description Change a sandbox. Send only what changes; what you leave out stays. `labels` is a merge patch: a key with a value is set, a key with null is removed, a key you leave out is kept. On a lifetime update, a 200 response shows the deadline saved by this request. It may already have elapsed or changed when the response arrives. GET returns the current state. A mixed PATCH may save the deadline even if applying other changes later fails. Application stops at the first error, so later routing changes may still be pending. Omit `ttl_seconds` on retry to keep that deadline. Send `vcpus`, `memory_mb` or both as integers. Omit either to keep its configured value. Nulls, duplicate size fields and alternate spellings are invalid. A size change returns 409 while the sandbox is draining or deleting. It requires resize permission and returns 409 for an expired sandbox or a pending pause, resume or restart. A 200 saves the requested size. Follow GET /v1/sandboxes/{sandbox_id}. While `pending_action` is `resize`, wait for the node to confirm its configuration. Check `last_failure` for a resize failure. After confirmation, restart to apply the size. `resources_pending` stays true until a matching boot. With no assigned node the size is saved without a pending action. A 409 `node_unavailable` or a publish error can also follow a successful save. After an uncertain response, read the sandbox and retry the size fields without `ttl_seconds` to preserve the deadline. Repeating the same size retries a failed delivery without creating another revision. It does not duplicate an outstanding or confirmed delivery.
     */
    patch: operations["Sandboxes/Update"];
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/activity": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get sandbox activity
     * @description Read hourly meter evidence without a wake or a probe. The window starts at the beginning of the hour containing now minus idle_ttl_seconds. With idle deletion off, activity uses a seven-day window and eligible_at is null. With a fresh meter, active means run time or network traffic grew, or legacy usage was recorded. Idle means no activity was observed. The state is unknown if the meter is absent, older than stale_after_seconds or ahead of the server clock. This does not count running jobs. The eligible_at field is an age gate only. Cleanup has separate checks including live session ownership.
     */
    get: operations["Sandboxes/Activity"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/env": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List a sandbox's env
     * @description The names and metadata of the sandbox's environment variables: never a value. Use `generation` to seal the next one. A sandbox that belongs to an agent session is `409 session_sandbox_env`: its env is the session's.
     */
    get: operations["Sandboxes/ListEnv"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /**
     * Set or rotate several sandbox env variables
     * @description Upsert several variables in one call, each sealed and at its own next generation; variables not listed are left as they are. All or none is written. Same rules as setting one.
     */
    patch: operations["Sandboxes/MergeEnv"];
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/env/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Set or rotate a sandbox env variable
     * @description Set one variable of a running, sleeping or stopped sandbox, sealed by the client to the node key (GET /v1/node-key): the same entry as create's `env_vars`. The generation is the stored one + 1 (1 for a new variable): `409 generation_conflict` otherwise, so a rotation is the next generation and an old one is refused. A stored secret re-sent as a setting is `409 would_expose`. The write is audited and reaches a running sandbox on its next request. A sandbox that belongs to an agent session is `409 session_sandbox_env`: change its env on the session.
     */
    put: operations["Sandboxes/SetEnv"];
    post?: never;
    /**
     * Delete a sandbox env variable
     * @description Remove one variable: a revoked secret stops being usable on the sandbox's next request. A name that is not there is not an error. The delete is audited.
     */
    delete: operations["Sandboxes/DeleteEnv"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/exec-token": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Mint a sandbox exec token
     * @description Requires `ssh.connect` on this sandbox. Use the ID from create to mint a token without a separate GET. Minting does not require the sandbox to be ready. Returns 409 while the sandbox is draining or deleting. When ready, send commands directly to the returned `exec_url` with `Authorization: Bearer <token>`. For a private sandbox (the default), also send the `traffic_access_token` from create or get in the `Beyond-Traffic-Access-Token` header. Use the returned `expires_at` as the signed token deadline. Minting again does not revoke earlier tokens. Token lifetime is independent of sandbox lifetime and does not extend it. See [command, streaming and job examples](/sandbox-http.md).
     */
    post: operations["Sandboxes/ExecToken"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/exec-tokens": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Revoke a sandbox's exec tokens
     * @description Requires `ssh.connect`. Advance this sandbox's token epoch to revoke earlier exec tokens. A 204 confirms the new epoch was recorded. A running sandbox rejects older tokens once it receives the new epoch. The API waits up to five seconds for delivery by default. Delivery may continue in the background or fail, so older tokens may still work until a newer token reaches the sandbox. An error can occur after the epoch was recorded. Retrying advances the epoch again and revokes any tokens minted between attempts. Mint a replacement after the final attempt.
     */
    delete: operations["Sandboxes/EndSession"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/fork": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Fork a sandbox
     * @description Start `count` sandboxes from a copy of this one, as it is now. With `mode` `memory` (the default) each child resumes where the source was: its files and its running processes. With `filesystem` each child boots from the source's files only. The source keeps its ID and keeps running; in `memory` mode it pauses while its memory is cut: a few seconds, longer the first time a node forks from a given base, and its open connections drop. Runs asynchronously: returns 202 Accepted with the children `created` (their IDs are valid at once; get each to see it `active`) and the `snapshot_id` of the copy the fork made. That snapshot is billed and counted like any, is not in the snapshot list, and is deleted when its last child is. Children are in the source's app, with its shape, `http_ports`, `public_traffic`, private networking, labels, `repo` and environment variables, the last copied as the sealed values they are (`labels` is a merge patch over the source's, `env_vars` is merged over its own by key); a child of a sandbox created with `repo` has the same access to that repository while the source has it, and is not cloned again; each gets its own ID, address and tokens, and `ttl_seconds` and `idle_ttl_seconds` are not inherited. One request admits all of its children or none: over a limit is refused and nothing is made. If the copy cannot be made, every child is released and reads as a deleted sandbox (404); the one place the failure is read is `GET /v1/snapshots/{snapshot_id}`: status `failed`, its `error_message` and the `released_sandboxes`, kept for 24 hours from the snapshot's `created_at`, then 404. Repeat the same request with the same `Idempotency-Key` to retrieve the remaining children of that fork. A retry includes each child's reported restore mode in `source.restored` once known. After the last child is deleted a matching retry returns 404 `not_found` while the capture is pending or its snapshot still holds the key. A failed capture frees the key. A snapshot being deleted blocks reuse with 404 until purged. Reusing a free key starts a new fork. A paused sandbox is 409 `paused`. A memory fork is 409 `resources_pending` while the sandbox has a changed size that has not booted: restart it first, or use `mode: filesystem`, which never pauses the source. Every data volume is copied with the disk, and each sandbox made from the capture gets its own copies at the same mount paths, independent of the source's. With `mode: memory` the disk and every volume are cut at the same paused instant as the memory. With `mode: filesystem` the sandbox keeps running, so the disk and each volume are copied within moments of each other but not at one instant. A child's copy has no name and is deleted with the child. Name it (PATCH /v1/volumes/{volume_id}) to keep it.
     */
    post: operations["Sandboxes/Fork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/pause": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Pause a sandbox
     * @description Send no body or an empty JSON object. A 202 response means the pause was accepted. It reports status `paused` and `pending_action` set to `pause`. Poll GET /v1/sandboxes/{sandbox_id}. A completed pause has status `paused` without a pending action. Check `last_failure` for a refusal. A completed pause holds no node resources and incurs storage charges only. Only resume starts it again. Preview, exec and SSH requests cannot wake it. Private peers cannot reach it until it resumes at the same address. Pause saves memory when possible. If memory is unavailable the sandbox resumes from its files. Idle cleanup does not wake or delete a paused sandbox, but its `expires_at` deadline still applies. An unanswered pause can show `action_timed_out` and still complete later. Read the sandbox before retrying. A timed-out pause may be retried while the instance is still active. An in-flight or completed pause, an outstanding resize delivery, an ineligible state or a session sandbox returns 409. A node that is not reachable returns 409 `node_unavailable`.
     */
    post: operations["Sandboxes/Pause"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/preview-token": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Create a private sandbox browser link
     * @description Mint a bearer link to one published HTTP URL. Defaults to the first port. A link follows its hostname if the first port changes. Anyone with the link can use the app until the current sandbox deadline or deletion. A shorter lifetime is optional. Extending the sandbox does not extend a signed deadline. Opening it sets a host-only cookie and redirects to the clean URL. Execution token revocation does not revoke browser links. Requires `ssh.connect`. Returns 409 `already_public` if the sandbox is public. Use the public preview URL instead. Returns 409 `conflict` while the sandbox is draining or deleting.
     */
    post: operations["Sandboxes/PreviewToken"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/restart": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Restart a sandbox
     * @description Send no body or an empty JSON object. Restart boots from the same disk, including when asleep. Files, sandbox ID, exec URL and unexpired, unrevoked exec tokens survive. Processes end. A fresh 202 means accepted. The current status can still be active. Follow `pending_action` on GET /v1/sandboxes/{sandbox_id}. While it is `restart`, even a responding exec endpoint may be the old boot. Check `last_failure` for a refusal and `action_timed_out` for a missed deadline. A timed-out restart may still complete. Compare the Linux boot ID before and after to verify a new boot. If the boot reports a different size or cannot confirm it, `resources_pending` stays true and `last_failure` reports `resize`. PATCH the same size without `ttl_seconds`, wait for node confirmation and restart with a new key. Retry with the same Idempotency-Key within two minutes of acceptance to read current state without another reboot, even with an `If-Match` that is now old. Authorization and lifecycle restrictions still apply. A new key or an unkeyed request can reboot again after settlement or timeout. Overlapping actions or an expired lifetime return 409 conflict. A new restart returns 409 conflict if the current node has not confirmed a resize. Check `pending_action` and `last_failure`. If `resources_pending` is true and no action is pending, PATCH the same size to retry delivery after failure or a node change. Resume a paused sandbox first (409 paused). No running instance or deletion in progress returns 409 not_ready. An unavailable node returns 409 node_unavailable.
     */
    post: operations["Sandboxes/Restart"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/resume": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Resume a sandbox
     * @description Send no body or an empty JSON object. A 202 response means the start was accepted. It reports status `paused` and `pending_action` set to `resume`. Poll GET /v1/sandboxes/{sandbox_id} until the sandbox is `active`. It keeps its ID and exec URL. A memory restore preserves running processes. If memory was lost, it boots from its files with no old processes. A refused start leaves the sandbox paused. Inspect `last_failure`. An unanswered start can show `action_timed_out` and still complete later. Read the sandbox before retrying. A timed-out resume may be retried while the instance is stopped or waking. An unfinished pause, an outstanding resize delivery, a resume already in progress, a sandbox outside the paused state or a session sandbox returns 409.
     */
    post: operations["Sandboxes/Resume"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/sandboxes/{sandbox_id}/ssh-cert": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Issue a sandbox SSH certificate
     * @description Sign a short-lived SSH certificate for your public key. Connect with any OpenSSH client to the tunnel as the returned principal, presenting the certificate with its private key. Needs the permission to shell into the sandbox. Returns 409 while the sandbox is draining or deleting.
     */
    post: operations["Sandboxes/IssueSshCertificate"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List services
     * @description List services. Can be filtered by app_id.
     */
    get: operations["Services/List"];
    put?: never;
    /**
     * Create a service
     * @description Create a new service. If app_id is not provided, a new app is created automatically. Returns 202 Accepted as service creation is asynchronous. With oci_image, the service starts in created while the registry image is resolved and its layers are stored. A permanent registry refusal or oversized layer fails immediately. After five unsuccessful resolution attempts, a transient failure also sets status to failed. Read error_message on GET for the reason. Delete a failed service and create a new one to retry.
     */
    post: operations["Services/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a service
     * @description Get a service by its ID or name. When using name, defaults to ref='production' unless specified.
     */
    get: operations["Services/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a service
     * @description Delete a service. Returns 202 Accepted as deletion is asynchronous. When using name, defaults to ref='production' unless specified.
     */
    delete: operations["Services/Delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/discovery": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get service discovery and workload detection
     * @description Returns the latest beyond-launch project discovery and guest-agent workload detection for a service. Workloads are detected by the agent running inside the Instance. Both fields are optional — they may be absent if the service has never started or is newly created.
     */
    get: operations["Services/GetDiscovery"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/env": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List environment variables
     * @description List a service's environment variables by name. Values are never returned.
     */
    get: operations["Services/ListEnvVars"];
    /**
     * Bulk set environment variables
     * @description Replace all environment variables atomically. Variables not included in the request are deleted. Takes effect on the next deployment.
     */
    put: operations["Services/BulkSetEnvVars"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /**
     * Merge environment variables
     * @description Upsert environment variables. Existing variables not included are left unchanged. Takes effect on the next deployment.
     */
    patch: operations["Services/MergeEnvVars"];
    trace?: never;
  };
  "/v1/services/{service_id}/env/{key}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Set an environment variable
     * @description Set a single environment variable. Creates or updates the variable. Takes effect on the next deployment.
     */
    put: operations["Services/SetEnvVar"];
    post?: never;
    /**
     * Delete an environment variable
     * @description Delete a single environment variable. Takes effect on the next deployment.
     */
    delete: operations["Services/DeleteEnvVar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/lifecycle": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List lifecycle executions
     * @description List lifecycle command executions for a service. Returns execution metadata (logs are fetched separately).
     */
    get: operations["Services/ListLifecycleExecutions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/restart": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Restart a service
     * @description Restart a running service (stop + start). Returns 202 Accepted as the operation is asynchronous. When using name, defaults to ref='production' unless specified.
     */
    post: operations["Services/Restart"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/revision": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /**
     * Update service configuration
     * @description An unchanged configuration creates no revision. Otherwise deployment starts immediately unless the image still needs to be resolved. In that case has_pending_revision remains true while resolution runs. Read the service for updated status.
     */
    patch: operations["Services/UpdateRevision"];
    trace?: never;
  };
  "/v1/services/{service_id}/revisions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List service revisions
     * @description List configuration revisions for a service, newest first.
     */
    get: operations["Services/ListRevisions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/ssh-cert": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Issue SSH certificate
     * @description Issue a short-lived SSH certificate for accessing a service via SSH tunnel. The certificate is signed by the Beyond SSH CA and includes the service namespace as the principal.
     */
    post: operations["Services/IssueSshCertificate"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/start": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Start a service
     * @description Start a stopped service. Returns 202 Accepted as the operation is asynchronous. When using name, defaults to ref='production' unless specified.
     */
    post: operations["Services/Start"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/services/{service_id}/stop": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Stop a service
     * @description Stop a running service. The Instance is shut down but its rootfs is preserved. Returns 202 Accepted as the operation is asynchronous: the service reads `stopping` until the Instance has stopped (then `inactive`). If the node refuses the stop, the service reads its status again with `last_failure`; if the node never answers, it stays `stopping` and `last_failure` says the stop has not completed. When using name, defaults to ref='production' unless specified.
     */
    post: operations["Services/Stop"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/snapshots": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List snapshots
     * @description List a tenant's snapshots, newest first. `sandbox_id` keeps only the snapshots captured from that sandbox. Combine filters with AND. For example, `template=web&tag=prod` selects the version carrying prod in each matching app. Repeat `status=creating&status=failed` to include either status. Pass next_page as after with the same filters and sort. Each page reads current data. Unknown, malformed or empty query parameters, repeated scalar filters and a tag without a template return 400 bad_input.
     */
    get: operations["Snapshots/List"];
    put?: never;
    /**
     * Snapshot a sandbox
     * @description Capture a sandbox's disk, whatever state it is running or sleeping in. Runs asynchronously: returns 202 Accepted with the snapshot `creating`; get it to see it `ready`. The guest syncs first (this wakes a sleeping sandbox), so the snapshot holds what the sandbox had written, as a disk does after a sync. Every data volume is copied with the disk, and each sandbox made from the capture gets its own copies at the same mount paths, independent of the source's. With `mode: memory` the disk and every volume are cut at the same paused instant as the memory. With `mode: filesystem` the sandbox keeps running, so the disk and each volume are copied within moments of each other but not at one instant. A paused sandbox is 409 `paused`: resume it, snapshot it, pause it again. Repeat a request with the same `Idempotency-Key` and you get the first snapshot back, never a second.
     */
    post: operations["Snapshots/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/snapshots/{snapshot_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a snapshot
     * @description Get a snapshot by its ID. With `wait=ready`, hold while `creating` for up to 25 seconds. Return 200 with the current snapshot when `ready` or `failed`, or still `creating` at the bound. Repeat if still creating. A separate request deadline can return 504 `timeout`. A tenant at its concurrent wait limit receives 429 `rate`. A full server or unavailable watch returns 503 `unavailable`. Retry later or omit wait.
     */
    get: operations["Snapshots/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a snapshot
     * @description Delete a snapshot and what it stored. Idempotent: deleting a snapshot that is already gone, an ID that never existed, or an ID that belongs to another tenant returns 204 (all three answer alike). A snapshot that a sandbox was created from is 409 `snapshot_in_use` (`cause`: `{"sandboxes": N}`) until those sandboxes are deleted; one that carries tags is 409 `snapshot_tagged` (`cause`: `{"tags": N}`); one still being captured is 409 `snapshot_not_ready`.
     */
    delete: operations["Snapshots/Delete"];
    options?: never;
    head?: never;
    /**
     * Name a snapshot and move its tags
     * @description Save a ready snapshot as the next build of a template (`template`, once, while it has none) and set its tags. It gets the next number, so it becomes the template's default, whenever it was captured. The tags in the body become the snapshot's whole set, and each is taken from whichever other build of the template holds it, in one transaction: a tag is on one snapshot, always. `[]` removes them all. A tagged snapshot is not deleted until its tags are moved. Send at least one of `template` and `tags`. A snapshot that is not ready is 409 `snapshot_not_ready`; tags on a snapshot with no template are 409 `template_required`; a different template on a snapshot that has one is 409 `template_fixed`. The snapshot a fork makes belongs to the platform and is never named or tagged: 409 `not_supported`.
     */
    patch: operations["Snapshots/Update"];
    trace?: never;
  };
  "/v1/templates": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List templates
     * @description List a tenant's templates, newest first. `default_build` is the highest-numbered ready build: the one a create by template name uses. `latest_build` is the highest-numbered build whatever its status. Both are absent when there is none. Names repeat across apps: filter with `app_id`, and link by ID. Pass next_page as after with the same filters.
     */
    get: operations["Templates/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/templates/{template_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a template
     * @description Get a template by its ID. A template of another tenant and one that never existed answer alike: 404.
     */
    get: operations["Templates/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a template
     * @description Delete a template with every one of its builds, tags and snapshots, all or nothing. Sandboxes are never deleted. While a build is `building` or `capturing` it is 409 `build_in_progress` (`cause`: `{"builds": N}`); while a sandbox created from any build exists it is 409 `snapshot_in_use` (`cause`: `{"sandboxes": N}`). A template that is already gone is 204. A template made again under the same name is a new one, with a new ID.
     */
    delete: operations["Templates/Delete"];
    options?: never;
    head?: never;
    /**
     * Update a template
     * @description Turn Auto-rebuild on or off. While on, the followed branch is checked once an hour and a new commit is built once, so whoever can push to the branch changes what new sandboxes start from. Each automatic build runs and is billed like any build. Older automatic builds are deleted as new ones are made: tag a build to keep it. `true` follows the repository, branch, setup and connection of the newest repository build of the template that names a branch; it needs what `POST /v1/builds` needs, and access to the repository. With none it is 409 `no_repository_build`. `true` when already on does not change what is followed (use `POST /v1/builds` with `auto_rebuild` for that); if the last check left an `error_code`, it is cleared and the branch is checked again within a minute. `false` stops the checks and never stops a build already started.
     */
    patch: operations["Templates/Update"];
    trace?: never;
  };
  "/v1/tenants": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List tenants
     * @description List all of the tenants the viewer has access to.
     */
    get: operations["Tenants/List"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/tenants/{tenant_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a tenant
     * @description Get a tenant by ID.
     */
    get: operations["Tenants/Get"];
    /**
     * Update a tenant
     * @description Update a tenant.
     */
    put: operations["Tenants/Update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/tenants/{tenant_id}/members": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List tenant members by tenant ID
     * @description List all of the members of a specific tenant by tenant ID.
     */
    get: operations["Tenants/ListMembersByTenant"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/volumes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * List volumes
     * @description List a workspace's volumes, newest first, a fork's unnamed copies among them. Names repeat across apps: filter with `app_id`, and link by ID. To see which sandbox has a volume, list sandboxes with `volume_id`. Pass next_page as after with the same filters. An API key needs `volume.list`.
     */
    get: operations["Volumes/List"];
    put?: never;
    /**
     * Create a volume
     * @description Create a volume, or get the app's volume of this name. 201 when it was made, 200 when it was already there, so a retry is safe. A name is unique within one app: a volume of the same name in another app is unrelated. You rarely need this call: a sandbox created with `volumes: [{name, path}]` makes the volume too. A volume has no size to choose. It holds up to 1 TiB. At `max_volumes` or `max_volume_gib` it is 403 `plan_limit` (`cause`: `{"limit": "max_volumes", "max": 20, "used": 20}`). An API key needs `volume.create`, and `app.get` with `app_id`.
     */
    post: operations["Volumes/Create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/v1/volumes/{volume_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get a volume
     * @description Get a volume by its ID. A volume of another tenant and one that never existed answer alike: 404. An API key needs `volume.list`.
     */
    get: operations["Volumes/Get"];
    put?: never;
    post?: never;
    /**
     * Delete a volume
     * @description Delete a volume and its files for good. While a sandbox has it, in any state until its delete has finished, it is 409 `volume_in_use` with that sandbox's ID. Copies made by forks are their own volumes and stay. A volume that is already gone is 204. Its name is free at once. An API key needs `volume.delete`.
     */
    delete: operations["Volumes/Delete"];
    options?: never;
    head?: never;
    /**
     * Update a volume
     * @description Set a volume's name, mounted or not. Its ID and files do not change. Naming a fork's unnamed copy keeps it when its sandbox is deleted. A name another volume in the app has is 409 `conflict` (`cause`: `{"volume_id": "..."}`, that volume). Naming an unnamed copy at `max_volumes` or `max_volume_gib` is 403 `plan_limit`. An API key needs `volume.update`.
     */
    patch: operations["Volumes/Update"];
    trace?: never;
  };
  "/v1/ws": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Connect to realtime WebSocket
     * @description Establish a bidirectional WebSocket connection for real-time event streaming. Clients send subscribe/unsubscribe/ping messages and receive sub_result/event/pong/error messages.
     */
    get: operations["Realtime/Connect"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    APIKey: {
      /**
       * Format: date-time
       * @description The API key creation time
       */
      created_at: string;
      /**
       * Format: date-time
       * @description The API key expiration date
       */
      expires_at: string;
      /** @description The API key ID */
      id: string;
      /**
       * Format: date-time
       * @description The last time the API key was used
       */
      last_used_at?: string;
      /** @description The API key name */
      name: string;
      /** @description The permissions the key holds. Absent for a key with a role */
      permissions?: string[];
      /** @enum {string} */
      role?: "admin" | "member";
      /** @description The tenant ID that owns the API key */
      tenant_id: string;
    };
    APIKeyWithKey: {
      /**
       * Format: date-time
       * @description The API key creation time
       */
      created_at: string;
      /**
       * Format: date-time
       * @description The API key expiration date
       */
      expires_at: string;
      /** @description The API key ID */
      id: string;
      /** @description The secret, returned only on creation */
      key: string;
      /**
       * Format: date-time
       * @description The last time the API key was used
       */
      last_used_at?: string;
      /** @description The API key name */
      name: string;
      /** @description The permissions the key holds. Absent for a key with a role */
      permissions?: string[];
      /** @enum {string} */
      role?: "admin" | "member";
      /** @description The tenant ID that owns the API key */
      tenant_id: string;
    };
    /** @description Full details of an abuse review case. */
    AbuseReviewCase: {
      /**
       * @description Case category.
       * @enum {string}
       */
      category:
        | "egress_abuse"
        | "crypto_mining"
        | "content_abuse"
        | "complaint";
      /**
       * Format: date-time
       * @description When the case was closed (null for open cases).
       */
      closed_at?: string;
      /** @description Admin who closed the case (null for open cases). */
      closed_by?: string;
      /** @description Free-form evidence (JSON string for auto cases, plain text for manual). */
      evidence?: string;
      /** @description Matching reputation feed (for auto-opened cases). */
      feed?: string;
      /**
       * Format: int64
       * @description Cumulative datapath hits folded into this case.
       */
      hit_count?: number;
      /** @description The case ID. */
      id: string;
      /**
       * Format: date-time
       * @description When the case was last extended.
       */
      last_hit_at?: string;
      /**
       * Format: date-time
       * @description When the case was opened.
       */
      opened_at: string;
      /** @description The suspend/clear reason, if any action was taken. */
      reason?: string;
      /** @description Who reported this case. */
      reporter?: string;
      /**
       * @description How the case was opened.
       * @enum {string}
       */
      source: "manual" | "mail" | "auto" | "auto_workload";
      /**
       * @description Case status.
       * @enum {string}
       */
      status: "open" | "closed";
      /** @description Tenant display name snapshot at case-time. */
      tenant_display_name?: string;
      /** @description The tenant the case is about. */
      tenant_id: string;
      /** @description Tenant name snapshot at case-time. */
      tenant_name?: string;
    };
    /** @description Compact summary of an abuse review case for list views. */
    AbuseReviewCaseSummary: {
      /**
       * @description Case category.
       * @enum {string}
       */
      category:
        | "egress_abuse"
        | "crypto_mining"
        | "content_abuse"
        | "complaint";
      /**
       * Format: date-time
       * @description When the case was closed (null for open cases).
       */
      closed_at?: string;
      /** @description Matching reputation feed (for auto-opened cases). */
      feed?: string;
      /**
       * Format: int64
       * @description Cumulative datapath hits folded into this case (auto cases only).
       */
      hit_count?: number;
      /** @description The case ID. */
      id: string;
      /**
       * Format: date-time
       * @description When the case was last extended (most recent hit for auto cases).
       */
      last_hit_at?: string;
      /**
       * Format: date-time
       * @description When the case was opened.
       */
      opened_at: string;
      /**
       * @description How the case was opened.
       * @enum {string}
       */
      source: "manual" | "mail" | "auto" | "auto_workload";
      /**
       * @description Case status.
       * @enum {string}
       */
      status: "open" | "closed";
      /** @description Tenant display name snapshot at case-time. */
      tenant_display_name?: string;
      /** @description The tenant the case is about. */
      tenant_id: string;
      /** @description Tenant name snapshot at case-time. */
      tenant_name?: string;
    };
    /** @description Describes an account. */
    Account: {
      /**
       * Format: date-time
       * @description The time the account was created
       */
      created_at: string;
      /** @description The ID of the account */
      id: string;
      /** @description The ID of the personal tenant attached to the account */
      personal_tenant_id: string;
      /** @description The ID of the email address used as the primary one. */
      primary_email_address_id: string;
    };
    /** @description The tools a connection is pinned to and, when the server offers others, the list to approve. */
    AgentConnectionTools: {
      /** @description What the server offers now, when it differs from the pinned tools. Absent when it does not. */
      offered?: components["schemas"]["AgentTool"][];
      /** @description The hash to send to approve the offered list. Absent when there is none. */
      offered_hash?: string;
      /** @description The tools the user approved */
      pinned: components["schemas"]["AgentTool"][];
    };
    /** @description Where to send the user to connect an account. */
    AgentConnectorConsent: {
      /** @description The provider's consent page. Valid for ten minutes, and once. Absent when the server needs no login. */
      authorization_url?: string;
      /** @description Set instead of a consent page when the server needs no login: the connection was made. */
      connection_id?: string;
    };
    /** @description A token that speaks for one end user. */
    AgentEndUserToken: {
      /**
       * Format: date-time
       * @description When it stops working.
       */
      expires_at: string;
      /** @description The bearer token. Never put it in a URL. */
      token: string;
    };
    /** @description Where to stream a session. */
    AgentEventStream: {
      /**
       * Format: date-time
       * @description When the grant stops opening streams. Five minutes out; ask again to reconnect.
       */
      expires_at: string;
      /** @description The `bsg_v1` session grant. Never put it in a URL. */
      grant: string;
      /** @description The session's event stream: GET it with the grant in the `x-beyond-grant` header. */
      url: string;
    };
    /** @description A session's committed messages, as the agent keeps them. */
    AgentMessages: {
      /** @description The id of the newest message: what to resume from. */
      leaf_id?: string;
      /** @description The messages, oldest first, each tagged with its `id` when the session tracks one. */
      messages: unknown[];
    };
    /** @description A message to an agent. */
    AgentPrompt: {
      /** @description Pictures the message is about (at most 8). */
      images?: components["schemas"]["AgentPromptImage"][];
      /** @description The message. */
      text: string;
    };
    AgentPromptImage: {
      /** @description The image, base64. */
      data: string;
      /**
       * @description The image's media type.
       * @enum {string}
       */
      media_type: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
    };
    /** @description One run (one accepted prompt) of a session. */
    AgentRun: {
      /** @description The client's prompt id, when it sent one */
      command_id?: string;
      /**
       * Format: date-time
       * @description When the run ended
       */
      ended_at?: string;
      /** @description Why a failed run failed */
      error?: string;
      /** @description The run ID */
      id: string;
      /**
       * Format: date-time
       * @description When the control plane last heard anything about the run. Silence is not death: the agent only reports progress when it changes.
       */
      last_seen_at: string;
      /** @description The model the run started on */
      model?: string;
      /** @description The latest progress sample while the run is in flight: steps, tool names, todos */
      progress?: unknown;
      /**
       * Format: date-time
       * @description When the progress sample was taken
       */
      progress_at?: string;
      /** @description The run ended in a refusal */
      refused: boolean;
      /**
       * Format: date-time
       * @description When the run started; absent if only later events have arrived
       */
      started_at?: string;
      /**
       * @description A run's state. `started` with no later terminal state is unknown, not failed: the agent may have been killed.
       * @enum {string}
       */
      state: "started" | "succeeded" | "failed" | "aborted";
      /**
       * Format: int32
       * @description Steps taken
       */
      steps: number;
      /** @description The closing summary, at most 4000 characters */
      summary?: string;
    };
    /** @description The run a message belongs to. */
    AgentRunRef: {
      /** @description The run ID. */
      run_id: string;
    };
    /** @description A session with its newest runs and its siblings. */
    AgentSessionDetail: {
      /** @description The newest runs, at most 100 */
      runs: components["schemas"]["AgentRun"][];
      session: components["schemas"]["AgentSessionSummary"];
      /** @description Sessions archived out of the same slot, at most 100 */
      siblings: components["schemas"]["AgentSessionSummary"][];
    };
    /** @description A session and the grant that opens it. */
    AgentSessionGrant: {
      /**
       * Format: date-time
       * @description When the grant stops opening anything. Five minutes out; call `grant` to resume.
       */
      expires_at: string;
      /** @description The `bsg_v1` session grant: send it as the `x-beyond-grant` header when connecting to the agent fleet. It carries the session's secrets (sealed to the fleet); treat it as a password until it expires. */
      grant: string;
      /** @description The fleet shard that holds the session's files */
      home_shard: string;
      /** @description The run the session's `prompt` started, when it was opened with one. */
      run_id?: string;
      /** @description The session ID, `<home_shard>.<opaque>` */
      session_id: string;
    };
    /** @description A search result. */
    AgentSessionHit: {
      /** @description The run whose summary matched; absent when the title matched */
      matched_run_id?: string;
      /**
       * Format: double
       * @description Relevance; only comparable within one result
       */
      rank: number;
      session: components["schemas"]["AgentSessionSummary"];
      /** @description The text that matched, as plain text */
      snippet: string;
    };
    AgentSessionSearchResult: {
      /** @description The best matches, ranked */
      data: components["schemas"]["AgentSessionHit"][];
    };
    /** @description One session in the catalog. */
    AgentSessionSummary: {
      /**
       * Format: date-time
       * @description The earliest time anything about the session was reported
       */
      created_at: string;
      /** @description The replica shard that owns the session's files */
      home_shard: string;
      /** @description The session ID */
      id: string;
      /**
       * Format: date-time
       * @description When the latest run last did anything; created_at until there is a run
       */
      last_run_at: string;
      /** @description The latest run */
      last_run_id?: string;
      /**
       * @description A run's state. `started` with no later terminal state is unknown, not failed: the agent may have been killed.
       * @enum {string}
       */
      last_state?: "started" | "succeeded" | "failed" | "aborted";
      /** @description For an archived conversation, the slot it was archived out of */
      parent_session_id?: string;
      /**
       * Format: int32
       * @description Runs ever recorded for the session, including pruned ones
       */
      run_count: number;
      /** @description The name the agent gave the session; absent until it has one */
      title?: string;
    };
    /** @description A deployed agent. */
    AgentSummary: {
      /**
       * Format: date-time
       * @description When the newest version was deployed
       */
      deployed_at: string;
      /** @description The agent's name */
      name: string;
      /** @description The newest version's SHA-256 */
      sha256: string;
    };
    /** @description A tool as the model reads it. */
    AgentTool: {
      /** @description In an offered list: the tool is new or differs from the pinned one */
      changed?: boolean;
      /** @description What the server says it does */
      description?: string;
      /** @description The tool's name */
      name: string;
    };
    /** @description One version of a deployed agent. */
    AgentVersion: {
      /** @description False when the call changed nothing: the version already was the newest. Set by deploy and rollback only. */
      changed?: boolean;
      /** @description Whether new sessions open with this version. Set when listing versions. */
      current?: boolean;
      /**
       * Format: date-time
       * @description When this version became the agent's newest
       */
      deployed_at: string;
      /**
       * Format: int64
       * @description How many sessions hold this version. Set when listing versions.
       */
      pins?: number;
      /** @description The SHA-256 of the version's tar, in hex: its name */
      sha256: string;
      /**
       * Format: int64
       * @description The tar's size in bytes
       */
      size: number;
    };
    /** @description Describes a app. */
    App: {
      /**
       * Format: date-time
       * @description The time the app was created
       */
      created_at: string;
      /** @description A short description of the app */
      description?: string;
      /** @description An icon for the app */
      icon?: string;
      /** @description The ID of the app */
      id: string;
      /** @description The name of the app */
      name: string;
      /** @description The ID of the tenant the app belongs to */
      tenant_id: string;
    };
    /** @description Describes a member of an tenant. */
    AppMember: {
      /** @description The account ID of the member */
      account_id: string;
      /** @description The app ID */
      app_id: string;
      /** @description The avatar of the member */
      avatar?: string;
      /**
       * Format: date-time
       * @description The time the member was created
       */
      created_at: string;
      /** @description The display name of the member */
      display_name: string;
      /** @description The ID of the membership */
      id: string;
      /** @description The name of the member */
      name: string;
      profile: components["schemas"]["TenantProfile"];
      /**
       * @description The role of a member within an app.
       * @enum {string}
       */
      role: "owner" | "contributor" | "viewer";
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      tenant_role?: "owner" | "admin" | "member";
    };
    /** @description Describes an authentication method. */
    AuthMethod: {
      /** @description The ID of the account that owns the auth method */
      account_id: string;
      /**
       * Format: date-time
       * @description The time the authentication method was created
       */
      created_at: string;
      /** @description The ID of the authentication method. */
      id: string;
      /** @description Whose account it is at the provider: the email of a Google account, the username of a GitHub one. Absent until its next sign-in if it was linked before names were kept. */
      name?: string;
      /**
       * @description The authentication method provider
       * @enum {string}
       */
      provider:
        | "one_time_password"
        | "passkey"
        | "authenticator"
        | "mfa"
        | "google"
        | "github"
        | "apple"
        | "other";
      /** @description The ID of the authentication method within the provider */
      provider_id: string;
    };
    /** @description Describes an authenticator app configuration. */
    Authenticator: {
      /**
       * Format: date-time
       * @description The time the authentication method was created
       */
      created_at: string;
      /** @description The ID of the authentication method. */
      id: string;
      /**
       * Format: date-time
       * @description The last time it finished a sign-in
       */
      last_used_at?: string;
    };
    /** @description Events like this, an agent doing that, in this project. */
    Automation: {
      /** @description The project the agent runs in */
      app_id: string;
      /** @description The install events arrive through */
      connection_id: string;
      /**
       * Format: date-time
       * @description When it was created
       */
      created_at: string;
      /** @description Whether it fires */
      enabled: boolean;
      /** @description The event types it subscribes to */
      event_types: string[];
      /** @description The CEL expression it applies, if any */
      filter?: string;
      /** @description The automation ID */
      id: string;
      /** @description What it is called */
      name: string;
      options?: components["schemas"]["AutomationOptions"];
      /** @description The preset it came from, if any */
      recipe?: string;
      /** @description Whether it refuses to run for an unidentified person */
      require_linked_actor?: boolean;
      /** @description The connector slug */
      source: string;
      /** @description The template for the note the agent receives */
      task: string;
      /** @description The tenant it belongs to */
      tenant_id: string;
      /**
       * Format: date-time
       * @description When it last changed
       */
      updated_at?: string;
    };
    /** @description What every agent this automation creates gets. */
    AutomationOptions: {
      /** @description Let the provider merge this automation's pull requests once everything they are waiting on has happened. Off by default. It changes when a merge happens, not whether: every required review, check and protection rule still has to pass first. */
      auto_merge?: boolean;
      /**
       * @description How auto-merge lands the change. Defaults to squash, which keeps a repository's history readable when the commits were written by an agent.
       * @enum {string}
       */
      auto_merge_method?: "merge" | "squash" | "rebase";
      /** @description Other repositories an agent started by a GitHub event may also reach, as owner/name. Omit for none: such an agent reaches only the repository the event came from, which is what you want unless a task spans repositories. It adds nothing to a run that was not started by a GitHub event, which already reaches every repository the installation can see. A name that cannot be found is ignored. */
      grant_repos?: string[];
      /** @description Provider scopes the agent may act with. Omit for none — most automations only need the note and a reply, and the platform does the replying. GitHub automations get contents and pull_requests by default, because an agent that cannot push cannot deliver. */
      grant_scopes?: string[];
      /**
       * Format: int64
       * @description Cap on how often this may spawn agents. Defaults to ten.
       */
      max_runs_per_hour?: number;
      /** @description Which model this automation's agents run on. A property of the work rather than of the message asking for it: an automation that triages failing CI wants a fast model every time. Omit for the platform default. */
      model?: string;
      /** @description Open pull requests ready for review rather than as drafts. Draft is the default: work opened by something nobody watched is work to be looked at, not work asserted to be finished, and a non-draft notifies every reviewer. */
      pull_request_ready?: boolean;
      /**
       * @description Defaults to on_success. Reporting a failure into a public thread is rarely what you wanted.
       * @enum {string}
       */
      reply?: "on_success" | "always" | "never";
      /** @description Send this automation's answers somewhere other than the conversation that asked. The provider's own channel identifier. Omit and the answer goes back where the question was asked, which is where the person asking is looking. */
      reply_channel?: string;
      /** @description Post what the agent set out to do, before it does it. Off by default — a one-line fix does not want a plan, and an automation that fires often would fill a channel with them. The agent keeps working either way; the Stop button covers 'no, not like that'. */
      share_plan?: boolean;
    };
    /** @description One firing: this event, through this automation, and what became of it. */
    AutomationRun: {
      /** @description The agent run it started, if it started one */
      agent_run_id?: string;
      /** @description The automation that fired */
      automation_id: string;
      /** @description The forked code path the work landed on */
      branch?: string;
      /**
       * Format: date-time
       * @description When it fired
       */
      created_at: string;
      /** @description The event that fired it */
      event_id: string;
      /** @description The firing ID */
      id: string;
      /** @description The running preview, if there is one */
      preview_url?: string;
      /** @description Why posting the result failed, if it did */
      reply_error?: string;
      /**
       * @description Whether the result reached the source
       * @enum {string}
       */
      reply_state: "none" | "pending" | "posted" | "failed";
      /**
       * @description self_authored: our own agent caused the event. depth_exceeded: the chain of agent-caused events ran too deep. rate_limited: the automation used its hourly budget. connection_inactive: the integration needs reconnecting.
       * @enum {string}
       */
      skip_reason?:
        | "self_authored"
        | "depth_exceeded"
        | "rate_limited"
        | "connection_inactive";
      /**
       * @description How the run ended
       * @enum {string}
       */
      status?: "pending" | "running" | "succeeded" | "failed" | "skipped";
      /** @description The agent's account of what it did */
      summary?: string;
    };
    /** @description Describes the address on a payment method. */
    BillingAddress: {
      /** @description The city */
      city: string;
      /** @description The country */
      country: string;
      /** @description The first line of the address */
      line1: string;
      /** @description The second line of the address */
      line2: string;
      /** @description The postal code */
      postal_code: string;
      /** @description The state */
      state: string;
    };
    /** @description Describes the billing details for a payment method. */
    BillingDetails: {
      address?: components["schemas"]["BillingAddress"];
      /** @description The email on the card */
      email: string;
      /** @description The name on the card */
      name: string;
      /** @description The phone number on the card */
      phone: string;
    };
    /** @description A Stripe Billing Portal session URL for self-service billing management. */
    BillingPortalSession: {
      /** @description Where Stripe will redirect after the session ends */
      return_url: string;
      /** @description One-time URL to open in a browser */
      url: string;
    };
    /** @description One priced breakdown group (a service, a volume, a hosted-agent session or an app) within a usage summary. */
    BillingUsageGroup: {
      /** @description ISO currency code (e.g. 'usd') */
      currency: string;
      /** @description Per-SKU line items for this scope */
      line_items: components["schemas"]["BillingUsageLineItem"][];
      /** @description The service, volume, session or app ID this group represents. A session's ID is its AI gateway credential's key id. */
      scope_id: string;
      /**
       * @description Dimension of this group: `service` and `volume` under `group_by=service`, `session` (a hosted-agent session's AI model usage) under `group_by=session`, `app` under `group_by=app`
       * @enum {string}
       */
      scope_type: "service" | "volume" | "session" | "app";
      /** @description Sum of line totals for this scope (decimal string) */
      subtotal: string;
    };
    /** @description One billable line item for a usage summary. */
    BillingUsageLineItem: {
      /** @description ISO currency code (e.g. 'usd') */
      currency: string;
      /** @description Quantity consumed (decimal string for precision) */
      quantity: string;
      /** @description Resource family (e.g. 'compute', 'storage', 'egress') */
      resource_type: string;
      /** @description Pricing SKU (e.g. 'vcpu_hours', 'memory_gb_hours', 'disk_gb_month', 'bandwidth', 'middleware_ops') */
      sku: string;
      /** @description Line total (quantity × unit_price; decimal string) */
      total: string;
      /** @description Unit the quantity is measured in (e.g. 'GB', '1000_ops') */
      unit: string;
      /** @description Price per unit (decimal string in currency) */
      unit_price: string;
    };
    /** @description Priced usage summary for a billing period. */
    BillingUsageSummary: {
      /**
       * @description Present as metered for sandbox estimates. Absence means committed usage.
       * @enum {string}
       */
      basis?: "metered";
      /** @description ISO currency code (e.g. 'usd') */
      currency: string;
      /** @description Per-scope breakdown when `group_by` was set. Omitted otherwise. */
      groups?: components["schemas"]["BillingUsageGroup"][];
      /** @description Per-SKU line items for this tenant or the selected sandbox */
      line_items: components["schemas"]["BillingUsageLineItem"][];
      /**
       * Format: date-time
       * @description Window end (exclusive)
       */
      period_end: string;
      /**
       * Format: date-time
       * @description Window start (inclusive)
       */
      period_start: string;
      /** @description The requested sandbox for metered estimates. Omitted for committed charges. */
      sandbox_id?: string;
      /** @description Sum of line totals (decimal string) */
      subtotal: string;
      /** @description The tenant this summary applies to */
      tenant_id: string;
    };
    /** @description One numbered version of a template. */
    Build: {
      /** @description The app the build belongs to */
      app_id: string;
      /** @description True for a build Auto-rebuild made. */
      automatic: boolean;
      /**
       * Format: date-time
       * @description When the build finished. Absent while it runs, and for a failed capture, which records no time.
       */
      completed_at?: string;
      /**
       * Format: date-time
       * @description When the build was asked for
       */
      created_at: string;
      /**
       * @description Why the build failed. Present only when `status` is `failed`.
       * @enum {string}
       */
      error_code?:
        | "builder_failed"
        | "sandbox_limit"
        | "builder_refused"
        | "checkout_failed"
        | "setup_failed"
        | "setup_timeout"
        | "capture_failed";
      /** @description The failure in words. Present only when `status` is `failed`. */
      error_message?: string;
      /**
       * Format: int32
       * @description The exit code of the setup commands.
       */
      exit_code?: number;
      /** @description The build ID */
      id: string;
      /**
       * @description What the snapshot holds. Present once there is a snapshot.
       * @enum {string}
       */
      mode?: "filesystem" | "memory";
      /** @description The note given when the build was made. */
      note?: string;
      /**
       * Format: int32
       * @description The build number. Never reused within a template.
       */
      number: number;
      /** @description The end of the build's output, at most 64 KiB. Only on a single read, by a caller who may create snapshots. */
      output?: string;
      /** @description True when `output` is only the end. Present with `output`. */
      output_truncated?: boolean;
      repo?: components["schemas"]["BuildRepo"];
      /** @description The sandbox a saved build was captured from. Absent once that sandbox is deleted. */
      sandbox_id?: string;
      /** @description The setup commands. Only on a single read, by a caller who may create snapshots. */
      setup?: string;
      /** @description The build's snapshot, once there is one. Create a sandbox from it. */
      snapshot_id?: string;
      /**
       * @description What the build was made from: the name of the request field that made it. A repository with setup commands is `repo`. `sandbox` is a saved sandbox. A plain string: `sandbox.source`, which is an object, is another thing.
       * @enum {string}
       */
      source: "repo" | "setup" | "sandbox";
      /**
       * @description `building` while the builder runs, `capturing` while its snapshot is taken, `ready` when sandboxes can start from it, `failed` when it did not finish.
       * @enum {string}
       */
      status: "building" | "capturing" | "ready" | "failed";
      /** @description The tags on this build, ordered by name. */
      tags: components["schemas"]["SnapshotTagAssignment"][];
      /** @description The template's name. */
      template: string;
      /** @description The template ID */
      template_id: string;
    };
    /** @description The repository a build was made from. */
    BuildRepo: {
      /** @description The first line of the commit's message. */
      commit_title?: string;
      /** @description The connection the repository was read with */
      connection_id?: string;
      /** @description The branch or tag that was asked for. */
      ref?: string;
      /** @description The commit that was built. Present once it is checked out. */
      sha?: string;
      /** @description The repository URL. */
      url: string;
    };
    /** @description The repository to build. Supply the URL alone to select the unique workspace connection you can link that can read it. */
    BuildRepoInput: {
      /** @description The workspace GitHub connection to read it with. */
      connection_id?: string;
      /** @description A branch, a tag or a commit sha. Defaults to the repository's default branch. */
      ref?: string;
      /** @description Check out exactly this commit, whatever `ref` has moved to. `ref` is still recorded as asked, so a retry of a failed build builds what it built. */
      sha?: string;
      /** @description The repository's `https` URL, `https://<host>/<owner>/<name>`. */
      url: string;
    };
    /** @description Describes the card details for a payment method. */
    Card: {
      /**
       * @description The card brand
       * @enum {string}
       */
      brand:
        | "amex"
        | "diners"
        | "discover"
        | "eftpos_au"
        | "jcb"
        | "mastercard"
        | "unionpay"
        | "visa"
        | "unknown";
      /** @description The country */
      country: string;
      /**
       * Format: int64
       * @description The expiration month
       */
      exp_month: number;
      /**
       * Format: int64
       * @description The expiration year
       */
      exp_year: number;
      /** @description The fingerprint */
      fingerprint: string;
      /**
       * @description The funding type
       * @enum {string}
       */
      funding: "credit" | "debit" | "prepaid" | "unknown";
      /** @description The last 4 digits of the card */
      last4: string;
      three_d_secure_usage?: components["schemas"]["ThreeDSecureUsage"];
    };
    /** @description A rule of your policy over the MCP catalog. */
    CatalogRuleRecord: {
      /**
       * Format: date-time
       * @description When the rule was first set
       */
      created_at?: string;
      /**
       * @description allow or deny
       * @enum {string}
       */
      effect: "allow" | "deny";
      /**
       * @description namespace or name
       * @enum {string}
       */
      kind: "namespace" | "name";
      /** @description A registry namespace or a registry name */
      selector: string;
    };
    /** @description One bot speaking for one agent. */
    Channel: {
      /** @description The agent that answers */
      agent: string;
      /** @description Where and from whom the bot answers; absent for anywhere */
      allow?: unknown;
      bot: components["schemas"]["ChannelBot"];
      /**
       * Format: date-time
       * @description When it was connected
       */
      created_at: string;
      /** @description The channel ID */
      id: string;
      /** @description What to do next, by name: `invite_url` to open, `webhook_url` to paste */
      setup?: {
        [key: string]: string;
      };
      /**
       * @description connecting: saved, not yet connected or heard from. live: connected, or a verified delivery arrived. needs_attention: see status_detail. revoked: the medium revoked the install.
       * @enum {string}
       */
      status: "connecting" | "live" | "needs_attention" | "revoked";
      /** @description In plain words, what to do about needs_attention */
      status_detail?: string;
      /** @description The medium */
      type: string;
    };
    ChannelBot: {
      /** @description The bot's id on the medium */
      id: string;
      /** @description Its display name */
      name: string;
    };
    CheckAuthzResult: {
      /** @description Whether the check succeeded */
      ok: boolean;
    };
    CheckFlagResult: {
      /** @description Cost in US dollars to increase limit by 1 (absent if not increasable) */
      bypass_cost?: string;
      /** @description Plan value before tenant overrides */
      default: number | boolean | string;
      /** @description The registered feature flag */
      name: string;
      /** @description Whether the org can use this feature. For sandbox and snapshot limits this means a nonzero entitlement, regardless of current usage. For notification settings, an empty value or none means disabled. */
      ok: boolean;
      /**
       * Format: int64
       * @description Remaining capacity for app, member and invitation limits
       */
      remaining?: number;
      /**
       * Format: int64
       * @description Current usage for metered sandbox or snapshot quotas only. Snapshot storage is rounded down to whole GiB. Admission uses exact bytes.
       */
      used?: number;
      /** @description Effective value for this tenant */
      value: number | boolean | string;
    };
    /** @description What a customer registers in their cloud so a session may assume a role: Beyond's issuer as an identity provider, and a trust policy naming the apps that may. The same shape for every cloud. */
    CloudTrust: {
      /** @description The client id (AWS) or audience to register it with */
      audience: string;
      /** @description The trust policy, ready to paste */
      document: unknown;
      /** @description The identity provider to register: your tenant's issuer */
      issuer: string;
      /** @description What to know about the policy */
      note: string;
      /** @description The federated principal the policy names */
      principal: string;
      /** @description The sub values the policy trusts, one per linked app (app:* when none is linked) */
      subjects: string[];
    };
    /** @description An organization, team or personal account at a code host. */
    CodeHostNamespace: {
      /** @description The provider's own id for it */
      external_id: string;
      /** @description Varies within a provider: a self-hosted instance, or an org carried in a subdomain. */
      host: string;
      /** @description The platform's namespace id */
      id: string;
      /**
       * @description What kind of account it is
       * @enum {string}
       */
      kind: "organization" | "user" | "bot";
      /** @description Display name */
      name: string;
      /** @description The code host slug */
      provider: string;
      /** @description Its name at the provider */
      slug: string;
      /**
       * Format: date-time
       * @description When the install was suspended, if it is
       */
      suspended_at?: string;
    };
    /** @description A code host this deployment has configured. */
    CodeHostProvider: {
      /**
       * @description How an install is authenticated
       * @enum {string}
       */
      auth: "app_installation" | "token" | "oauth2";
      /** @description False for a host with no catalog, where a repository is named directly. */
      can_list_repos: boolean;
      /** @description Whether deploy state is reported back to the host */
      can_report_deploys: boolean;
      /** @description Whether a push can trigger a deploy */
      can_report_pushes: boolean;
      /** @description Where it lives */
      default_host: string;
      /** @description Whether its app is installed at the provider */
      has_installations: boolean;
      /**
       * @description numeric for GitHub, prefixed for Cursor Origin, opaque when nothing may be assumed.
       * @enum {string}
       */
      ids: "numeric" | "prefixed" | "opaque";
      /** @description Human label */
      name: string;
      /** @description Stable identifier used in URLs */
      slug: string;
    };
    /** @description A repository the authenticated user can deploy. */
    CodeHostRepo: {
      /** @description Its default branch */
      default_branch?: string;
      /** @description A string, because not every provider numbers repositories. */
      external_id: string;
      /** @description namespace/name */
      full_name: string;
      /** @description The instance it lives at */
      host: string;
      /** @description Pass this as source_repo_id when creating a git-backed service. */
      id: string;
      /** @description Repository name */
      name: string;
      /** @description The platform's id for its namespace */
      namespace_id: string;
      /** @description Whether it is private */
      private: boolean;
      /** @description The code host slug */
      provider: string;
    };
    CodeHostSyncResult: {
      /**
       * @description Sync status
       * @enum {string}
       */
      status: "queued";
    };
    /** @description One tenant's install of one connector — the credential and the event subscription together. */
    Connection: {
      /** @description Projects allowed to use it */
      app_ids?: string[];
      /** @description The connector slug */
      connector: string;
      /**
       * Format: date-time
       * @description When it was installed
       */
      created_at: string;
      /** @description What the user will recognize */
      display_name: string;
      /** @description The provider's id for the installed-into entity */
      external_id?: string;
      /** @description The connection ID */
      id: string;
      /** @description What it is authorized to do */
      scopes?: string[];
      /**
       * @description Whether the credential still works
       * @enum {string}
       */
      status: "active" | "needs_reauth" | "revoked";
      /** @description The tenant it belongs to */
      tenant_id: string;
    };
    /** @description An installed connection and its linked projects and sandboxes. */
    ConnectionWithLinks: {
      /** @description Projects allowed to use it */
      app_ids?: string[];
      /** @description The connector slug */
      connector: string;
      /**
       * Format: date-time
       * @description When it was installed
       */
      created_at: string;
      /** @description What the user will recognize */
      display_name: string;
      /** @description The provider's id for the installed-into entity */
      external_id?: string;
      /** @description The connection ID */
      id: string;
      /** @description Linked live sandboxes in ascending ID order. Empty when no sandbox is linked. A link does not guarantee credentials are available. */
      sandbox_ids: string[];
      /** @description What it is authorized to do */
      scopes?: string[];
      /**
       * @description Whether the credential still works
       * @enum {string}
       */
      status: "active" | "needs_reauth" | "revoked";
      /** @description The tenant it belongs to */
      tenant_id: string;
    };
    /** @description A connector manifest and its identity. */
    ConnectorRecord: {
      /**
       * Format: int64
       * @description How many connections pin this version. Only set when listing versions.
       */
      connections?: number;
      /**
       * Format: date-time
       * @description When this version was first registered. Only set when listing versions.
       */
      created_at?: string;
      /** @description Whether it is the version new connections are made under */
      current: boolean;
      /** @description The SHA-256 of the manifest's canonical form, in hex: its name */
      hash: string;
      /** @description The manifest */
      manifest: unknown;
      /** @description Whether it is the platform's. Those are read-only. */
      platform: boolean;
      /** @description The connector slug */
      slug: string;
    };
    CreateOneTimePasswordPayload: {
      /** @description The email address of the account */
      email: string;
      fingerprint: components["schemas"]["Fingerprint"];
    };
    CreateTenantPayload: {
      /** @description The name of the org */
      name: string;
    };
    CreatedVolume: {
      /** @description The app the volume is in. Only that app's sandboxes can mount it. */
      app_id: string;
      /**
       * Format: date-time
       * @description The time the volume was created
       */
      created_at: string;
      /** @description The ID of the volume */
      id: string;
      /** @description Whether a sandbox has the volume, in any state until its delete has finished. List sandboxes with `volume_id` to see which. */
      in_use: boolean;
      /** @description The volume's name. Absent on a copy a fork made that nobody has named: it is deleted with its sandbox. */
      name?: string;
      /** @enum {string} */
      outcome: "created" | "existing";
      /** @description Whether many sandboxes can mount the volume at once. Otherwise one at a time. */
      shared: boolean;
      /**
       * Format: int64
       * @description What the volume has in storage, as last measured while mounted. New writes count once they are uploaded: when the sandbox pauses, forks or is deleted, or sooner when there are many. 0 before the first measurement. Deleting files does not lower it yet.
       */
      size_bytes: number;
      /** @description The volume this one was copied from by a fork. Absent when it was not, or when that volume is gone. */
      source_volume_id?: string;
    };
    /** @description Describes a payment intent for adding credits. */
    CreditPaymentIntent: {
      /** @description The amount in USD. */
      amount: string;
      /** @description The client secret for completing the payment. */
      client_secret: string;
      /** @description The Stripe PaymentIntent ID. */
      payment_intent_id: string;
    };
    /** @description Describes a credit transaction. */
    CreditTransaction: {
      /** @description The transaction amount (positive for credits, negative for debits). */
      amount: string;
      /** @description The balance after this transaction. */
      balance_after: string;
      /**
       * Format: date-time
       * @description When the transaction was created.
       */
      created_at: string;
      /** @description A description of the transaction. */
      description?: string;
      /** @description The transaction ID. */
      id: string;
      /**
       * @description The type of transaction.
       * @enum {string}
       */
      transaction_type:
        | "purchase"
        | "usage"
        | "refund"
        | "adjustment"
        | "bonus";
    };
    /** @description Describes a tenant's credit balance. */
    Credits: {
      /** @description The current credit balance in USD. */
      balance: string;
      /** @description Stored credit limit in USD. It does not authorize overdrafts or cap spending. */
      credit_limit: string;
      /**
       * Format: date-time
       * @description When the balance was last updated.
       */
      updated_at: string;
    };
    /** @description The current API key with tenant information */
    CurrentAPIKey: {
      /**
       * Format: date-time
       * @description The API key creation time
       */
      created_at: string;
      /** @description The API key ID */
      id: string;
      /**
       * Format: date-time
       * @description The last time the API key was used
       */
      last_used_at?: string;
      /** @description The API key name */
      name: string;
      tenant: components["schemas"]["CurrentAPIKeyTenant"];
    };
    /** @description Tenant information for the current API key */
    CurrentAPIKeyTenant: {
      /** @description The tenant display name */
      display_name?: string;
      /** @description The tenant ID */
      id: string;
      /** @description The tenant name */
      name: string;
    };
    DeleteAppPayload: {
      /** @description The app ID or name to delete */
      app_id: string;
    };
    /** @description A deployment. */
    Deployment: {
      /** @description App ID */
      app_id: string;
      /**
       * Format: date-time
       * @description Completed timestamp
       */
      completed_at?: string;
      /**
       * Format: date-time
       * @description Created timestamp
       */
      created_at: string;
      /** @description Error message if failed */
      error_message?: string;
      /** @description Deployment ID */
      id: string;
      /**
       * @description Deployment status (aligned with orchestrator state machine).
       * @enum {string}
       */
      status:
        | "pending"
        | "creating"
        | "healthy"
        | "swapping"
        | "draining"
        | "cleaning"
        | "rollback"
        | "complete"
        | "partial"
        | "superseded"
        | "cancelled"
        | "failed";
      /**
       * Format: date-time
       * @description Updated timestamp
       */
      updated_at: string;
    };
    /** @description Instance in a deployment (view on service_instance table). */
    DeploymentInstance: {
      /**
       * Format: int64
       * @description Generation number
       */
      generation: number;
      /** @description Instance ID */
      instance_id: string;
      /** @description Private IP address */
      private_ip?: string;
      /** @description Region */
      region: string;
      /** @description Service ID */
      service_id: string;
      /** @description Raw service_instance_status value from service_instance table */
      status: string;
    };
    /** @description Deployment with Instance details. */
    DeploymentWithInstances: {
      /** @description App ID */
      app_id: string;
      /**
       * Format: date-time
       * @description Completed timestamp
       */
      completed_at?: string;
      /**
       * Format: date-time
       * @description Created timestamp
       */
      created_at: string;
      /** @description Error message if failed */
      error_message?: string;
      /** @description Deployment ID */
      id: string;
      /** @description Instances in this deployment */
      instances: components["schemas"]["DeploymentInstance"][];
      /**
       * @description Deployment status (aligned with orchestrator state machine).
       * @enum {string}
       */
      status:
        | "pending"
        | "creating"
        | "healthy"
        | "swapping"
        | "draining"
        | "cleaning"
        | "rollback"
        | "complete"
        | "partial"
        | "superseded"
        | "cancelled"
        | "failed";
      /**
       * Format: date-time
       * @description Updated timestamp
       */
      updated_at: string;
    };
    /** @description A process detected by the guest agent's workload scanner. */
    DetectedProcess: {
      /** @description Process executable name */
      exe_name: string;
      /** @description HTTP-serving ports */
      http_ports: number[];
      /** @description Whether this process manages persistent state */
      is_stateful: boolean;
      /** @description Engine name (e.g. postgres, redis, node, express) */
      kind_engine?: string;
      /**
       * @description Process type
       * @enum {string}
       */
      kind_type:
        | "web_server"
        | "database"
        | "message_broker"
        | "cache"
        | "queue"
        | "unknown";
      /** @description All TCP ports this process listens on */
      listening_ports: number[];
    };
    /** @description Describes a custom domain. */
    Domain: {
      /**
       * Format: date-time
       * @description The time the domain was created
       */
      created_at: string;
      /** @description DNS records to configure for this domain */
      dns_records: components["schemas"]["DomainDNSRecord"][];
      /** @description Error message if the domain is in a failed state */
      error_message?: string;
      /** @description The domain hostname */
      hostname: string;
      /** @description The ID of the domain */
      id: string;
      /** @description Whether this is a wildcard domain */
      is_wildcard: boolean;
      /** @description The ID of the service this domain routes traffic to */
      service_id?: string;
      /**
       * @description The status of a custom domain.
       * @enum {string}
       */
      status:
        | "pending_verification"
        | "verified"
        | "pending_cert"
        | "active"
        | "dns_warning"
        | "suspended"
        | "failed";
      /** @description The ID of the tenant the domain belongs to */
      tenant_id: string;
      /**
       * Format: date-time
       * @description The time the domain was verified
       */
      verified_at?: string;
    };
    /** @description A DNS record to configure for domain verification or ACME challenges. */
    DomainDNSRecord: {
      /** @description The DNS record name */
      name: string;
      /**
       * @description The DNS record type
       * @enum {string}
       */
      type: "TXT" | "CNAME";
      /** @description The DNS record value */
      value: string;
    };
    /** @description Describes an email address. */
    EmailAddress: {
      /** @description The ID of the account that owns the email address */
      account_id: string;
      /**
       * Format: date-time
       * @description The time the email address was created
       */
      created_at: string;
      /**
       * Format: email
       * @description The email address
       */
      email: string;
      /** @description The ID of the email address */
      id: string;
      /**
       * Format: date-time
       * @description The time the email address was verified
       */
      verified_at?: string;
    };
    /** @description Describes an email address verification response. */
    EmailAddressVerification: {
      /**
       * Format: date-time
       * @description The time the email address was created
       */
      created_at: string;
      /**
       * Format: date-time
       * @description The time the email address verification code expires
       */
      expires_at: string;
      /** @description The ID of the email address */
      id: string;
    };
    /** @description One change to an environment variable, one refusal to use a secret, or the uses of one. Names and hosts only: never a value, a sealed blob or a stand-in. */
    EnvEvent: {
      /**
       * @description What happened.
       * @enum {string}
       */
      action: "set" | "rotate" | "delete" | "refused" | "used";
      /** @description Who made the change: an account or an API key. Absent for a refusal and for a change the platform made. */
      actor_id?: string;
      /** @description The hosts a secret may go to. Present on set and rotate. */
      allowed_hosts?: string[];
      /**
       * Format: date-time
       * @description When it happened (for a refusal, when it first happened).
       */
      at: string;
      /**
       * Format: int64
       * @description How many times the same refusal or use happened. Present on a refusal and on a use.
       */
      count?: number;
      /**
       * Format: date-time
       * @description Present on a refusal and on a use.
       */
      first_at?: string;
      /**
       * Format: int64
       * @description The variable's generation after the change. Absent for a delete and a refusal.
       */
      generation?: number;
      /** @description The env group, when the event is on a group's variable. */
      group_id?: string;
      /** @description The host the sandbox tried to send a secret to, or sent it to. Present on a refusal and on a use. */
      host?: string;
      /** @description The event's id. Newest first. */
      id: string;
      /** @description The variable's name. */
      key: string;
      /**
       * Format: date-time
       * @description Present on a refusal and on a use.
       */
      last_at?: string;
      /**
       * @description Why a secret was refused. Present on a refusal.
       * @enum {string}
       */
      reason?:
        | "host_not_allowed"
        | "unknown_secret"
        | "generation_rollback"
        | "authority_mismatch"
        | "private_address"
        | "scope_mismatch"
        | "expired";
      /** @description Whether the variable is a secret. Present on set and rotate. */
      secret?: boolean;
      /** @description The sandbox, when the event is on a sandbox's variable. */
      service_id?: string;
      /** @description The agent session, when the event is on a session's variable. */
      session_id?: string;
    };
    /** @description Failure describes an API error. */
    EnvFailure: {
      /** @description Only on generation_conflict with a successor in 1..9223372036854775806. Seal the value again at this generation before retrying. */
      cause?: {
        /** @description Exact decimal generation, preserved as a string beyond 53 bits. */
        next_generation: string;
      };
      /** @description The code of the error */
      code: string;
      /** @description The message of the error */
      message: string;
      /** @description Where a person clears the refusal, for proof_required, two_factor_required and company_sign_in_required */
      url?: string;
    };
    /** @description A shared environment-variable group, referenced from service env via ${{ groups.NAME.KEY }}. */
    EnvGroup: {
      /** @description The app this group belongs to */
      app_id: string;
      /** @description The group ID */
      id: string;
      /** @description The group name */
      name: string;
    };
    /** @description A shared environment-variable group and its variables. */
    EnvGroupDetail: {
      /** @description The app this group belongs to */
      app_id: string;
      /** @description The group ID */
      id: string;
      /** @description The group name */
      name: string;
      /** @description The group's variables by name; values are never returned */
      vars: {
        [key: string]: components["schemas"]["EnvVarMeta"];
      };
    };
    /** @description What the API shows of an environment variable: never its value. */
    EnvVarMeta: {
      /** @description Where a secret is used */
      allowed_hosts?: string[];
      /** @description groups.NAME.KEY when the entry uses a group's variable whole */
      from?: string;
      /**
       * Format: int64
       * @description The stored generation; seal the next one
       */
      generation: number;
      /** @description Secrets only: also swapped in URL paths and queries */
      in_url?: boolean;
      /** @description The references a setting names */
      refs?: string[];
      /** @description true: the secret was deleted and has no value. Only name, secret and generation are shown; seal a new value at generation + 1. */
      revoked?: boolean;
      /** @description false: a setting the workload reads */
      secret: boolean;
      /**
       * Format: date-time
       * @description When the value was last set
       */
      updated_at?: string;
    };
    /** @description Environment variables for a service. */
    EnvVarsResult: {
      /** @description The environment variables by name. Values are never returned: they are sealed to the node key and only the deployment's nodes can open them. */
      vars: {
        [key: string]: components["schemas"]["EnvVarMeta"];
      };
      /** @description What the write succeeded with that you should see, such as a secret that can now be used at more hosts than before. */
      warnings?: components["schemas"]["EnvWarning"][];
    };
    /** @description Something an env write succeeded with that the caller should see. */
    EnvWarning: {
      /** @description What happened */
      code: string;
      /** @description The variable */
      key: string;
      /** @description In words */
      message: string;
    };
    /** @description Something that happened in a connected service, normalized. */
    Event: {
      actor?: components["schemas"]["EventActor"];
      /** @description The human text: the comment, the description, the message */
      body?: string;
      /** @description The install it arrived through */
      connection_id?: string;
      /**
       * Format: date-time
       * @description When Beyond received it
       */
      created_at: string;
      /**
       * Format: int64
       * @description How many agent runs deep the chain that caused this is
       */
      depth?: number;
      /** @description The provider's own delivery id */
      external_id?: string;
      /** @description The event ID */
      id: string;
      /** @description Tags on the subject */
      labels?: string[];
      /**
       * Format: date-time
       * @description When the provider says it happened
       */
      occurred_at: string;
      /** @description The provider's original payload — what a filter addresses as event.raw */
      raw?: unknown;
      repo?: components["schemas"]["EventRepo"];
      /** @description The connector slug */
      source: string;
      subject?: components["schemas"]["EventSubject"];
      /** @description The tenant it belongs to */
      tenant_id: string;
      /** @description The normalized event type */
      type: string;
    };
    EventActor: {
      /** @description Their avatar */
      avatar_url?: string;
      /** @description Their human-readable name */
      display_name?: string;
      /** @description The provider's id for them */
      external_id?: string;
      /** @description Their login or mention name */
      handle?: string;
      /** @description Whether the provider reports them as a bot */
      is_bot?: boolean;
    };
    EventRepo: {
      /** @description The provider's repository id */
      external_id?: string;
      /** @description owner/name */
      full_name?: string;
      /** @description The branch it concerns */
      ref?: string;
      /** @description The commit it concerns */
      sha?: string;
    };
    EventSubject: {
      /** @description The provider's id for it */
      id?: string;
      /**
       * @description What sort of thing it is
       * @enum {string}
       */
      kind?:
        | "issue"
        | "pull_request"
        | "comment"
        | "message"
        | "check"
        | "commit"
        | "document"
        | "alert"
        | "unknown";
      /** @description A one-line description */
      title?: string;
      /** @description Where a human would go to look at it */
      url?: string;
    };
    /** @description Failure describes an API error. */
    Failure: {
      /** @description The cause of the error */
      cause?: unknown;
      /**
       * @description The code of the error
       * @enum {string}
       */
      code:
        | "bad_input"
        | "forbidden"
        | "unauthenticated"
        | "unauthorized"
        | "not_implemented"
        | "internal"
        | "not_found"
        | "conflict"
        | "timeout"
        | "rate"
        | "unavailable"
        | "proof_required"
        | "two_factor_required"
        | "company_sign_in_required";
      /** @description The message of the error */
      message: string;
      /** @description Where a person clears the refusal, for proof_required, two_factor_required and company_sign_in_required */
      url?: string;
    };
    /** @description Fingerprint describes a device fingerprint. */
    Fingerprint: {
      /**
       * Format: json
       * @description The components of the fingerprint
       */
      components: string;
      /**
       * Format: float
       * @description The confidence of the fingerprint
       */
      confidence: number;
      /** @description The version of the fingerprint */
      version: string;
      /** @description The visitor ID of the device */
      visitor_id: string;
    };
    /** @description A fork: the snapshot it made and the sandboxes it started from it. */
    ForkResult: {
      /** @description The children, `created` until each is running, each as POST /v1/sandboxes returns it. */
      sandboxes: components["schemas"]["SandboxDetail"][];
      /** @description The copy of the source the children start from. A snapshot like any other (billed, counted, read at GET /v1/snapshots/{id}), but not in the list; it is deleted when its last child is. */
      snapshot_id: string;
    };
    /** @description Full details of a fraud review case. */
    FraudReviewCase: {
      /**
       * Format: date-time
       * @description When the case will be auto-approved (if applicable).
       */
      auto_approve_at?: string;
      /**
       * Format: date-time
       * @description When the case was created.
       */
      created_at: string;
      /** @description The fraud score (0-100). */
      fraud_score: string;
      fraud_signals: components["schemas"]["FraudSignals"];
      /** @description The case ID. */
      id: string;
      /** @description The associated payment method ID. */
      payment_method_id?: string;
      /** @description The reviewer's note. */
      review_note?: string;
      /**
       * Format: date-time
       * @description When the case was reviewed.
       */
      reviewed_at?: string;
      /** @description The account ID of the reviewer. */
      reviewed_by?: string;
      /**
       * @description The current status.
       * @enum {string}
       */
      status:
        | "pending_auto_approve"
        | "pending_manual_review"
        | "approved"
        | "rejected"
        | "auto_approved";
      /** @description The tenant display name. */
      tenant_display_name?: string;
      /** @description The tenant ID. */
      tenant_id: string;
      /** @description The tenant name. */
      tenant_name: string;
      /**
       * Format: date-time
       * @description When the case was last updated.
       */
      updated_at: string;
    };
    /** @description Summary of a fraud review case for list views. */
    FraudReviewCaseSummary: {
      /**
       * Format: date-time
       * @description When the case will be auto-approved (if applicable).
       */
      auto_approve_at?: string;
      /**
       * Format: date-time
       * @description When the case was created.
       */
      created_at: string;
      /** @description The fraud score (0-100). */
      fraud_score: string;
      /** @description The case ID. */
      id: string;
      /**
       * @description The current status.
       * @enum {string}
       */
      status:
        | "pending_auto_approve"
        | "pending_manual_review"
        | "approved"
        | "rejected"
        | "auto_approved";
      /** @description The tenant display name. */
      tenant_display_name?: string;
      /** @description The tenant ID. */
      tenant_id: string;
      /** @description The tenant name. */
      tenant_name: string;
      /**
       * Format: date-time
       * @description When the case was last updated.
       */
      updated_at: string;
    };
    /** @description Fraud signals used to compute the fraud score. */
    FraudSignals: {
      /** @description The country of the payment card. */
      card_country?: string;
      /** @description Whether there's a mismatch between card and IP country. */
      country_mismatch?: boolean;
      /**
       * @description The reputation of the email domain.
       * @enum {string}
       */
      email_domain_reputation?: "disposable" | "free" | "corporate" | "unknown";
      /** @description Whether the email has been verified. */
      email_verified?: boolean;
      /** @description The computed fraud score (0-100). */
      fraud_score: string;
      /**
       * Format: int64
       * @description Age of the GitHub account in days.
       */
      github_account_age_days?: number;
      /** @description The GitHub user ID. */
      github_user_id?: string;
      /** @description The country of the IP address at signup. */
      ip_country?: string;
      /** @description The Stripe Radar fraud score. */
      stripe_radar_score?: string;
    };
    Identity: {
      /** @description The Beyond account behind the handle */
      account_id: string;
      /** @description The install this handle belongs to */
      connection_id: string;
      /** @description The provider's stable id for the person */
      external_user_id: string;
      /** @description What they are called at the provider, for display */
      handle?: string;
    };
    /** @description How to finish installing. Exactly one of authorize_url or connection is set. */
    InstallIntegrationResult: {
      /** @description Redirect the user here to authorize the integration */
      authorize_url?: string;
      connection?: components["schemas"]["Connection"];
      /** @description The URL to paste into the sending service */
      endpoint_url?: string;
      /** @description For a private_key_jwt client: the public key to register at your authorization server. Shown whenever Beyond makes a key; the private key never leaves. */
      public_jwk?: unknown;
      /** @description The shared secret to send with each delivery. Shown once and never again. */
      secret?: string;
      /** @description The header to send the secret in */
      secret_header?: string;
      trust?: components["schemas"]["CloudTrust"];
    };
    /** @description A lifecycle event observed by the runtime. The pair (instance_id, id) identifies one event. */
    InstanceEvent: {
      /**
       * Format: uuid
       * @description The event ID.
       */
      id: string;
      /** @description The instance that reported the event. */
      instance_id: string;
      /**
       * @description Where the event was observed.
       * @enum {string}
       */
      source: "runtime";
      /**
       * @description The confirmed state after the event. If absent, the event does not establish a new state.
       * @enum {string}
       */
      status?:
        | "creating"
        | "starting"
        | "running"
        | "degraded"
        | "draining"
        | "paused"
        | "sleeping"
        | "stopped"
        | "stopping"
        | "restarting"
        | "failed"
        | "destroying"
        | "deleted";
      /**
       * Format: date-time
       * @description When the event occurred, in UTC.
       */
      timestamp: string;
      /**
       * @description What happened.
       * @enum {string}
       */
      type:
        | "create"
        | "delete"
        | "sleep"
        | "stop"
        | "restart"
        | "start"
        | "wake"
        | "state_changed";
    };
    InstanceEventPage: {
      /** @description An array of results. */
      data: components["schemas"]["InstanceEvent"][];
      /** @description Whether there are more results available. */
      has_more: boolean;
      /** @description The cursor for the next page of results as a base64 encoded string. */
      next_page?: string;
    };
    /** @description A connector: a third-party service Beyond can receive events from and act back through. */
    Integration: {
      /**
       * @description How its credential is obtained
       * @enum {string}
       */
      auth: "app_installation" | "oauth" | "static" | "none";
      /** @description Whether it uses an OAuth-style handshake. When false, installing mints a signed URL instead. */
      can_install: boolean;
      /** @description Whether agents can obtain credentials to call it directly: whether its connector names hosts */
      can_mint_token: boolean;
      /** @description Whether the triggering message gets a run-state reaction */
      can_react: boolean;
      /** @description Whether an agent's result can be posted back to the source */
      can_reply: boolean;
      /** @description This tenant's existing installs of it */
      connections?: components["schemas"]["Connection"][];
      /** @description One sentence on what connecting it gets you */
      description?: string;
      /** @description What it can emit */
      event_types?: components["schemas"]["IntegrationEventType"][];
      /** @description Human label */
      name: string;
      /** @description Ready-made automations, so nobody has to start from a blank filter */
      recipes?: components["schemas"]["IntegrationRecipe"][];
      /** @description Stable identifier, used in URLs and on every event it produces */
      slug: string;
    };
    IntegrationEventType: {
      /** @description What it means */
      description?: string;
      /** @description Human label */
      name: string;
      /** @description The normalized event type */
      type: string;
    };
    /** @description A preset automation: the events, filter and task that express one common intent. */
    IntegrationRecipe: {
      /** @description When to reach for it */
      description?: string;
      /** @description The event types it subscribes to */
      event_types: string[];
      /** @description The CEL expression it applies, if any */
      filter?: string;
      /** @description Human label */
      name: string;
      /** @description Stable identifier */
      slug: string;
      /** @description The task template it renders */
      task: string;
    };
    /** @description Describes an invitee to an org. */
    Invitee: {
      /**
       * Format: email
       * @description The email of the invitee
       */
      email: string;
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
    };
    /** @description Describes an invoice. */
    Invoice: {
      /**
       * Format: int64
       * @description The amount due
       */
      amount_due: number;
      /**
       * Format: int64
       * @description The amount paid
       */
      amount_paid: number;
      /**
       * Format: int64
       * @description The amount remaining
       */
      amount_remaining: number;
      /**
       * Format: int64
       * @description The number of attempts
       */
      attempt_count: number;
      /** @description Whether the invoice has been attempted */
      attempted: boolean;
      /**
       * Format: date-time
       * @description The created timestamp
       */
      created: string;
      /** @description The currency */
      currency: string;
      /**
       * Format: date-time
       * @description The due date timestamp
       */
      due_date: string;
      /** @description The invoice ID */
      id: string;
      /** @description The invoice PDF URL */
      invoice_pdf: string;
      /** @description Whether the invoice has been paid */
      paid: boolean;
      /**
       * Format: date-time
       * @description The period end timestamp
       */
      period_end: string;
      /**
       * Format: date-time
       * @description The period start timestamp
       */
      period_start: string;
      /**
       * Format: int64
       * @description The total amount after discounts and taxes
       */
      total: number;
    };
    /** @description A refused policy push on wake or an operation the API accepted (202) that the sandbox then refused or never carried out, or whose refused attempt is still being retried: its message then starts with "Retrying" and the operation has not failed yet. */
    LastFailure: {
      /**
       * Format: date-time
       * @description When the failure was recorded, RFC 3339 UTC.
       */
      at: string;
      /** @description Why, in a sentence. Never carries a node or instance id. */
      message: string;
      /**
       * @description The operation that did not take effect. `outbound_push` means the sandbox refused the stored outbound policy on wake and direct traffic remains blocked until a supported policy is applied.
       * @enum {string}
       */
      operation:
        | "pause"
        | "resume"
        | "restart"
        | "resize"
        | "delete"
        | "stop"
        | "outbound_push";
    };
    /** @description A lifecycle command execution record. */
    LifecycleExecution: {
      /** @description The command that was executed */
      command?: string;
      /**
       * Format: date-time
       * @description When the execution completed
       */
      completed_at?: string;
      /**
       * Format: int64
       * @description Exit code (0 = success)
       */
      exit_code?: number;
      /** @description Unique execution ID */
      id: string;
      /**
       * @description Which lifecycle phase
       * @enum {string}
       */
      phase: "setup" | "build" | "dev" | "start";
      /** @description The service ID */
      service_id: string;
      /**
       * Format: date-time
       * @description When the execution started
       */
      started_at: string;
      /**
       * @description Execution status
       * @enum {string}
       */
      status: "pending" | "running" | "success" | "failed";
      /**
       * @description What triggered this execution
       * @enum {string}
       */
      trigger: "create" | "deploy" | "manual";
    };
    /** @description Log aggregation response. Inspired by Honeycomb's query specification: calculations (what to compute) × breakdowns (how to group), with the log query language for filtering and aligned-array series for charting. */
    LogAggResult: {
      /**
       * Format: int64
       * @description Bucket size in seconds (echoed or auto-computed from the window)
       */
      granularity: number;
      /**
       * Format: date-time
       * @description Window end (echoed from request)
       */
      period_end: string;
      /**
       * Format: date-time
       * @description Window start (echoed from request)
       */
      period_start: string;
      /** @description One series per (calculation × breakdown group) combination, ordered by calculation then group. */
      series: components["schemas"]["LogAggSeries"][];
      /** @description Bucket start times, ascending. All series values align to this grid. */
      timestamps: string[];
    };
    /** @description One time-aligned series for a single (calculation × breakdown group) pair. */
    LogAggSeries: {
      calculation: components["schemas"]["LogCalculation"];
      /** @description Breakdown dimension values (field → value). Empty map when no breakdowns were requested. */
      group: {
        [key: string]: string;
      };
      /**
       * Format: double
       * @description Window-wide aggregate. Omitted for quantile ops (not meaningfully summable across buckets).
       */
      total?: number;
      /** @description One value per timestamp in the top-level timestamps array. 0 means no data for that bucket. */
      values: number[];
    };
    /** @description A single aggregation calculation. op=count requires no field; all others require field. */
    LogCalculation: {
      /** @description Field to aggregate over. A column (job, run, stream, level, message) or a JSON field of the line. */
      field?: string;
      /**
       * @description Aggregation operation. count requires no field. All others require field.
       * @enum {string}
       */
      op:
        | "count"
        | "count_distinct"
        | "sum"
        | "avg"
        | "max"
        | "min"
        | "p50"
        | "p75"
        | "p90"
        | "p95"
        | "p99"
        | "p999";
    };
    /** @description A single log event from service_event. */
    LogLine: {
      /** @description Execution ID (populated for lifecycle logs) */
      execution_id?: string;
      /** @description JSON-encoded user fields */
      fields?: string;
      /**
       * Format: int64
       * @description Unique log line ID
       */
      id: number;
      /**
       * @description Log level; empty for a sandbox line that says none
       * @enum {string}
       */
      level: "" | "trace" | "debug" | "info" | "warn" | "error" | "fatal";
      /** @description The log message */
      message: string;
      /** @description Public service ID. Reuse as service_id or, for a sandbox, sandbox_id on log search. An unassigned app log can report 0, which does not identify a service. */
      service_id: string;
      /**
       * @description Output stream (populated for lifecycle logs)
       * @enum {string}
       */
      stream?: "" | "stdout" | "stderr";
      /** @description The log subsystem (e.g. 'service.lifecycle', 'service.app', 'edge.request') */
      target: string;
      /**
       * Format: date-time
       * @description When this line was emitted
       */
      timestamp: string;
    };
    /** @description A page of log events. */
    LogSearchResult: {
      /** @description True when an explicit start was moved to the retention cutoff. */
      clamped: boolean;
      /** @description An array of results. */
      data: components["schemas"]["LogLine"][];
      /** @description Whether there are more results available. */
      has_more: boolean;
      /** @description The cursor for the next page of results as a base64 encoded string. */
      next_page?: string;
      /**
       * Format: date-time
       * @description Earliest available log time (UTC).
       */
      retention: string;
    };
    /** @description A remote MCP server from a public registry. */
    McpServer: {
      /** @description The SHA-256 of the manifest's canonical form, in hex. Absent when unmapped. */
      hash?: string;
      /** @description The connector manifest. Absent when unmapped. */
      manifest?: unknown;
      /** @description The registry's name for it, e.g. io.github.acme/weather */
      name: string;
      /** @description Why it is not listed: a code. Absent when listed. */
      reason?: string;
      /**
       * @description The registry's own status: active or deprecated
       * @enum {string}
       */
      registry_status: "active" | "deprecated" | "deleted";
      /** @description The connector slug. Absent when unmapped. */
      slug?: string;
      /**
       * @description listed, quarantined or unmapped
       * @enum {string}
       */
      state: "listed" | "quarantined" | "unmapped";
      /** @description Whether the name's domain is the server's: the publisher plausibly runs it. An unverified server is installable only by a tenant that names it. */
      verified: boolean;
    };
    /** @description Describes the viewer. */
    Me: {
      /**
       * Format: date-time
       * @description The time the viewer was created
       */
      created_at: string;
      /** @description Whether the user has any GitHub App installations (requires GitHub OAuth to be linked) */
      github_app_installed?: boolean;
      /** @description The account ID of the viewer */
      id: string;
      personal_tenant: components["schemas"]["Tenant"];
      primary_email_address?: components["schemas"]["EmailAddress"];
      /** @description The tenants the viewer is a member of */
      tenant_memberships: components["schemas"]["TenantMembership"][];
      /** @description Whether the viewer has two-factor authentication on. A tenant with `two_factor_required` is closed to them while it is false. */
      two_factor: boolean;
    };
    /** @description One service's contribution to a metric's series. */
    MetricPerService: {
      /** @description The service ID */
      service_id: string;
      /**
       * Format: double
       * @description Window-wide total for this service. Present only for observed sum or max series.
       */
      total?: number;
      /** @description One value per timestamp. A null means no observation. A measured zero is 0. */
      values: (number | null)[];
    };
    /** @description Time-aligned values for a single metric over the shared timestamp grid. */
    MetricSeries: {
      /**
       * @description How values are aggregated within a bucket. 'sum' and 'max' have window-wide totals. 'avg', 'last' and 'quantile' omit total.
       * @enum {string}
       */
      aggregation: "sum" | "max" | "quantile" | "avg" | "last";
      /** @description Metric identifier (e.g. 'req_count', 'edge_egress_bytes') */
      name: string;
      /** @description Per-service breakdown when group_by=service */
      per_service?: components["schemas"]["MetricPerService"][];
      /**
       * Format: double
       * @description Window-wide total. Present only for observed sum or max series.
       */
      total?: number;
      /**
       * @description Physical unit of a metric's values.
       * @enum {string}
       */
      unit:
        | "count"
        | "bytes"
        | "microseconds"
        | "hours"
        | "gb_hours"
        | "ratio"
        | "seconds";
      /** @description One value per timestamp. A null means no observation. A measured zero is 0. */
      values: (number | null)[];
    };
    /** @description Metrics query response. */
    MetricsResult: {
      /** @description True when the requested start was moved to the retention cutoff. */
      clamped: boolean;
      /**
       * Format: int64
       * @description Bucket size in seconds (echoed or auto-computed)
       */
      granularity: number;
      /** @description Requested metrics, in the order they were requested (or catalog order when names was omitted) */
      metrics: components["schemas"]["MetricSeries"][];
      /**
       * Format: date-time
       * @description Window end (echoed from request)
       */
      period_end: string;
      /**
       * Format: date-time
       * @description Effective window start after applying retention
       */
      period_start: string;
      /**
       * Format: date-time
       * @description Earliest available source bucket for all requested metrics (UTC).
       */
      retention: string;
      /** @description Every UTC bucket intersecting the effective window, aligned to the Unix epoch, sorted ascending. A partial first bucket spanning the retention boundary is labeled with the cutoff. Every metric's `values` array aligns with this list. */
      timestamps: string[];
    };
    /** @description The public key to seal environment variables to. Only the deployment's nodes hold the private key. */
    NodeKey: {
      /**
       * @description Whose key it is: node (a Beyond sandbox's, opened by a node) or front (a Docker or E2B session's, opened by the exec front)
       * @enum {string}
       */
      holder?: "node" | "front";
      /** @description Id of the key: hex of the first 8 bytes of SHA-256(public_key). Put it in sealed.kid. */
      key_id: string;
      /** @description The X25519 public key, base64 of the raw 32 bytes */
      public_key: string;
      /** @description The caller's tenant id: what a value is sealed to, whichever key is served */
      tenant_id?: string;
    };
    /** @description OAuth 2.0 Device Authorization Response per RFC 8628 Section 3.2 */
    OAuthDeviceAuthorizationResponse: {
      /** @description The device verification code */
      device_code: string;
      /**
       * Format: int64
       * @description The lifetime in seconds of the device_code and user_code
       */
      expires_in: number;
      /**
       * Format: int64
       * @description The minimum polling interval in seconds
       */
      interval: number;
      /** @description The end-user verification code */
      user_code: string;
      /** @description The end-user verification URI */
      verification_uri: string;
      /** @description The verification URI with user_code included for QR codes */
      verification_uri_complete?: string;
    };
    /** @description OAuth 2.0 Dynamic Client Registration error response per RFC 7591 Section 3.2.2 */
    OAuthRegistrationError: {
      /**
       * @description Error code
       * @enum {string}
       */
      error_code: "invalid_redirect_uri" | "invalid_client_metadata";
      /** @description Human-readable error description */
      error_description?: string;
    };
    /** @description OAuth 2.0 token endpoint error response per RFC 6749 Section 5.2 and RFC 8628 Section 3.5 */
    OAuthTokenError: {
      /**
       * @description Error code
       * @enum {string}
       */
      error_code:
        | "invalid_request"
        | "invalid_client"
        | "invalid_grant"
        | "unauthorized_client"
        | "unsupported_grant_type"
        | "invalid_scope"
        | "invalid_target"
        | "authorization_pending"
        | "slow_down"
        | "access_denied"
        | "expired_token";
      /** @description Human-readable error description */
      error_description?: string;
    };
    /** @description Describes a one-time password. */
    OneTimePassword: {
      /**
       * Format: date-time
       * @description The time the one-time password was created
       */
      expires_at: string;
      /** @description The ID of the one-time password */
      id: string;
    };
    /** @description A credential name and its configured destinations. This entry contains no secret value and gives no assurance that a request will succeed. */
    OutboundBrokered: {
      /** @description The linked connection ID for a plain sandbox. Omitted for secrets and hosted session grants. */
      connection_id?: string;
      /** @description Host patterns from the secret or the connection catalog, such as `api.example.com` or `*.example.com`. */
      hosts: string[];
      /** @description The secret's name, or the connection's display name with its connector slug as fallback. */
      name: string;
      /**
       * @description `secret` or `connection`.
       * @enum {string}
       */
      source: "secret" | "connection";
    };
    /** @description Which addresses off the private network a workload may send to. `deny_all` and `allow_list` block DNS through the platform. A resolver you list by address is reachable like any listed address. On E2B, the sandbox can still read its own instance metadata at 169.254.169.254; nothing else is reachable. */
    OutboundPolicy: {
      /** @description With `allow_list`: up to 100 IPv4 or IPv6 addresses or CIDRs. Private, loopback, link-local, metadata and overlay ranges can't be listed. Names aren't supported yet. Empty with every other mode. */
      allow?: string[];
      /**
       * @description `allow_all` (the default), `deny_all` (no direct network at all, DNS included), or `allow_list` (only the addresses in `allow`).
       * @enum {string}
       */
      mode: "allow_all" | "deny_all" | "allow_list";
    };
    /** @description Configured direct traffic policy. Check `pending` for policy confirmation and `wake_pending` for retained instances awaiting a node. Neither proves end-to-end connectivity. Credential destinations are listed separately under `brokered`. */
    OutboundState: {
      /** @description The addresses and CIDRs of an `allow_list`, as you set them. Empty otherwise. */
      allow: string[];
      /** @description Secret names with allowed hosts and connections granted to a hosted session. For a plain sandbox, linked AWS roles include their signing hosts. GitHub appears only while the active source link authorizes the selected repository. See `repo` for the original clone source. A link describes configured access and does not confirm a token was issued. A credential can reach its configured hosts independently of direct traffic policy. An entry does not open those hosts for direct traffic. Create, get, update and fork can include this field. It is omitted on list, when empty or when the inventory cannot be read. */
      brokered?: components["schemas"]["OutboundBrokered"][];
      /**
       * @description `allow_all`, `deny_all` or `allow_list`.
       * @enum {string}
       */
      mode: "allow_all" | "deny_all" | "allow_list";
      /** @description True while the stored policy generation awaits confirmation for placed instances. A retained instance with no node does not delay confirmation. */
      pending: boolean;
      /** @description True when at least one retained instance has no node. On wake, direct traffic stays blocked until its policy is applied. False means all retained instances have a node or there are none. Placement can finish before the policy push does. Omitted on list and when placement is unavailable. */
      wake_pending?: boolean;
    };
    PageMeta: {
      /** @description Whether there are more results available. */
      has_more: boolean;
      /** @description The cursor for the next page of results as a base64 encoded string. */
      next_page?: string;
    };
    /** @description A passkey or security key that finishes sign-ins. */
    Passkey: {
      /**
       * Format: date-time
       * @description The time it was added
       */
      created_at: string;
      /** @description The ID of the passkey */
      id: string;
      /**
       * Format: date-time
       * @description The last time it finished a sign-in
       */
      last_used_at?: string;
      /** @description What its owner calls it */
      name: string;
    };
    /** @description Why Beyond paused the sandbox. */
    PauseReason: {
      /**
       * @description `spending_limit`: the workspace reached the spending limit you set. `workspace_hold`: the workspace is on hold. `bad_address`: the sandbox tried to connect to an address on a public list of addresses used by criminals.
       * @enum {string}
       */
      code: "spending_limit" | "workspace_hold" | "bad_address";
      /** @description What happened and what to do, in sentences. For `bad_address` it names the address. */
      message: string;
    };
    /** @description Describes a payment method. */
    PaymentMethod: {
      billing_details: components["schemas"]["BillingDetails"];
      card: components["schemas"]["Card"];
      /** @description Whether this is the default payment method */
      default: boolean;
      /** @description The payment method ID */
      id: string;
    };
    Permission: {
      /** @description What holding it allows */
      description: string;
      /** @description The permissions a key with this one also holds */
      implies: string[];
      /** @description The permission's name, as POST /v1/api-keys takes it */
      name: string;
    };
    PermissionList: {
      /** @description The permissions, in the list's order */
      data: components["schemas"]["Permission"][];
    };
    /** @description A short-lived credential for the third-party service itself. */
    ProviderToken: {
      /** @description Treat it as a password. */
      access_token: string;
      /**
       * Format: date-time
       * @description When it stops working
       */
      expires_at: string;
      /** @description What it can do */
      scopes?: string[];
      /** @description How to present it */
      token_type: string;
    };
    /** @description Describes an invite to join an org. */
    PublicTenantMemberInvite: {
      /**
       * Format: date-time
       * @description The time the invite was created
       */
      created_at: string;
      /** @description The email of the invitee */
      email?: string;
      /**
       * Format: date-time
       * @description The time the invite expires
       */
      expires_at: string;
      /** @description The ID of the invite */
      id: string;
      invited_by?: components["schemas"]["TenantMemberInvitedBy"];
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
      tenant: components["schemas"]["Tenant"];
    };
    /** @description Message sent from client to server over WebSocket. */
    RealtimeClientMessage: {
      /** @description Client-provided ID for request/response correlation */
      id?: string;
      /** @description Type-specific payload (see RealtimeSubscribePayload, RealtimeUnsubscribePayload) */
      payload?: unknown;
      /**
       * @description Message type
       * @enum {string}
       */
      type: "subscribe" | "unsubscribe" | "ping";
    };
    /** @description Payload for error messages. Sent as the payload field of RealtimeServerMessage when type is 'error'. */
    RealtimeErrorPayload: {
      /**
       * @description Error code
       * @enum {string}
       */
      code:
        | "bad_request"
        | "unauthorized"
        | "forbidden"
        | "not_found"
        | "internal_error"
        | "rate_limited"
        | "invalid_state";
      /** @description Human-readable error message */
      message: string;
    };
    /** @description Payload for event messages. Sent as the payload field of RealtimeServerMessage when type is 'event'. */
    RealtimeEventPayload: {
      /** @description Event data */
      data: unknown;
      /** @description Topic the event occurred on */
      topic: string;
    };
    /** @description Message sent from server to client over WebSocket. */
    RealtimeServerMessage: {
      /** @description Message ID (echoes client request ID for sub_result and error) */
      id?: string;
      /** @description Type-specific payload (see RealtimeSubResultPayload, RealtimeEventPayload, RealtimeErrorPayload) */
      payload?: unknown;
      /**
       * @description Message type
       * @enum {string}
       */
      type: "sub_result" | "event" | "pong" | "error";
    };
    /** @description Payload for sub_result messages. Sent as the payload field of RealtimeServerMessage after subscribe/unsubscribe, and unasked when a stream is dropped. */
    RealtimeSubResultPayload: {
      /**
       * @description The action that was performed
       * @enum {string}
       */
      action: "subscribe" | "unsubscribe" | "revoked";
      /** @description `topic: why` for each topic refused. A dropped topic has one only when a rule of its workspace closed it (two-factor authentication or company sign-in): the failure code, what to do and the link */
      errors?: string[];
      /** @description Topics that were subscribed, unsubscribed or dropped */
      topics?: string[];
    };
    /** @description Payload for subscribe messages. Sent as the payload field of RealtimeClientMessage when type is 'subscribe'. */
    RealtimeSubscribePayload: {
      /** @description Topics to subscribe to as {resource_type}.{event}.{resource_id} (e.g., 'service.status.abc123'); the viewer must be able to get the resource. Clients cannot publish */
      topics: string[];
    };
    /** @description Payload for unsubscribe messages. Sent as the payload field of RealtimeClientMessage when type is 'unsubscribe'. */
    RealtimeUnsubscribePayload: {
      /** @description Topics to unsubscribe from */
      topics: string[];
    };
    /** @description SSH certificate issuance response. */
    SSHCertificateResult: {
      /** @description The SSH certificate in OpenSSH format */
      certificate: string;
      /** @description The service namespace this certificate is valid for */
      principal: string;
      /**
       * Format: date-time
       * @description Certificate expiration time (RFC3339)
       */
      valid_until: string;
    };
    /** @description An ephemeral sandbox VM. */
    Sandbox: {
      /** @description Present and true when a pause, resume or restart missed its confirmation deadline. The action can still complete. Resize delivery failures appear in `last_failure`. */
      action_timed_out?: boolean;
      /** @description The ID of the app the sandbox belongs to */
      app_id: string;
      /**
       * Format: date-time
       * @description The time the sandbox was created
       */
      created_at: string;
      /** @description Why the sandbox failed, in a sentence. Present only when `status` is `failed`. */
      error_message?: string;
      /**
       * Format: date-time
       * @description Lifetime deadline in RFC 3339 UTC, including fractional seconds when present. Deletion is asynchronous and can begin at this time even during activity. Absent without a lifetime limit. Read-only. Set the lifetime with `ttl_seconds`.
       */
      expires_at?: string;
      /** @description Published ports in order. The first serves the sandbox URL. Absent when none are published. */
      http_ports?: number[];
      /** @description The ID of the sandbox */
      id: string;
      /**
       * Format: int32
       * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration.
       */
      idle_ttl_seconds: number | null;
      /** @description The sandbox's labels */
      labels: {
        [key: string]: string;
      };
      last_failure?: components["schemas"]["LastFailure"];
      /**
       * Format: int32
       * @description Memory in MiB the sandbox is configured with.
       */
      memory_mb?: number;
      /** @description The name of the sandbox */
      name: string;
      outbound?: components["schemas"]["OutboundState"];
      pause_reason?: components["schemas"]["PauseReason"];
      /**
       * @description Accepted action awaiting confirmation. Pause and resume report paused while pending. Restart retains active or degraded status. A pending `resize` awaits the node configuration write. Check `resources_pending` separately for the boot.
       * @enum {string}
       */
      pending_action?: "pause" | "resume" | "restart" | "resize";
      /** @description Whether this sandbox shares its app's private network. Set at creation and unavailable to PATCH. Omitted without an active revision. The public_traffic setting independently controls authentication for incoming requests. */
      private_networking?: boolean;
      /** @description Whether anyone can reach the sandbox's ports without its traffic access token. */
      public_traffic?: boolean;
      /** @description The region the sandbox was created in. Its disk, snapshots, forks and volumes are there, and it never moves. */
      region: string;
      repo?: components["schemas"]["SandboxRepo"];
      /** @description True until a boot confirms the changed size. Node configuration alone does not clear it. After delivery, restart the sandbox to apply the size. A resume or wake can retain the old size. */
      resources_pending: boolean;
      source?: components["schemas"]["SandboxSource"];
      /**
       * @description The status of a service.
       * @enum {string}
       */
      status:
        | "created"
        | "active"
        | "degraded"
        | "inactive"
        | "failed"
        | "paused"
        | "stopping"
        | "draining"
        | "deleting"
        | "deleted";
      /** @description The ID of the tenant the sandbox belongs to */
      tenant_id: string;
      /**
       * Format: int32
       * @description Virtual CPUs the sandbox is configured with. A running sandbox may still have its old size: see `resources_pending`.
       */
      vcpus?: number;
      /**
       * Format: int64
       * @description Rises by one each time the sandbox changes, whoever changed it. A response with one sandbox also carries it as `ETag: "<version>"`. Send that value in `If-Match` to change or delete the sandbox only if it has not changed since you read it.
       */
      version: number;
    };
    SandboxActivity: {
      /**
       * Format: date-time
       * @description Creation time plus the idle window, or null when idle deletion is off. Cleanup may consider the sandbox after this time.
       */
      eligible_at: string | null;
      /**
       * Format: int64
       * @description Whole seconds since observed_at, or null if the meter is absent or ahead of the server clock.
       */
      freshness_seconds: number | null;
      /**
       * Format: int32
       * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration.
       */
      idle_ttl_seconds: number | null;
      /**
       * Format: date-time
       * @description Newest UTC meter hour with an increase in running time or bytes over one year of retained counters. Null (JSON null) without retained growth. An epoch reset alone does not count. A first positive reading in a series counts from zero, so an older baseline lost to retention may place earlier use in the first retained hour. Legacy usage can affect state without a growth timestamp.
       */
      last_active_at: string | null;
      /**
       * Format: date-time
       * @description Start of the newest observed meter hour in UTC, or null without an observation.
       */
      observed_at: string | null;
      /**
       * Format: int64
       * @description A reading older than this threshold is stale.
       */
      stale_after_seconds: number;
      /**
       * @description Activity during the idle window, or the past seven days with idle deletion off, subject to meter freshness.
       * @enum {string}
       */
      state: "active" | "idle" | "unknown";
    };
    /** @description Failure describes an API error. */
    SandboxCreateForbidden: {
      /** @description The cause of the error */
      cause?: unknown;
      /** @description The code of the error */
      code: string;
      /**
       * @description Present with max and used only for a live sandbox plan_limit refusal.
       * @enum {string}
       */
      limit?: "max_live_sandboxes";
      /**
       * Format: int64
       * @description Live sandbox cap at admission
       */
      max?: number;
      /** @description The message of the error */
      message: string;
      /** @description Where a person clears the refusal, for proof_required, two_factor_required and company_sign_in_required */
      url?: string;
      /**
       * Format: int64
       * @description Live sandbox count at admission
       */
      used?: number;
    };
    /** @description A sandbox with the URLs it is reached at. */
    SandboxDetail: {
      /** @description Present and true when a pause, resume or restart missed its confirmation deadline. The action can still complete. Resize delivery failures appear in `last_failure`. */
      action_timed_out?: boolean;
      /** @description The ID of the app the sandbox belongs to */
      app_id: string;
      /**
       * Format: date-time
       * @description The time the sandbox was created
       */
      created_at: string;
      /** @description Why the sandbox failed, in a sentence. Present only when `status` is `failed`. */
      error_message?: string;
      /** @description The sandbox's exec endpoint. Mint a token (POST exec-token) and send it as `Authorization: Bearer <token>`. Absent when the deployment has no edge domain. */
      exec_url?: string;
      /**
       * Format: date-time
       * @description Lifetime deadline in RFC 3339 UTC, including fractional seconds when present. Deletion is asynchronous and can begin at this time even during activity. Absent without a lifetime limit. Read-only. Set the lifetime with `ttl_seconds`.
       */
      expires_at?: string;
      /** @description Published ports in order. The first serves the sandbox URL. Absent when none are published. */
      http_ports?: number[];
      /** @description The ID of the sandbox */
      id: string;
      /**
       * Format: int32
       * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration.
       */
      idle_ttl_seconds: number | null;
      /** @description The sandbox's labels */
      labels: {
        [key: string]: string;
      };
      last_failure?: components["schemas"]["LastFailure"];
      /**
       * Format: int32
       * @description Memory in MiB the sandbox is configured with.
       */
      memory_mb?: number;
      /** @description The name of the sandbox */
      name: string;
      outbound?: components["schemas"]["OutboundState"];
      pause_reason?: components["schemas"]["PauseReason"];
      /**
       * @description Accepted action awaiting confirmation. Pause and resume report paused while pending. Restart retains active or degraded status. A pending `resize` awaits the node configuration write. Check `resources_pending` separately for the boot.
       * @enum {string}
       */
      pending_action?: "pause" | "resume" | "restart" | "resize";
      /** @description HTTPS URLs for the additional ports in `http_ports`, keyed by decimal port number. Private URLs accept a traffic access token or a browser link issued for that URL. Absent when there are no additional ports or the deployment has no edge domain. */
      port_urls?: {
        [key: string]: string;
      };
      /** @description URL for the first HTTP port. Absent when the preview is off or the deployment has no edge domain. */
      preview_url?: string;
      /** @description Whether this sandbox shares its app's private network. Set at creation and unavailable to PATCH. Omitted without an active revision. The public_traffic setting independently controls authentication for incoming requests. */
      private_networking?: boolean;
      /** @description Whether anyone can reach the sandbox's ports without its traffic access token. */
      public_traffic?: boolean;
      /** @description The region the sandbox was created in. Its disk, snapshots, forks and volumes are there, and it never moves. */
      region: string;
      repo?: components["schemas"]["SandboxRepo"];
      /** @description True until a boot confirms the changed size. Node configuration alone does not clear it. After delivery, restart the sandbox to apply the size. A resume or wake can retain the old size. */
      resources_pending: boolean;
      source?: components["schemas"]["SandboxSource"];
      /**
       * @description The status of a service.
       * @enum {string}
       */
      status:
        | "created"
        | "active"
        | "degraded"
        | "inactive"
        | "failed"
        | "paused"
        | "stopping"
        | "draining"
        | "deleting"
        | "deleted";
      /** @description The ID of the tenant the sandbox belongs to */
      tenant_id: string;
      /** @description Only present for a private sandbox when traffic signing is configured, and only for a caller who holds `ssh.connect` on it (the permission that mints preview links and exec tokens): a read-only member sees the sandbox without it. Omitted while draining or deleting. Send this token in the `Beyond-Traffic-Access-Token` header to reach its ports. Treat it as a password. It has no expiry. Access ends when the sandbox routes are withdrawn. */
      traffic_access_token?: string;
      /**
       * Format: int32
       * @description Virtual CPUs the sandbox is configured with. A running sandbox may still have its old size: see `resources_pending`.
       */
      vcpus?: number;
      /**
       * Format: int64
       * @description Rises by one each time the sandbox changes, whoever changed it. A response with one sandbox also carries it as `ETag: "<version>"`. Send that value in `If-Match` to change or delete the sandbox only if it has not changed since you read it.
       */
      version: number;
      /** @description The volumes the sandbox mounts. Empty when it has none. Absent only when they could not be read: get the sandbox again. */
      volumes?: components["schemas"]["SandboxVolume"][];
    };
    /** @description A credential for a sandbox's exec endpoint. */
    SandboxExecToken: {
      /** @description The sandbox's exec endpoint. POST commands here with `Authorization: Bearer <token>`. */
      exec_url: string;
      /**
       * Format: date-time
       * @description The signed expiration deadline, in whole UTC seconds. At or after this time the token is invalid. Revocation or sandbox deletion can end access earlier.
       */
      expires_at: string;
      /** @description Bearer token bound to this sandbox. Treat it as a password. It grants permission to run commands as root. */
      token: string;
    };
    /** @description Failure describes an API error. */
    SandboxFailure: {
      /** @description The cause of the error */
      cause?: unknown;
      /** @description The code of the error */
      code: string;
      /** @description The message of the error */
      message: string;
      /** @description Where a person clears the refusal, for proof_required, two_factor_required and company_sign_in_required */
      url?: string;
    };
    SandboxPreviewToken: {
      /**
       * Format: date-time
       * @description Signed deadline. Absent when neither the sandbox nor the caller sets a time limit.
       */
      expires_at?: string;
      /** @description Private browser link. Treat it as a temporary password. */
      url: string;
    };
    /** @description The GitHub repository selected for clone at creation. `connection_id` identifies the connection used for this repository. It contains no token and grants no general network access. A repository can appear here even when its connection is absent from `outbound.brokered`. */
    SandboxRepo: {
      /** @description The workspace GitHub connection used for this checkout. */
      connection_id: string;
      /** @description Where the clone is made: an absolute path outside `/proc`, `/sys`, `/dev` and `/run`. Defaults to `/workspace/<name>`. A path that already holds a clone is left as it is. */
      path?: string;
      /** @description A branch, a tag or a full 40-character commit sha to check out. Defaults to the repository's default branch. A sha or a tag leaves HEAD detached. */
      ref?: string;
      /** @description The repository's `https` URL, `https://<host>/<owner>/<name>` (a trailing `.git` is dropped). The host must be the connection's own host: github.com, or your GitHub Enterprise Server. */
      url: string;
    };
    /** @description Supply the GitHub URL alone to select the unique active workspace connection you can link that can read this repository. For multiple matches, retry with the chosen connection_id. */
    SandboxRepoInput: {
      /** @description The workspace GitHub connection used for this checkout. */
      connection_id?: string;
      /** @description Where the clone is made: an absolute path outside `/proc`, `/sys`, `/dev` and `/run`. Defaults to `/workspace/<name>`. A path that already holds a clone is left as it is. */
      path?: string;
      /** @description A branch, a tag or a full 40-character commit sha to check out. Defaults to the repository's default branch. A sha or a tag leaves HEAD detached. */
      ref?: string;
      /** @description The repository's `https` URL, `https://<host>/<owner>/<name>` (a trailing `.git` is dropped). The host must be the connection's own host: github.com, or your GitHub Enterprise Server. */
      url: string;
    };
    /** @description Where a sandbox's disk came from. */
    SandboxSource: {
      /**
       * @description What the sandbox was restored from: `memory` (its processes were resumed) or `filesystem` (the snapshot's files only: the snapshot holds no memory, its memory was lost, or it was revoked). Absent in the create response, which returns before the sandbox boots, and until it has.
       * @enum {string}
       */
      restored?: "filesystem" | "memory";
      /** @description The snapshot the sandbox was created from. */
      snapshot_id: string;
    };
    /** @description A volume a sandbox mounts. */
    SandboxVolume: {
      /** @description The volume's name. Absent on a copy a fork made that nobody has named. */
      name?: string;
      /** @description Where it is mounted */
      path: string;
      /** @description The volume's ID */
      volume_id: string;
    };
    /** @description A volume to mount, by exactly one of `name` and `volume_id`. */
    SandboxVolumeInput: {
      /** @description The app's volume of this name, made if there is none. */
      name?: string;
      /** @description Where to mount it: an absolute path, not `/` and not under /proc, /sys, /dev or /run. No two volumes at one path or one inside another. */
      path: string;
      /** @description A volume that exists, in the sandbox's app. 404 otherwise: an ID never makes one. */
      volume_id?: string;
    };
    /** @description An HPKE-sealed value (RFC 9180; DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, ChaCha20-Poly1305). See GET /v1/node-key. */
    SealedBlob: {
      /** @description Base64 ciphertext and tag */
      ct: string;
      /** @description Base64 encapsulated key */
      enc: string;
      /** @description Id of the node key it was sealed to */
      kid: string;
      /**
       * Format: int64
       * @description Envelope version
       * @enum {integer}
       */
      v: 1;
    };
    /** @description An environment variable, sealed by the client. A secret (the default) is never visible to the workload: the node uses it only on connections to allowed_hosts. A setting (secret: false) is the value the workload reads. The API never holds a key that opens it. */
    SealedEnvVar: {
      /** @description The only hosts a secret is ever used on: 1 to 16 of host or *.domain. Required for a secret; not for a setting. */
      allowed_hosts?: string[];
      /** @description Use a group's variable whole: groups.NAME.KEY. Takes no other field. */
      from?: string;
      /**
       * Format: int64
       * @description The generation sealed: 1 for a new variable, the stored one + 1 to change it. 409 generation_conflict otherwise.
       */
      generation?: number;
      /** @description Secrets only: the node also swaps the value in URL paths and queries of requests to allowed_hosts (never bodies), for keys that live in a URL (Telegram bot tokens, Google ?key=, webhook URLs). Sealed in the AAD. */
      in_url?: boolean;
      /** @description Id of the node key it was sealed to; must equal sealed.kid */
      key_id?: string;
      /** @description The references a setting names, canonical, sorted and unique: self.KEY, services.NAME.KEY, groups.NAME.KEY. Only for settings. */
      refs?: string[];
      sealed?: components["schemas"]["SealedBlob"];
      /** @description false makes it a setting the workload reads. Default true. */
      secret?: boolean;
    };
    /** @description Combined project discovery and workload detection for a service. */
    ServiceDiscoveryResult: {
      /** @description Raw beyond-launch Discovery JSON from project scan */
      discovery?: unknown;
      /**
       * Format: date-time
       * @description Timestamp of most recent project discovery scan (RFC3339)
       */
      discovery_detected_at?: string;
      /** @description True if any stateful process (database, etc.) was detected */
      has_stateful: boolean;
      /** @description Processes detected by the guest agent inside the running Instance */
      workloads: components["schemas"]["DetectedProcess"][];
      /**
       * Format: date-time
       * @description Timestamp of most recent workload detection (RFC3339)
       */
      workloads_detected_at?: string;
    };
    /** @description A Firecracker microInstance. */
    ServiceInfo: {
      /** @description The currently deployed revision ID */
      active_revision_id?: string;
      /** @description The ID of the app the service belongs to */
      app_id: string;
      /** @description Base image used to boot the VM. For the active OCI image, see oci_image. */
      base_image: string;
      /** @description Command to run in release mode before starting */
      build_command?: string;
      /**
       * Format: date-time
       * @description The time the service was created
       */
      created_at: string;
      /** @description Command to run in development mode */
      dev_command?: string;
      /**
       * Format: int64
       * @description Disk size in megabytes
       */
      disk_size_mb: number;
      /** @description Reason for a failed service. When image resolution fails, includes the requested image reference and a description of the failure. */
      error_message?: string;
      /** @description Git branch/ref (set when repo connected) */
      git_ref?: string;
      /** @description Whether the latest revision differs from the deployed revision */
      has_pending_revision?: boolean;
      /** @description Health check shell command (nil = auto-detect) */
      health_check_command?: string;
      /** @description Published ports in URL order. Empty when disabled. Absent while waiting for detection. */
      http_ports?: number[];
      /** @description The ID of the service */
      id: string;
      /** @description instances for this service */
      instances?: components["schemas"]["ServiceInstance"][];
      /** @description The kernel ID used for the service */
      kernel_id: string;
      last_failure?: components["schemas"]["LastFailure"];
      /**
       * Format: int64
       * @description Memory in megabytes
       */
      memory_mb: number;
      /**
       * @description How a service runs its application.
       * @enum {string}
       */
      mode: "dev" | "release";
      /** @description The service name of the service */
      name: string;
      /** @description Manifest digest of the image the active revision runs (sha256:...). It can be used as name@sha256:... to pin that image. Absent until the image is resolved. */
      oci_digest?: string;
      /** @description OCI image reference from active revision */
      oci_image?: string;
      /** @description The ref label (variant identifier) */
      ref: string;
      /** @description Command to run once when Instance is created */
      setup_command?: string;
      /** @description Repository this deploys from (set when one is connected) */
      source_repo_id?: string;
      /** @description The ID of the service this was cloned/promoted from */
      source_service_id?: string;
      /** @description Whether SSH access is enabled via tunnel proxy */
      ssh_enabled: boolean;
      /** @description Command to run in release mode after build */
      start_command?: string;
      /**
       * @description The status of a service.
       * @enum {string}
       */
      status:
        | "created"
        | "active"
        | "degraded"
        | "inactive"
        | "failed"
        | "paused"
        | "stopping"
        | "draining"
        | "deleting"
        | "deleted";
      /** @description TCP ports exposed via tunnel proxy */
      tcp_ports: number[];
      /** @description The ID of the tenant the service belongs to */
      tenant_id: string;
      /** @description Every public URL this service serves — the primary port first, then one per additional port. Derived server-side so clients never have to know the hostname scheme. */
      urls?: string[];
      /**
       * Format: int64
       * @description Number of virtual CPUs
       */
      vcpus: number;
      /** @description Working directory for commands */
      working_dir?: string;
    };
    /** @description An instance belonging to a service. */
    ServiceInstance: {
      /**
       * Format: int64
       * @description Generation number for this service+region
       */
      generation: number;
      /** @description Git commit SHA (git-backed only) */
      git_sha?: string;
      /** @description The instance ID */
      instance_id: string;
      /** @description Private IPv4 address */
      private_ip?: string;
      /** @description The region where the Instance is deployed */
      region: string;
      /**
       * @description The status of an instance.
       * @enum {string}
       */
      status:
        | "pending"
        | "creating"
        | "starting"
        | "running"
        | "active"
        | "degraded"
        | "draining"
        | "deleting"
        | "deleted"
        | "failed";
    };
    /** @description An immutable configuration snapshot for a service. */
    ServiceRevisionResult: {
      /** @description Base image used to boot the VM. For this revision's OCI image, see oci_image. */
      base_image: string;
      /** @description Build command */
      build_command?: string;
      /**
       * Format: date-time
       * @description When this revision was created
       */
      created_at: string;
      /** @description How this revision was created (user, api, github_push, rollback) */
      created_via?: string;
      /** @description Dev command */
      dev_command?: string;
      /**
       * Format: int64
       * @description Disk size in megabytes
       */
      disk_size_mb: number;
      /** @description Git branch/ref to checkout (set when repo connected) */
      git_ref?: string;
      /** @description Health check shell command (nil = auto-detect) */
      health_check_command?: string;
      /** @description Published ports in URL order. Empty when disabled. Absent while waiting for detection. */
      http_ports?: number[];
      /** @description The revision ID */
      id: string;
      /** @description The kernel ID */
      kernel_id: string;
      /**
       * Format: int64
       * @description Memory in megabytes
       */
      memory_mb: number;
      /** @description Manifest digest for this revision, including the sha256: prefix. To pin the image, append @ and this digest to the repository name. Absent until the image is resolved or if there is no OCI image. */
      oci_digest?: string;
      /** @description OCI reference for this revision, including while resolution is pending. Absent for revisions without an OCI image. */
      oci_image?: string;
      /** @description The service this revision belongs to */
      service_id: string;
      /** @description Setup command */
      setup_command?: string;
      /** @description Repository this deploys from (set when one is connected) */
      source_repo_id?: string;
      /** @description Whether SSH is enabled */
      ssh_enabled: boolean;
      /** @description Start command */
      start_command?: string;
      /** @description TCP ports exposed */
      tcp_ports: number[];
      /**
       * Format: int64
       * @description Number of virtual CPUs
       */
      vcpus: number;
      /** @description Working directory */
      working_dir?: string;
    };
    /** @description Session describes a account session. */
    Session: {
      /** @description The ID of the account */
      account_id: string;
      /**
       * Format: date-time
       * @description The time the session was created
       */
      created_at: string;
      /** @description The ID of the session */
      id: string;
      /**
       * Format: ip
       * @description The IP address that created the session
       */
      ip_address: string;
      oauth_client?: components["schemas"]["SessionOAuthClient"];
      token: components["schemas"]["SessionToken"];
      /** @description The user agent that created the session */
      user_agent: string;
    };
    /** @description The third-party client an MCP grant was approved for. */
    SessionOAuthClient: {
      /** @description The client's host */
      host: string;
      /** @description The name the client gave itself */
      name: string;
    };
    /** @description Describes a session token. */
    SessionToken: {
      /**
       * Format: date-time
       * @description The time the session token was created
       */
      created_at: string;
      /**
       * Format: date-time
       * @description The time the session token expires
       */
      expires_at: string;
      /** @description The ID of the session token */
      id: string;
      /**
       * Format: date-time
       * @description The time the session token was last used
       */
      last_used_at?: string;
    };
    ShouldRequestProductFeedbackResult: {
      /** @description Whether the account should be requested for feedback */
      ok: boolean;
    };
    /** @description A capture of a sandbox's disk. */
    Snapshot: {
      /** @description The ID of the app the snapshot belongs to. A sandbox made from it is made in this app. */
      app_id: string;
      /** @description The snapshot's build (GET /v1/builds/{id}). */
      build_id?: string;
      /**
       * Format: int32
       * @description The build's number in its template.
       */
      build_number?: number;
      /**
       * Format: date-time
       * @description The time the snapshot was requested
       */
      created_at: string;
      /** @description Why the capture failed. Present only when `status` is `failed`. */
      error_message?: string;
      /** @description The ID of the snapshot */
      id: string;
      memory?: components["schemas"]["SnapshotMemory"];
      /**
       * Format: int32
       * @description Memory in MiB a sandbox created from it gets unless the create says otherwise: the source's, when it was captured. The disk is not configurable.
       */
      memory_mb: number;
      /**
       * @description What it holds: `memory` (running processes and files) or `filesystem` (files only).
       * @enum {string}
       */
      mode?: "filesystem" | "memory";
      /** @description For the snapshot of a fork (POST /v1/sandboxes/{id}/fork) whose capture failed: the sandboxes the fork returned, which were released and now read as deleted. This is where a failed fork is read: the snapshot is kept for 24 hours from its `created_at`, then deleted and reads 404. Absent otherwise. */
      released_sandboxes?: string[];
      /**
       * @description Predicted restore mode for a new sandbox at the captured shape. Present only when ready. A node may still fall back to files. Read source.restored on the sandbox for the actual outcome.
       * @enum {string}
       */
      restore?: "filesystem" | "memory";
      /** @description The sandbox it was captured from. Absent once that sandbox is deleted: the snapshot outlives it. */
      sandbox_id?: string;
      /**
       * Format: int64
       * @description What it stores, in bytes, and what it is billed on. Absent until it is ready.
       */
      size_bytes?: number;
      /**
       * @description `creating` while it is captured, `ready` when sandboxes can start from it, `failed` when the capture did not finish. A failed snapshot is not retried: send the request again, and the same Idempotency-Key makes a new one.
       * @enum {string}
       */
      status: "creating" | "ready" | "failed";
      /**
       * Format: date-time
       * @description When storage billing began, in UTC. Absent until the snapshot is stored. For a fork snapshot, billing stops when deletion begins after the last child is removed. A caller who still has access then gets 404 when reading the snapshot.
       */
      stored_at?: string;
      /** @description Current assignments ordered by tag name. Empty for an untagged template version. Absent without a template. A response with one snapshot also carries its tags as `ETag: "prod,v2"`, or `ETag: ""` when it has none. Send that value in `If-Match` to change the tags only if they have not changed since you read them. */
      tags?: components["schemas"]["SnapshotTagAssignment"][];
      /** @description The template's name. */
      template?: string;
      /** @description The template the snapshot is a build of. Absent when it is of none, as are `template`, `build_id` and `build_number`. */
      template_id?: string;
      /**
       * Format: int32
       * @description Virtual CPUs a sandbox created from it gets unless the create says otherwise: the source's, when it was captured.
       */
      vcpus: number;
    };
    /** @description Failure describes an API error. */
    SnapshotFailure: {
      /** @description Present on 409 `snapshot_in_use` as `{"sandboxes": N}` (sandboxes created from the snapshot that still exist) and on 409 `snapshot_tagged` as `{"tags": N}`; absent otherwise. */
      cause?: {
        /** Format: int32 */
        sandboxes?: number;
        /** Format: int32 */
        tags?: number;
      };
      /** @description The code of the error */
      code: string;
      /** @description The message of the error */
      message: string;
      /** @description Where a person clears the refusal, for proof_required, two_factor_required and company_sign_in_required */
      url?: string;
    };
    /** @description The memory half of a memory snapshot. */
    SnapshotMemory: {
      /** @description True when ready and eligible for memory resume at the captured shape. Missing references, known memory loss or an untrusted platform disqualify it. A node may still fall back to files. */
      restorable: boolean;
    };
    /** @description A process to start in the source sandbox, and how to tell it is ready. Both run as root through `sh -c`; the sandbox is left running as the command left it. */
    SnapshotStartup: {
      /** @description The command that starts the process. It runs detached, so it may stay in the foreground. 1 to 4096 bytes. */
      command: string;
      /** @description Exit 0 means ready. Tried about once a second, each try cut at 10 seconds. 1 to 4096 bytes. */
      ready_command: string;
      /**
       * Format: int32
       * @description How long to wait for `ready_command` to pass, 1 to 180 seconds. A snapshot whose process is not ready by then is `failed`, with the reason in `error_message`.
       * @default 60
       */
      timeout_seconds?: number;
    };
    /** @description A tag currently held by this build. */
    SnapshotTagAssignment: {
      /**
       * Format: date-time
       * @description When this version acquired the tag, in UTC. Repeating the assignment keeps the time. Moving the tag advances it.
       */
      assigned_at: string;
      /** @description Case-sensitive tag name. */
      name: string;
    };
    /** @description An email domain and the DNS record that proves it is the workspace's. */
    SsoDomain: {
      /** @description The domain */
      domain: string;
      /** @description The TXT record's name */
      record_name: string;
      /** @description The TXT record's value */
      record_value: string;
      /** @description Whether DNS has the record now. When it does, the domain is the workspace's. */
      verified: boolean;
    };
    /** @description A workspace's company sign-in (OpenID Connect). The client secret is never returned. List members to see who has connected (`company_sign_in`). */
    SsoSetup: {
      /** @description The redirect URI to register at the company's provider */
      callback_url: string;
      /** @description The app's client ID at the provider */
      client_id?: string;
      /** @description The email domains this workspace has proved are its own */
      domains?: string[];
      /** @description Google only: the Workspace domains whose accounts are accepted */
      google_domains?: string[];
      /** @description The provider's issuer URL. Absent until a setup is saved. */
      issuer?: string;
      /** @description Whether the company's yes is enough to join, without an invite. Absent until a setup is saved. */
      open_joining?: boolean;
      /**
       * Format: date-time
       * @description When members were first required to sign in with the company. Absent while it is not required.
       */
      required_at?: string;
    };
    StripePublishableKey: {
      /** @description The publishable key */
      key: string;
    };
    StripeSetupIntent: {
      /** @description The client secret */
      client_secret: string;
      /** @description The intent ID */
      id: string;
      payment_method?: components["schemas"]["PaymentMethod"];
    };
    /** @description A named, versioned starting point for sandboxes, in one app. */
    Template: {
      /** @description The app the template belongs to */
      app_id: string;
      auto_rebuild?: components["schemas"]["TemplateAutoRebuild"];
      /**
       * Format: int32
       * @description How many builds the template has, whatever their status.
       */
      build_count: number;
      default_build?: components["schemas"]["TemplateDefaultBuild"];
      /** @description The template ID */
      id: string;
      latest_build?: components["schemas"]["TemplateLatestBuild"];
      /** @description The template's name, unique in its app. */
      name: string;
    };
    /** @description What a template with Auto-rebuild on follows, and how its last check went. */
    TemplateAutoRebuild: {
      /** @description The followed branch. */
      branch: string;
      /**
       * Format: date-time
       * @description When the branch was last checked. Absent while the first check is due.
       */
      checked_at?: string;
      /** @description The last commit a build was started for. */
      commit?: string;
      /**
       * @description Why the last check could not check or start a build. Absent after one that could. It is tried again in an hour.
       * @enum {string}
       */
      error_code?:
        | "repo_connection_inactive"
        | "repo_not_found"
        | "branch_not_found"
        | "repo_unreadable"
        | "snapshot_limit"
        | "snapshot_rate"
        | "sandbox_limit"
        | "rate"
        | "forbidden"
        | "conflict";
      /** @description `error_code` in words. */
      error_message?: string;
      /** @description The followed repository's address. */
      url: string;
    };
    /** @description The highest-numbered ready build of a template: what a create by the template's name uses. */
    TemplateDefaultBuild: {
      /** @description The build ID */
      id: string;
      /**
       * Format: int32
       * @description The build number.
       */
      number: number;
      /** @description The snapshot to create a sandbox from */
      snapshot_id: string;
    };
    /** @description The highest-numbered build of a template. */
    TemplateLatestBuild: {
      /** @description The build ID */
      id: string;
      /**
       * Format: int32
       * @description The build number.
       */
      number: number;
      /**
       * @description The build's status.
       * @enum {string}
       */
      status: "building" | "capturing" | "ready" | "failed";
    };
    /** @description Describes an org. */
    Tenant: {
      /** @description The avatar of the org */
      avatar?: string;
      /**
       * Format: date-time
       * @description The time the org was created
       */
      created_at: string;
      /** @description The display name of the org */
      display_name: string;
      /** @description The ID of the org */
      id: string;
      /** @description The name of the org */
      name: string;
      profile: components["schemas"]["TenantProfile"];
      /** @description Whether the org is closed to members without two-factor authentication */
      two_factor_required: boolean;
      /**
       * Format: date-time
       * @description The time the org was last updated
       */
      updated_at: string;
    };
    /** @description Sandbox, snapshot and volume limits are entitlements. Admission checks current usage separately. */
    TenantFlagMap: {
      chat_support: boolean;
      log_integrations: boolean;
      /** Format: int64 */
      max_apps: number;
      /** Format: int64 */
      max_live_sandboxes: number;
      /** Format: int64 */
      max_sandbox_memory_mb: number;
      /** Format: int64 */
      max_sandbox_vcpus: number;
      /** Format: int64 */
      max_snapshot_gib: number;
      /** Format: int64 */
      max_snapshots: number;
      /** Format: int64 */
      max_team_member_invites: number;
      /** Format: int64 */
      max_team_members: number;
      /** Format: int64 */
      max_volume_gib: number;
      /** Format: int64 */
      max_volumes: number;
      notification_integrations: string;
      notification_webhooks: string;
      /** Format: int64 */
      sandbox_creates_per_minute: number;
      /** Format: int64 */
      snapshot_creates_per_minute: number;
    };
    /** @description Registered flags for the caller's organization. */
    TenantFlags: {
      defaults: components["schemas"]["TenantFlagMap"];
      flags: components["schemas"]["TenantFlagMap"];
      /** @description The ID of the org */
      tenant_id: string;
      used: components["schemas"]["TenantQuotaUsage"];
    };
    /** @description Describes a member of an org. */
    TenantMember: {
      /** @description The account ID of the member */
      account_id: string;
      /** @description The avatar of the member */
      avatar?: string;
      /**
       * @description Where the member stands with the workspace's company sign-in: `connected` (they have signed in with the company), `not_yet` or `exempt` (let in without it). Present only while the workspace has a setup, and to whoever is shown `two_factor`.
       * @enum {string}
       */
      company_sign_in?: "connected" | "not_yet" | "exempt";
      /**
       * Format: date-time
       * @description The time the member was created
       */
      created_at: string;
      /** @description The display name of the member */
      display_name: string;
      /** @description The primary email address of the member's account. Present only for a caller with `member.get` on the workspace, and on the caller's own membership. */
      email?: string;
      /** @description The ID of the membership */
      id: string;
      /** @description The name of the member */
      name: string;
      profile: components["schemas"]["TenantProfile"];
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
      /** @description The tenant ID */
      tenant_id: string;
      /** @description Whether the member's account has a second step on (a passkey or an authenticator). Present only for a caller with `member.get` on the workspace, and on the caller's own membership. */
      two_factor?: boolean;
    };
    /** @description Describes an invite to join an org. */
    TenantMemberInvite: {
      /**
       * Format: date-time
       * @description The time the invite was created
       */
      created_at: string;
      /** @description The email of the invitee */
      email?: string;
      /**
       * Format: date-time
       * @description The time the invite expires
       */
      expires_at: string;
      /** @description The ID of the invite */
      id: string;
      invited_by?: components["schemas"]["TenantMemberInvitedBy"];
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
      /** @description The ID of the org that the invite is for */
      tenant_id: string;
    };
    /** @description Describes an invite to join an org. */
    TenantMemberInviteWithLink: {
      /**
       * Format: date-time
       * @description The time the invite was created
       */
      created_at: string;
      /** @description The email of the invitee */
      email?: string;
      /**
       * Format: date-time
       * @description The time the invite expires
       */
      expires_at: string;
      /** @description The ID of the invite */
      id: string;
      invited_by?: components["schemas"]["TenantMemberInvitedBy"];
      /** @description The link to accept the invite */
      link?: string;
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
      /** @description The ID of the org that the invite is for */
      tenant_id: string;
    };
    /** @description Describes the member that invited an invitee. */
    TenantMemberInvitedBy: {
      /** @description The avatar of the member */
      avatar?: string;
      /** @description The display name of the member */
      display_name: string;
      /** @description The account ID of the member */
      id: string;
      /** @description The name of the member */
      name: string;
    };
    /** @description Describes the membership of an org. */
    TenantMembership: {
      /**
       * Format: date-time
       * @description The time the membership was created
       */
      created_at: string;
      /** @description The ID of the membership */
      id: string;
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role: "owner" | "admin" | "member";
      tenant: components["schemas"]["Tenant"];
    };
    /** @description Describes the profile of an org. */
    TenantProfile: {
      /** @description The bio of the org */
      bio?: string;
      /** @description The GitHub handle of the org */
      github_handle?: string;
      /** @description The location of the org */
      location?: string;
      /** @description The Twitter handle of the org */
      twitter_handle?: string;
      /** @description The website of the org */
      website?: string;
    };
    /** @description Current admission counts for this tenant. Per-sandbox CPU and memory ceilings have no tenant-wide counter. */
    TenantQuotaUsage: {
      /**
       * Format: int64
       * @description Live sandboxes including claimed external provider homes
       */
      max_live_sandboxes: number;
      /**
       * Format: int64
       * @description Snapshot storage rounded down to whole GiB after summing bytes. Admission uses the exact total bytes.
       */
      max_snapshot_gib: number;
      /**
       * Format: int64
       * @description Snapshots counted by admission, including creating, deleting and fork-owned snapshots
       */
      max_snapshots: number;
      /**
       * Format: int64
       * @description What all volumes store, unnamed copies included, rounded down to whole GiB.
       */
      max_volume_gib: number;
      /**
       * Format: int64
       * @description Named volumes. A fork's unnamed copy is not counted: it is deleted with its sandbox.
       */
      max_volumes: number;
      /**
       * Format: int64
       * @description Sandbox creates counted by admission in the preceding minute, including failed and deleted services
       */
      sandbox_creates_per_minute: number;
      /**
       * Format: int64
       * @description Snapshot creates counted in the preceding minute, including failures
       */
      snapshot_creates_per_minute: number;
    };
    TestAutomationCase: {
      /** @description Why the filter or template failed on this event, if it did */
      error?: string;
      /** @description The event that was replayed */
      event_id: string;
      /** @description Its type */
      event_type: string;
      /** @description Whether the filter accepted it */
      matched: boolean;
      /**
       * Format: date-time
       * @description When it happened
       */
      occurred_at?: string;
      /** @description A one-line description of the event, for recognizing it */
      summary?: string;
      /** @description The note the agent would have received */
      task?: string;
    };
    /** @description What would have happened, without anything happening. */
    TestAutomationResult: {
      /**
       * Format: int64
       * @description How many events were replayed
       */
      evaluated: number;
      /**
       * Format: int64
       * @description How many of the replayed events would have fired
       */
      matched: number;
      /** @description One entry per replayed event, newest first */
      results: components["schemas"]["TestAutomationCase"][];
    };
    /** @description Describes the 3D secure usage. */
    ThreeDSecureUsage: {
      /** @description Whether 3D secure is supported */
      supported: boolean;
    };
    UpdateAppMemberPayload: {
      /** @description The app ID or name */
      app_id: string;
      /** @description The member ID to look up */
      member_id: string;
      /**
       * @description The role of a member within an app.
       * @enum {string}
       */
      role: "owner" | "contributor" | "viewer";
    };
    UpdateTenantMemberPayload: {
      /** @description Let this member in without company sign-in; they need two-factor authentication instead. Only a signed-in owner who has confirmed it's them may set it. Left out, it stays as it is. */
      exempt?: boolean;
      /** @description The member ID to look up */
      member_id: string;
      /**
       * @description The role of a member within an org.
       * @enum {string}
       */
      role?: "owner" | "admin" | "member";
      /** @description The tenant ID to look up */
      tenant_id?: string;
    };
    /** @description A disk that outlives the sandboxes that mount it. */
    Volume: {
      /** @description The app the volume is in. Only that app's sandboxes can mount it. */
      app_id: string;
      /**
       * Format: date-time
       * @description The time the volume was created
       */
      created_at: string;
      /** @description The ID of the volume */
      id: string;
      /** @description Whether a sandbox has the volume, in any state until its delete has finished. List sandboxes with `volume_id` to see which. */
      in_use: boolean;
      /** @description The volume's name. Absent on a copy a fork made that nobody has named: it is deleted with its sandbox. */
      name?: string;
      /** @description Whether many sandboxes can mount the volume at once. Otherwise one at a time. */
      shared: boolean;
      /**
       * Format: int64
       * @description What the volume has in storage, as last measured while mounted. New writes count once they are uploaded: when the sandbox pauses, forks or is deleted, or sooner when there are many. 0 before the first measurement. Deleting files does not lower it yet.
       */
      size_bytes: number;
      /** @description The volume this one was copied from by a fork. Absent when it was not, or when that volume is gone. */
      source_volume_id?: string;
    };
    /** @description A sandbox has the volume. */
    VolumeInUse: {
      cause: components["schemas"]["VolumeInUseCause"];
      /** @description volume_in_use */
      code: string;
      message: string;
    };
    VolumeInUseCause: {
      /** @description The sandbox that has it */
      sandbox_id: string;
      /** @description The volume */
      volume_id: string;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  "AgentSessions/List": {
    parameters: {
      query?: {
        /** @description Only sessions whose latest run is in this state. */
        state?: "started" | "succeeded" | "failed" | "aborted";
        /** @description Only sessions whose sort column is at or after this time. */
        since?: string;
        /** @description Only sessions whose sort column is before this time. */
        until?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?:
          | "last_run_at"
          | "-last_run_at"
          | "+last_run_at"
          | "created_at"
          | "-created_at"
          | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["AgentSessionSummary"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Open": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional client key (8-64 of letters, digits, `_` and `-`). Opening again with the same key returns the same session and the same first run and never sends the prompt twice, so a request that failed in transit can simply be repeated. */
        "Idempotency-Key"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The deployed agent to run. Omit for a session with no definition. */
          agent?: string;
          /** @description The app the session's spend is reported under. Defaults to the tenant's default app. */
          app_id?: string;
          /** @description Start the session as a conversation in one of your channels (api/app/channels/ARCHITECTURE.md): the `opening` is posted at `target` first, which makes the thread, and the session is bound to it, so the answer to `prompt` is posted there and a reply in the thread continues the same session. Needs `agent` (the channel's agent, else 422 `agent_mismatch`). The `Idempotency-Key` fixes the opening's nonce: a repeated call with the same key posts no second opening and opens no second session. Without a key the server makes one for the request, so a client retry is a new request and may post a second opening. A medium dedupes only for a short while (Discord: a few minutes). */
          channel?: {
            /** @description The channel's ID, from `/v1/channels`. */
            id: string;
            /** @description The first words, posted before the session starts. They name the thread. */
            opening: string;
            /** @description Where to open it, in the medium's own words (Discord: a channel ID). */
            target: string;
          };
          /** @description Managed connectors the session uses, by name (at most 8). Each acts as the signed-in user who opens the session, through their own connection; a user who has not connected one yet is asked to with 'connect', and the next 'grant' of the session picks the connection up. Needs a signed-in user, not an API key. */
          connectors?: string[];
          /** @description The end user the session is for, as your backend knows them. Only a tenant key may set it (an end user's own token always opens a session for that end user). Absent: a session only the tenant's own key sees. */
          end_user_id?: string;
          /** @description Environment variables for the session's sandbox, each sealed by the client to the tenant's node key (GET /v1/node-key): the same entries and rules as a sandbox's `env_vars`. A secret reaches the sandbox as a stand-in and is swapped in on requests to its `allowed_hosts`; a setting is the value. Needs a sandbox. Only a tenant key may set them. A repeat with the same `idempotency_key` and the same entries is the same session; different entries are a 409 `env_differs`. Change them later with `PUT /v1/agent-sessions/{session_id}/env/{key}`. */
          env_vars?: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
          outbound?: components["schemas"]["OutboundPolicy"];
          prompt?: components["schemas"]["AgentPrompt"];
          /**
           * @description Give the session a sandbox. A session with no agent needs one.
           * @default true
           */
          sandbox?: boolean;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentSessionGrant"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Connect": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description For a catalog server that needs no login: the person's yes to connecting it. There is no consent page for such a server, so this is the approval; without it nothing is created. Ignored for any other connector. */
          confirm_open?: boolean;
          /** @description The connector's name. */
          connector: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentConnectorConsent"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/ConnectionTools": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID. */
        connection_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentConnectionTools"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/AcceptConnectionTools": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID. */
        connection_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The `offered_hash` of the list being approved. */
          offered_hash: string;
        };
      };
    };
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Search": {
    parameters: {
      query: {
        /** @description Search text. Words are stemmed; quoted phrases, -exclusions and OR are understood. */
        q: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentSessionSearchResult"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Token": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Your id for the end user: letters, digits and `._:@-`, up to 128. */
          end_user_id: string;
          /**
           * Format: int64
           * @description How long the token lives, at most an hour.
           * @default 3600
           */
          ttl_seconds?: number;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentEndUserToken"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentSessionDetail"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/End": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Abort": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/ListEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/SetEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
        /** @description The variable's name. */
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          value: components["schemas"]["SealedEnvVar"];
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, from_with_fields, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description generation_conflict, host_has_credential, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/DeleteEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
        /** @description The variable's name. */
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Events": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentEventStream"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Grant": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentSessionGrant"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Messages": {
    parameters: {
      query?: {
        /** @description A message id: return only the messages committed after it. */
        since?: string;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentMessages"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "AgentSessions/Send": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional client key (8-64 of letters, digits, `_` and `-`). Sending again with the same key, session and words returns the same run and queues nothing new; the same key for anything else is a conflict. */
        "Idempotency-Key"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The session ID, '<home_shard>.<opaque>'. */
        session_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * @description How the message reaches a run that is going: `steer` redirects it at its next step, `follow_up` queues behind it.
           * @default steer
           * @enum {string}
           */
          mode?: "steer" | "follow_up";
          prompt: components["schemas"]["AgentPrompt"];
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentRunRef"];
        };
      };
      /** @description outbound_mode_invalid: an outbound mode that is not allow_all, deny_all or allow_list */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description outbound_unsupported: a policy this session's provider cannot enforce, a name in allow, or a policy on a session with no sandbox */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The channel's medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Agents/List": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The agents */
            data: components["schemas"]["AgentSummary"][];
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Agents/Deploy": {
    parameters: {
      query?: never;
      header: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
        /** @description Must be application/x-tar */
        "Content-Type": "application/x-tar";
      };
      path: {
        /** @description The agent's name */
        name: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentVersion"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Agents/Rollback": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The agent's name */
        name: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The version to restore */
          sha256?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AgentVersion"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Agents/Versions": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The agent's name */
        name: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The versions */
            data: components["schemas"]["AgentVersion"][];
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/List": {
    parameters: {
      query?: {
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["APIKey"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * Format: date-time
           * @description The API key expiration date
           */
          expires_at: string;
          /** @description The API key name */
          name: string;
          /** @description Give the key only these permissions (GET /v1/permissions), and what they imply. Not with role */
          permissions?: string[];
          /**
           * @description The API key role within the tenant: admin when neither role nor permissions is sent
           * @enum {string}
           */
          role?: "admin" | "member";
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["APIKeyWithKey"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/GetCurrent": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CurrentAPIKey"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The API key ID to look up */
        api_key_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["APIKey"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The API key ID to look up */
        api_key_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The API key ID to change */
        api_key_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The new name */
          name?: string;
          /** @description Give the key only these permissions (GET /v1/permissions), and what they imply. Not with role */
          permissions?: string[];
          /**
           * @description Give the key this role
           * @enum {string}
           */
          role?: "admin" | "member";
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["APIKey"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/List": {
    parameters: {
      query?: {
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["App"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          description?: string;
          /** Format: regexp */
          icon?: string;
          name: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["App"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["App"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          description?: string;
          /** Format: regexp */
          icon?: string;
          name: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["App"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name to delete */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/List": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvGroup"][];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvGroupDetail"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/Put": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The full set of variables for the group, each sealed by the client to the node public key. */
          vars: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvGroupDetail"];
        };
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description generation_conflict, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/Merge": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The full set of variables for the group, each sealed by the client to the node public key. */
          vars: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvGroupDetail"];
        };
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description generation_conflict, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/SetVar": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
        /** @description The variable name */
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          value: components["schemas"]["SealedEnvVar"];
        };
      };
    };
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description generation_conflict, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvGroups/DeleteVar": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID */
        app_id: string;
        /** @description The group name */
        name: string;
        /** @description The variable name */
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/ListMembers": {
    parameters: {
      query?: {
        /** @description The role of the members to list */
        role?: ("owner" | "contributor" | "viewer")[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["AppMember"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/CreateMembers": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The member ID to look up */
          account_ids: string[];
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppMember"][];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/GetMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppMember"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/UpdateMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * @description The role of the member within the app
           * @enum {string}
           */
          role?: "owner" | "contributor" | "viewer";
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AppMember"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Apps/DeleteMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The app ID or name */
        app_id: string;
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/List": {
    parameters: {
      query?: {
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Automation"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The project the agent runs in */
          app_id: string;
          /** @description The install events must arrive through */
          connection_id: string;
          /** @description Whether it fires. Defaults to true. */
          enabled?: boolean;
          /** @description The event types to subscribe to. Required unless a recipe is given. */
          event_types?: string[];
          /** @description A CEL expression over the event. Omit to fire on every event of these types. */
          filter?: string;
          /** @description What to call it */
          name: string;
          options?: components["schemas"]["AutomationOptions"];
          /** @description A connector recipe to use. Supplying this fills in event_types, filter and task. */
          recipe?: string;
          /** @description Refuse to run for somebody whose chat handle is not linked to a Beyond account. Off by default: turning it on means an unlinked colleague's mention does nothing until they link, and declines are recorded with skip_reason=unlinked_actor. */
          require_linked_actor?: boolean;
          /** @description A template for the note the agent receives. Required unless a recipe is given. */
          task?: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Automation"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The automation ID */
        automation_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Automation"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The automation ID */
        automation_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The automation ID */
        automation_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Whether it fires */
          enabled?: boolean;
          /** @description The event types to subscribe to */
          event_types?: string[];
          /** @description A CEL expression over the event */
          filter?: string;
          /** @description What to call it */
          name?: string;
          options?: components["schemas"]["AutomationOptions"];
          /** @description Refuse to run for somebody whose chat handle is not linked to a Beyond account. Off by default: turning it on means an unlinked colleague's mention does nothing until they link, and declines are recorded with skip_reason=unlinked_actor. */
          require_linked_actor?: boolean;
          /** @description A template for the note the agent receives */
          task?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Automation"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/ListRuns": {
    parameters: {
      query?: {
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The automation ID */
        automation_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["AutomationRun"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Automations/Test": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The automation to test */
        automation_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description A draft filter to try instead of the saved one */
          filter?: string;
          /**
           * Format: int64
           * @description How many recent events to replay. Defaults to twenty.
           */
          limit?: number;
          /** @description A draft task template to try instead of the saved one */
          task?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TestAutomationResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Builds/List": {
    parameters: {
      query: {
        /** @description The template whose builds to list. */
        template_id: string;
        /** @description Only builds that match this. */
        search?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Build"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Builds/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
        /** @description Optional client key; replaying a request with the same key returns the original build instead of starting another. */
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The app the template is in. */
          app_id: string;
          /** @description Follow this build's branch: build each new commit of it, checked once an hour, until turned off with PATCH /v1/templates/{template_id}. Needs `repo`, and `repo.ref` a branch or absent (the default branch). When already on, this replaces what is followed. Absent or false changes nothing about Auto-rebuild. */
          auto_rebuild?: boolean;
          /** @description A note on the build, shown in its template's history. */
          note?: string;
          repo?: components["schemas"]["BuildRepoInput"];
          /** @description Shell commands, run with `sh -e` in the repository's directory when there is one. At most 16384 bytes. They are stored and shown to members who may create snapshots: put no secret in them. */
          setup?: string;
          /** @description The template to add a build to, made if the app has none of this name. Lowercase letters, digits and dashes. */
          template: string;
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Build"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_limit: The tenant is at its snapshot count or storage limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_tagged: The build's snapshot carries tags */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_rate: The tenant is over its snapshots per minute */
      429: {
        headers: {
          /** @description Seconds to wait before the next snapshot request. Also sent as the Retry-After header. */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Builds/Get": {
    parameters: {
      query?: {
        /** @description Wait for the build to finish. The only value is `ready`. */
        wait?: "ready";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The build ID */
        build_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Build"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too many requests are waiting. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Waiting is not available. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Builds/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The build ID */
        build_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_limit: The tenant is at its snapshot count or storage limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_tagged: The build's snapshot carries tags */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_rate: The tenant is over its snapshots per minute */
      429: {
        headers: {
          /** @description Seconds to wait before the next snapshot request. Also sent as the Retry-After header. */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Channels/List": {
    parameters: {
      query?: {
        /** @description Only the channels of this agent */
        agent?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Channel"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description agent_not_deployed: The tenant has not deployed that agent */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description already_connected: That bot is already connected */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description credentials_rejected: The medium refused the credentials */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Channels/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The name of the deployed agent that answers */
          agent: string;
          /** @description Where and from whom the bot answers, in the medium's own terms, for example `{"channels": ["…"]}` for Discord. Omit or `{}` for anywhere the bot is. */
          allow?: unknown;
          /** @description What the medium asked for, for example `{"bot_token": "…"}` for Discord, or `{"url": "https://…", "secret": "whsec_…", "stream": true}` for a webhook (your endpoint, the secret that signs both directions, and whether to send progress). Sealed on receipt; never returned. */
          credentials: {
            [key: string]: unknown;
          };
          /** @description The medium: `discord`, `github`, `gitlab`, `googlechat`, `linear`, `slack`, `teams`, `telegram`, `twilio`, `webhook` or `whatsapp`. */
          type: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Channel"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description agent_not_deployed: The tenant has not deployed that agent */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description already_connected: That bot is already connected */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description credentials_rejected: The medium refused the credentials */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Channels/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The channel ID */
        channel_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Channel"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description agent_not_deployed: The tenant has not deployed that agent */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description already_connected: That bot is already connected */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description credentials_rejected: The medium refused the credentials */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Channels/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The channel ID */
        channel_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description agent_not_deployed: The tenant has not deployed that agent */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description already_connected: That bot is already connected */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description credentials_rejected: The medium refused the credentials */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Channels/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The channel ID */
        channel_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Where and from whom the bot answers. `{}` clears it: anywhere the bot is. */
          allow?: unknown;
          /** @description New credentials for the same bot. Sealed on receipt; never returned. */
          credentials?: {
            [key: string]: unknown;
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Channel"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description agent_not_deployed: The tenant has not deployed that agent */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description already_connected: That bot is already connected */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description credentials_rejected: The medium refused the credentials */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description upstream_unavailable: The medium did not answer */
      502: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/List": {
    parameters: {
      query?: {
        /** @description Limit the page to installations linked to this live sandbox. An unknown or foreign sandbox returns an empty page. Each match still lists all linked sandboxes. */
        sandbox_id?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["ConnectionWithLinks"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectionWithLinks"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/LinkApp": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
        /** @description The project ID */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/UnlinkApp": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
        /** @description The project ID */
        app_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/LinkSandbox": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description host_conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/UnlinkSandbox": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connections/SetWebhookSecret": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connection ID */
        connection_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The secret the provider shows for the webhook */
          secret: string;
        };
      };
    };
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/List": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The connectors */
            data: components["schemas"]["ConnectorRecord"][];
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/Register": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    /** @description The connector manifest */
    requestBody: {
      content: {
        "application/json": unknown;
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectorRecord"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/Versions": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The connectors */
            data: components["schemas"]["ConnectorRecord"][];
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/DeleteVersion": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        slug: string;
        /** @description The version's hash */
        hash: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Deployments/List": {
    parameters: {
      query?: {
        /** @description Filter by app ID */
        app_id?: string;
        /** @description Filter by status */
        status?: (
          | "pending"
          | "creating"
          | "healthy"
          | "swapping"
          | "draining"
          | "cleaning"
          | "rollback"
          | "complete"
          | "partial"
          | "superseded"
          | "cancelled"
          | "failed"
        )[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?:
          | "created_at"
          | "-created_at"
          | "+created_at"
          | "status"
          | "-status"
          | "+status";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Deployment"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Deployments/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The app to deploy */
          app_id: string;
          /** @description Optional subset of service IDs to deploy (default: all with pending changes) */
          service_ids?: string[];
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Deployment"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Deployments/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description Deployment ID */
        deployment_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeploymentWithInstances"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Deployments/Cancel": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description Deployment ID */
        deployment_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Deployment"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/List": {
    parameters: {
      query?: {
        /** @description Filter by status */
        status?: (
          | "pending_verification"
          | "verified"
          | "pending_cert"
          | "active"
          | "dns_warning"
          | "suspended"
          | "failed"
        )[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Domain"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The domain hostname to add */
          hostname: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Domain"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the domain to get */
        domain_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Domain"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the domain to delete */
        domain_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Attach": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the domain to attach */
        domain_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The ID of the service to route traffic to */
          service_id: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Domain"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Detach": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the domain to detach */
        domain_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Domain"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Domains/Verify": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the domain to verify */
        domain_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Domain"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "EnvEvents/List": {
    parameters: {
      query?: {
        /** @description The sandbox. Exactly one of service_id, session_id and group_id. */
        service_id?: string;
        /** @description The agent session. Exactly one of service_id, session_id and group_id. */
        session_id?: string;
        /** @description The env group. Exactly one of service_id, session_id and group_id. */
        group_id?: string;
        /** @description Only events of this kind. */
        action?: "set" | "rotate" | "delete" | "refused" | "used";
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["EnvEvent"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Events/List": {
    parameters: {
      query?: {
        /** @description Only events from this connector */
        source?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Event"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Events/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The event ID */
        event_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Event"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/GetFlags": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantFlags"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/CheckFlag": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The feature flag to check */
        flag:
          | "max_apps"
          | "max_team_members"
          | "max_team_member_invites"
          | "notification_integrations"
          | "notification_webhooks"
          | "log_integrations"
          | "chat_support"
          | "max_live_sandboxes"
          | "sandbox_creates_per_minute"
          | "max_sandbox_vcpus"
          | "max_sandbox_memory_mb"
          | "max_snapshots"
          | "max_snapshot_gib"
          | "snapshot_creates_per_minute"
          | "max_volumes"
          | "max_volume_gib";
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CheckFlagResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/IncreaseLimit": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The feature flag to increase */
        flag: "max_apps" | "max_team_members" | "max_team_member_invites";
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description A nonblank identifier for one purchase within the tenant. Reuse on retries. */
          idempotency_key: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CheckFlagResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "InstanceEvents/List": {
    parameters: {
      query: {
        /** @description Service ID or name. Omit when using sandbox_id. */
        service_id?: string;
        /** @description Sandbox ID. Omit when using service_id. */
        sandbox_id?: string;
        /** @description Window start, inclusive. */
        start: string;
        /** @description Window end, exclusive. */
        end: string;
        /** @description Also return the last event with a confirmed status before start for each instance. */
        include_previous?: boolean;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["InstanceEventPage"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/List": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The available connectors */
            data: components["schemas"]["Integration"][];
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/ListIdentities": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            identities: components["schemas"]["Identity"][];
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/UnlinkIdentity": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The install the handle belongs to */
        connection_id: string;
        /** @description The provider's id for the handle */
        external_user_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/Callback": {
    parameters: {
      query?: {
        /** @description The authorization code from the provider */
        code?: string;
        /** @description The state value issued when the install began */
        state?: string;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        connector: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Connection"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/LinkIdentity": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        connector: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The install to link within */
          connection_id: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description Send the person here to confirm who they are */
            authorize_url: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/IdentityCallback": {
    parameters: {
      query?: {
        /** @description The authorization code from the provider */
        code?: string;
        /** @description The state value issued when the link began */
        state?: string;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        connector: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Identity"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Integrations/Install": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The connector slug */
        connector: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Automations can only fire in linked projects, so a connection with no links does nothing. */
          app_ids?: string[];
          /**
           * @description For a `client_credentials` connector: `client_secret` (send the secret in `secret_value`) or `private_key_jwt` (Beyond makes an ES256 key pair, seals the private key and returns the public JWK once; register it, then install again with the same `client_id` to finish).
           * @enum {string}
           */
          auth_method?: "client_secret" | "private_key_jwt";
          /** @description For a connector registered with auth `client_credentials`. The server's authorization server is the one its own protected-resource metadata names. */
          client_id?: string;
          /** @description For a connector that is a role in your cloud: aws-role takes role_arn, and optionally region, session_policy (it can only narrow the role), duration_seconds (900 to 3600) and audience. */
          config?: {
            [key: string]: unknown;
          };
          /** @description What to call this install */
          display_name?: string;
          /** @description For connectors whose app is installed at the provider. The calling account must manage the installation: for GitHub, an owner of the organization. */
          installation_id?: string;
          /** @description For a connector registered with auth `client_credentials`: required. The client's credentials are sent only to an authorization server whose metadata names exactly this issuer (RFC 8414), however the MCP server's own metadata points; a server that names another is refused and nothing is sent. Use your realm's issuer URL. */
          issuer?: string;
          /** @description For a `private_key_jwt` client that already has a key: replace it. Without this, installing again reuses the key. */
          rotate?: boolean;
          /** @description For a `client_credentials` connector: the ceiling. Empty is every scope the connector declares. A token never carries a scope outside it, and a step-up request outside it is refused. */
          scopes?: string[];
          /** @description For a connector you registered: the secret its hosts are sent. Sealed at rest and never returned. */
          secret_value?: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["InstallIntegrationResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Logs/Search": {
    parameters: {
      query?: {
        /** @description Scope to one app (ID or name). Optional. */
        app_id?: string;
        /** @description Scope to one service (ID or name). Optional. */
        service_id?: string;
        /** @description Log sources to include. Defaults to ['app','lifecycle','platform']. Accepted values: 'app', 'lifecycle', 'platform' (the platform's record of the instance: started, slept, woken, destroyed). */
        sources?: string[];
        /** @description Filter to a single lifecycle execution */
        execution_id?: string;
        /** @description Return logs at or after this time (inclusive). RFC3339. */
        start?: string;
        /** @description Return logs before this time (exclusive). RFC3339. */
        end?: string;
        /** @description A log query in the language of execd's logs, where words match anywhere in the line, field:value matches a JSON field of the line, or job, run, stream, level, message and timestamp. */
        query?: string;
        /** @description Scope to one sandbox, by ID. Instead of service_id. */
        sandbox_id?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "timestamp" | "-timestamp" | "+timestamp";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["LogSearchResult"];
        };
      };
      /** @description bad_input, outside_retention */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @enum {string} */
            code: "bad_input" | "outside_retention";
            message: string;
          };
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Logs/Aggregate": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Scope to one app (optional) */
          app_id?: string;
          /** @description Field names to group results by. A column (job, run, stream, level, message) or a JSON field of the line. Limited to 4 fields to cap combinatorial explosion. */
          breakdowns?: string[];
          /** @description What to compute. Defaults to [{op:'count'}] when omitted. */
          calculations?: components["schemas"]["LogCalculation"][];
          /**
           * Format: date-time
           * @description Window end (exclusive)
           */
          end: string;
          /**
           * Format: int64
           * @description Bucket size in seconds. Auto-computed from the window when omitted (~250 buckets). Must be ≥ 60.
           */
          granularity?: number;
          /** @description A log query, as Search takes it. */
          query?: string;
          /** @description Scope to one sandbox, by ID. Instead of service_id. */
          sandbox_id?: string;
          /** @description Scope to one service (optional) */
          service_id?: string;
          /**
           * Format: date-time
           * @description Window start (inclusive)
           */
          start: string;
          /** @description Restrict to a single log target (e.g. 'service.lifecycle', 'edge.request') */
          target?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["LogAggResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/Rules": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The rules */
            data: components["schemas"]["CatalogRuleRecord"][];
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/SetRule": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * @description allow or deny
           * @enum {string}
           */
          effect: "allow" | "deny";
          /**
           * @description namespace or name
           * @enum {string}
           */
          kind: "namespace" | "name";
          /** @description A registry namespace or a registry name */
          selector: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CatalogRuleRecord"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/DeleteRule": {
    parameters: {
      query: {
        /** @description namespace or name */
        kind: "namespace" | "name";
        /** @description The rule's selector */
        selector: string;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Connectors/Servers": {
    parameters: {
      query?: {
        /** @description Which servers: listed (the default), quarantined or unmapped. */
        state?: "listed" | "quarantined" | "unmapped";
        /** @description Only registry names that start with this, e.g. a publisher's namespace `io.github.acme/`. */
        prefix?: string;
        /** @description Where the last page ended: its next_cursor. */
        cursor?: string;
        /** @description The most servers to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description The servers */
            data: components["schemas"]["McpServer"][];
            /** @description Pass as cursor for the next page; absent on the last. */
            next_cursor?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/ListMemberInvites": {
    parameters: {
      query?: {
        /** @description The role of the invites to list */
        role?: ("owner" | "admin" | "member")[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?:
          | "created_at"
          | "-created_at"
          | "+created_at"
          | "expires_at"
          | "-expires_at"
          | "+expires_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["TenantMemberInvite"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/InviteMembers": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The emails to invite with their roles. If omitted, an invite link will be generated. */
          invitees?: components["schemas"]["Invitee"][];
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json":
            components["schemas"]["TenantMemberInviteWithLink"][];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/GetMemberInvite": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The invite ID to look up */
        member_invite_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantMemberInvite"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/UpdateMemberInvite": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The invite ID to look up */
        member_invite_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * @description The role of the invite
           * @enum {string}
           */
          role: "owner" | "admin" | "member";
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantMemberInvite"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/DeleteMemberInvite": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The invite ID to look up */
        member_invite_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/ResendMemberInvite": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The invite ID to resend */
        member_invite_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantMemberInvite"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/ListMembers": {
    parameters: {
      query?: {
        /** @description The role of the members to list */
        role?: ("owner" | "admin" | "member")[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["TenantMember"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/GetMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantMember"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/UpdateMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Let this member in without company sign-in; they need two-factor authentication instead. Only a signed-in owner who has confirmed it's them may set it. Left out, it stays as it is. */
          exempt?: boolean;
          /**
           * @description The role of the member within the org. Left out, it stays as it is; give role, exempt, or both.
           * @enum {string}
           */
          role?: "owner" | "admin" | "member";
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TenantMember"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/DeleteMember": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The member ID to look up */
        member_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Metrics/Get": {
    parameters: {
      query: {
        /** @description Scope to one app (optional) */
        app_id?: string;
        /** @description Scope to one service (optional; may be combined with app_id) */
        service_id?: string;
        /** @description Window start (inclusive) */
        start: string;
        /** @description Window end (exclusive) */
        end: string;
        /** @description Bucket size in seconds. Auto-computed from the time window when omitted (~250 buckets). Values < 3600 select the minute-resolution table (requires window ≤ 7 days); values ≥ 3600 select the hourly table (max 365 days). Must be a multiple of 60. */
        granularity?: number;
        /** @description Comma-separated metric names. Omit to return every metric compatible with the granularity. */
        names?: string;
        /** @description If 'service', each metric includes a per_service breakdown. */
        group_by?: "service";
        /** @description Scope to one sandbox, by ID. Instead of service_id. */
        sandbox_id?: string;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MetricsResult"];
        };
      };
      /** @description bad_input, outside_retention */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @enum {string} */
            code: "bad_input" | "outside_retention";
            message: string;
          };
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "NodeKeys/Get": {
    parameters: {
      query?: {
        /** @description A session's id: the key its secrets are sealed to is the one of the provider it was opened with (a Beyond sandbox's env is opened by a node, a Docker or E2B sandbox's by the exec front). Not with for_new_session. */
        session?: string;
        /** @description The key a session opened now is sealed to: the one of the provider the tenant's policy names first. Not with session. */
        for_new_session?: boolean;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NodeKey"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "APIKeys/ListPermissions": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PermissionList"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Sandboxes/List": {
    parameters: {
      query?: {
        /** @description Require every `key:value` pair. Repeat up to 10 times. Use `key:` for an empty value. */
        label?: string[];
        /** @description Only sandboxes in this app. */
        app_id?: string;
        /** @description Only sandboxes created from this snapshot, including fork children and failed restores. Use source.restored to see the reported restore mode after boot. */
        snapshot_id?: string;
        /** @description Only the sandbox that has this volume, in any state until its delete has finished. */
        volume_id?: string;
        /** @description Exact sandbox name. Different apps can have the same name. Use the returned ID for operations. */
        name?: string;
        /** @description Only sandboxes in one of these lifecycle states. Repeat to include multiple states. */
        status?: (
          | "created"
          | "active"
          | "degraded"
          | "inactive"
          | "failed"
          | "paused"
          | "stopping"
          | "draining"
          | "deleting"
          | "deleted"
        )[];
        /** @description Opaque next_page from the preceding sandbox list response. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description created_at or -created_at for newest first. Use +created_at (encode + as %2B) for oldest first. */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description If supplied, must match the tenant of the authenticated request. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Sandbox"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Select the workspace that owns and pays for the sandbox. Omit for the credential's default. With an API key, the workspace must match the key's scope. Signed-in users may select a workspace where they can create sandboxes. Unauthorized selections return 403 before creation or idempotent replay. */
        "x-tenant-id"?: string;
        /** @description Tenant-scoped key. Replay with identical inputs, including sealed bytes, to recover the original sandbox. A changed request returns 409 idempotency_conflict. A pending create returns 409 conflict. Retry it unchanged while startup is in progress. If the original outcome is unavailable or unconfirmed, inspect your sandboxes before using a new key. */
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The app to place the sandbox in. Omit to use the tenant's default app. */
          app_id?: string;
          /** @description Environment variables to set on the sandbox VM at creation time, each sealed by the client to the node public key (GET /v1/node-key). */
          env_vars?: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
          /** @description The first HTTP port serves the sandbox URL. Each remaining port has its own URL at `{sandbox_id}-{port}`. Choose up to 16 distinct ports from 1 to 65535 excluding the reserved execution and control ports. Send [] to remove all HTTP ports. Exec is independent. Omit to use [8080]. Keep the order when retrying with an Idempotency-Key. */
          http_ports?: number[];
          /**
           * Format: int32
           * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration. Idle deletion is off by default.
           */
          idle_ttl_seconds?: number | null;
          /** @description Labels to find and group the sandbox by: up to 10 pairs. A key starts with a lowercase letter, then lowercase letters, digits, `.`, `_` or `-`, up to 63 characters; a value is letters, digits, `.`, `_` or `-`, up to 63 characters. List with `label=key:value`. */
          labels?: {
            [key: string]: string;
          };
          /**
           * Format: int32
           * @description Memory limit in MiB. Use a positive multiple of 512 up to your plan's maximum. Defaults to the captured size for snapshots and templates, otherwise to 8192, or the largest supported size within your plan if that is lower. Ask for more here: a bigger sandbox is only made on request. You pay for what you use. Changes via PATCH apply at the next restart. The disk is not configurable.
           */
          memory_mb?: number;
          /** @description A human-readable name for the sandbox. */
          name: string;
          outbound?: components["schemas"]["OutboundPolicy"];
          /**
           * @description Let the sandbox reach, and be reached by, the other sandboxes and VMs of its app over the private network. Off by default: a sandbox reaches the internet and nothing else in your app.
           * @default false
           */
          private_networking?: boolean;
          /**
           * @description Let anyone reach the sandbox's ports without its traffic access token. Off by default: private URLs require a token. Turn it on or off later with PATCH.
           * @default false
           */
          public_traffic?: boolean;
          /** @description The region to create the sandbox in. Omit for the home region, or, with `snapshot_id` or `template`, the snapshot's region. A region that is not the snapshot's, or that is not offered, is refused, as is mounting a volume of another region. Fork, restore and snapshot stay in their source's region. */
          region?: string;
          repo?: components["schemas"]["SandboxRepoInput"];
          /** @description Create the sandbox from this snapshot: its disk starts as a copy of the snapshot's, in the snapshot's app, at the shape the snapshot was captured at (a memory snapshot's shape is fixed: `vcpus` or `memory_mb` that differ are 400 `shape_fixed_by_snapshot`; PATCH the sandbox after, and restart). A snapshot that is still being captured is 409 `snapshot_not_ready`: retry once it is ready. One whose capture failed is 409 `snapshot_failed`: it is never retried, so take a new snapshot. One in another app or tenant is 404. */
          snapshot_id?: string;
          /** @description Create the sandbox from a template: `name` is the newest ready version, `name:tag` the version that tag is on. It is the same as `snapshot_id` of that version. Not with `snapshot_id`. */
          template?: string;
          /**
           * Format: int32
           * @description Expires after 1200 seconds (20 minutes) by default, even during activity. Send `null` for no deadline. Change it later with PATCH. Read the deadline in `expires_at`.
           */
          ttl_seconds?: number | null;
          /**
           * Format: int32
           * @description Virtual CPUs, from 1 to your plan's maximum. Defaults to the captured size for snapshots and templates, otherwise to 4, or your plan's maximum if that is lower. Ask for more here: a bigger sandbox is only made on request. Change it later with PATCH; it applies at the next restart (a resume keeps the shape the sandbox was paused at).
           */
          vcpus?: number;
          /** @description Volumes to mount, up to 8. A volume outlives the sandbox. One sandbox has a volume at a time: one that another sandbox has is 409 `volume_in_use`, with that sandbox's ID, and nothing is made. If that sandbox is being deleted, the create is accepted and starts once it is gone. With `snapshot_id` or `template`, a volume you mount takes the place of the snapshot's at the same path, and the sandbox starts from the snapshot's files, not its memory (`source.restored` is `filesystem`). Making a volume at the workspace's `max_volumes` or `max_volume_gib` is 403 `plan_limit`. An API key also needs `volume.create`. */
          volumes?: components["schemas"]["SandboxVolumeInput"][];
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxDetail"];
        };
      };
      /** @description bad_input, value_not_sealed, region_unknown, region_mismatch, shape_fixed_by_snapshot, repo_not_with_snapshot, ports_invalid, outbound_mode_conflict, outbound_empty_allow_list, outbound_entry_invalid, outbound_private_range, outbound_too_many, outbound_needs_isolated, outbound_mode_invalid */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized, plan_limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxCreateForbidden"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, snapshot_not_ready, snapshot_failed, repo_connection_ambiguous, idempotency_conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description outbound_unsupported: The provider cannot enforce this policy. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description create_rate, rate */
      429: {
        headers: {
          /** @description Seconds before retrying create_rate or a tenant creation rate refusal (rate). */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description overloaded, unavailable */
      503: {
        headers: {
          /** @description Seconds before retrying overloaded. */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Get": {
    parameters: {
      query?: {
        /** @description Hold the request until the sandbox is no longer starting. The only value is `active`; any other is 400. */
        wait?: "active";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxDetail"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too many concurrent waits for this tenant. Retry later or omit wait. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Waiting is unavailable. Retry later or omit wait. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional. The sandbox's `version` in quotes, as in its `ETag`: `If-Match: "7"`. When the sandbox has another version, the request returns 412 `version_conflict` and changes nothing: read the sandbox again and decide. Omit it to apply the request whatever the version. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description version_conflict: If-Match named a version the sandbox no longer has; nothing was changed */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional. The sandbox's `version` in quotes, as in its `ETag`: `If-Match: "7"`. When the sandbox has another version, the request returns 412 `version_conflict` and changes nothing: read the sandbox again and decide. Omit it to apply the request whatever the version. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The first HTTP port serves the sandbox URL. Each remaining port has its own URL at `{sandbox_id}-{port}`. Choose up to 16 distinct ports from 1 to 65535 excluding the reserved execution and control ports. Send [] to remove all HTTP ports. Exec is independent. Replace the list without restarting or waking the sandbox. Omit to keep it. On 503 ports_not_applied, retry the requested routing fields without ttl_seconds. */
          http_ports?: number[];
          /**
           * Format: int32
           * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration. Omit to keep the current setting.
           */
          idle_ttl_seconds?: number | null;
          /** @description Labels to set (a string) or remove (null), by key. Up to 10 labels in all. */
          labels?: {
            [key: string]: unknown;
          };
          /**
           * Format: int32
           * @description Memory in MiB: a positive multiple of 512, up to your plan's maximum. Stored at once, applied at the next restart (a resume keeps the shape the sandbox was paused at): `resources_pending` is true until then. The disk is not configurable.
           */
          memory_mb?: number;
          outbound?: components["schemas"]["OutboundPolicy"];
          /** @description Turn public access on (anyone reaches the sandbox's ports) or off (private URLs require a token). It is in force on the running and the sleeping sandbox before this request returns, and a sleeping sandbox stays asleep. A `503 public_traffic_not_applied` means it is stored and not in force yet: retry the requested policy and routing fields without `ttl_seconds`. */
          public_traffic?: boolean;
          /**
           * Format: int32
           * @description Omit to keep the deadline. Send `null` to clear it or 1 to 31536000 seconds to replace it. Each successful database write starts a new countdown, including a retry. Check `expires_at` with GET after a lost response. The lifetime applies regardless of activity. Once due, a periodic sweep can begin deletion. A lifetime change returns 409 while the sandbox is draining or deleting.
           */
          ttl_seconds?: number | null;
          /**
           * Format: int32
           * @description Virtual CPUs, from 1 to your plan's maximum. Stored at once, applied at the next restart (a resume keeps the shape the sandbox was paused at): `resources_pending` is true until then.
           */
          vcpus?: number;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxDetail"];
        };
      };
      /** @description bad_input, ports_invalid, outbound_mode_conflict, outbound_empty_allow_list, outbound_entry_invalid, outbound_private_range, outbound_too_many, outbound_needs_isolated, outbound_mode_invalid */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized, plan_limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, node_unavailable, not_supported, not_ready */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description version_conflict: If-Match named a version the sandbox no longer has; nothing was changed */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description outbound_unsupported: The provider cannot enforce this policy. */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable, ports_not_applied, public_traffic_not_applied, outbound_not_applied */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Activity": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxActivity"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/ListEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description session_sandbox_env */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/MergeEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The full set of variables for the group, each sealed by the client to the node public key. */
          vars: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, from_with_fields, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed, env_too_large */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description session_sandbox_env, generation_conflict, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/SetEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
        /** @description The variable's name. */
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          value: components["schemas"]["SealedEnvVar"];
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input, allowed_hosts_invalid, allowed_hosts_required, env_name_reserved, from_with_fields, generation_invalid, generation_required, in_url_invalid, key_changed, refs_invalid, secret_in_setting, value_not_sealed, env_too_large */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description session_sandbox_env, generation_conflict, would_expose */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/DeleteEnv": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
        /** @description The variable's name. */
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description session_sandbox_env */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/ExecToken": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * Format: date-time
           * @description Requested RFC 3339 deadline, for example five minutes from now. It must still be in the future after rounding down to a whole UTC second. The default and maximum are 24 hours from minting for an API key and 10 minutes for a person's login. Later deadlines are capped.
           */
          expires_at?: string;
        };
      };
    };
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxExecToken"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/EndSession": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Fork": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional client key; replaying a fork with the same key returns the first fork instead of making another. */
        "Idempotency-Key"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox to fork */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * Format: int32
           * @description How many sandboxes to start. Defaults to 1.
           * @default 1
           */
          count?: number;
          /** @description Environment variables for the children, each sealed by the client to the node public key (GET /v1/node-key), merged over the source's by key: a key given here replaces the whole source variable, so its `generation` is the source's plus one (1 for a new key). A plain string is refused. */
          env_vars?: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
          /**
           * Format: int32
           * @description Idle deletion after 3600 to 31536000 seconds without activity. Null disables idle deletion. Expiration still applies. Cleanup checks hourly by default, only after created_at + idle_ttl_seconds. The sweep rounds the start of the window down to the hour. This use of hourly meter data errs toward active. A stale meter keeps the sandbox. A sandbox that was never metered can be eligible without other evidence of activity. A probe can wake a VM to check for running work. Enforcement depends on worker configuration. Idle deletion is off by default.
           */
          idle_ttl_seconds?: number | null;
          /** @description Labels to set (a string) or remove (null) on the children, over the source's. Up to 10 in all. */
          labels?: {
            [key: string]: unknown;
          };
          /**
           * Format: int32
           * @description Memory in MiB for the children, with `mode` `filesystem` only: a positive multiple of 512, up to your plan's maximum.
           */
          memory_mb?: number;
          /**
           * @description What the children keep. `memory` (the default): the files and the running processes. `filesystem`: the files only; the children boot.
           * @default memory
           * @enum {string}
           */
          mode?: "filesystem" | "memory";
          /**
           * Format: int32
           * @description Expires after 1200 seconds (20 minutes) by default, even during activity. Send `null` for no deadline. Change it later with PATCH. Read the deadline in `expires_at`.
           */
          ttl_seconds?: number | null;
          /**
           * Format: int32
           * @description Virtual CPUs for the children, with `mode` `filesystem` only. A memory fork keeps the source's shape.
           */
          vcpus?: number;
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ForkResult"];
        };
      };
      /** @description bad_input, shape_fixed_by_snapshot */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized, plan_limit, snapshot_limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, not_supported, paused, not_ready, idempotency_conflict, resources_pending */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate, snapshot_rate */
      429: {
        headers: {
          /** @description Seconds before retrying snapshot_rate. */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Pause": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional. The sandbox's `version` in quotes, as in its `ETag`: `If-Match: "7"`. When the sandbox has another version, the request returns 412 `version_conflict` and changes nothing: read the sandbox again and decide. Omit it to apply the request whatever the version. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Sandbox"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, not_supported, node_unavailable */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description version_conflict: If-Match named a version the sandbox no longer has; nothing was changed */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/PreviewToken": {
    parameters: {
      query?: {
        /** @description Optional shorter link lifetime in seconds, capped by the current sandbox deadline. */
        ttl_seconds?: number;
        /** @description Published HTTP port to preview. Defaults to the first. */
        port?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Created response. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxPreviewToken"];
        };
      };
      /** @description bad_input: Invalid sandbox ID or ttl_seconds, or the sandbox has expired. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, already_public: The sandbox is draining or deleting (conflict), or already has a public preview URL (already_public). */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Private previews are not configured on this deployment. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Restart": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional single nonblank UTF-8 value of up to 255 characters without commas. Scoped to this sandbox for two minutes from acceptance. Replaying does not extend the window. */
        "Idempotency-Key"?: string;
        /** @description Optional. The sandbox's `version` in quotes, as in its `ETag`: `If-Match: "7"`. When the sandbox has another version, the request returns 412 `version_conflict` and changes nothing: read the sandbox again and decide. Omit it to apply the request whatever the version. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Sandbox"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, paused, not_ready, not_supported, node_unavailable */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description version_conflict: If-Match named a version the sandbox no longer has; nothing was changed */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/Resume": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional. The sandbox's `version` in quotes, as in its `ETag`: `If-Match: "7"`. When the sandbox has another version, the request returns 412 `version_conflict` and changes nothing: read the sandbox again and decide. Omit it to apply the request whatever the version. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Sandbox"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict, not_supported */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description version_conflict: If-Match named a version the sandbox no longer has; nothing was changed */
      412: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Sandboxes/IssueSshCertificate": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The sandbox ID */
        sandbox_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description User's SSH public key in OpenSSH format */
          public_key: string;
          /**
           * Format: int64
           * @description Certificate validity in seconds (default: 3600, max: 86400). A person's login gets 600 at most. Use the returned `valid_until`.
           * @default 3600
           */
          ttl_seconds?: number;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SSHCertificateResult"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description forbidden, unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SandboxFailure"];
        };
      };
    };
  };
  "Services/List": {
    parameters: {
      query?: {
        /** @description Filter by app ID */
        app_id?: string;
        /** @description Filter by ref (e.g., 'production', 'pr-123') */
        ref?: string;
        /** @description Filter by service name */
        name?: string;
        /** @description Filter by status */
        status?: (
          | "created"
          | "active"
          | "degraded"
          | "inactive"
          | "failed"
          | "paused"
          | "stopping"
          | "draining"
          | "deleting"
          | "deleted"
        )[];
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?:
          | "created_at"
          | "-created_at"
          | "+created_at"
          | "name"
          | "-name"
          | "+name";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["ServiceInfo"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized: Access denied or the resource is unavailable. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: The authorization subject disappeared during the request. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The app ID */
          app_id?: string;
          /**
           * @description Create the service's instance already asleep (scale-to-zero) instead of booting it. 'deep' provisions the instance and parks it without ever booting — zero compute until the first request cold-wakes it. Omit to boot normally.
           * @enum {string}
           */
          asleep?: "deep";
          /** @description Command to run in release mode before starting (e.g., 'npm run build') */
          build_command?: string;
          /** @description Command to run in dev mode (e.g., 'npm run dev') */
          dev_command?: string;
          /** @description Environment variables to set on the service at creation time, each sealed by the client to the node public key (GET /v1/node-key) to the tenant's node key. Passed directly to the first deployment. */
          env_vars?: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
          /** @description Git branch/ref to deploy (for git-backed services) */
          git_ref?: string;
          /** @description Shell command to verify the service is healthy (e.g., 'curl -f http://localhost:3000/health'). Omit to use auto-detection. */
          health_check_command?: string;
          /** @description The first port serves the service URL. Each remaining port has a numbered URL. Omit to detect one port or send [] to disable HTTP. */
          http_ports?: number[];
          /**
           * @description How the service runs: 'dev' (dev_command, file sync) or 'release' (build pipeline, start_command). Defaults to 'release'.
           * @enum {string}
           */
          mode?: "dev" | "release";
          /** @description The service name for the service (e.g., 'api', 'db', 'worker') */
          name: string;
          /** @description OCI image reference (e.g., 'nginx:1.25', 'ghcr.io/org/app:v2') */
          oci_image?: string;
          /** @description The ref label (e.g., 'production', 'pr-123'). Defaults based on mode: 'production' for release, 'dev' for dev. */
          ref?: string;
          /** @description Command to run once when Instance is created (e.g., 'npm install') */
          setup_command?: string;
          /** @description The platform's repository id, as returned by the code-host endpoints. Replaces github_repo_id: a string, because not every code host numbers repositories. */
          source_repo_id?: string;
          /**
           * @description Whether SSH access is enabled via tunnel proxy
           * @default true
           */
          ssh_enabled?: boolean;
          /** @description Command to run in release mode after build (e.g., 'npm start') */
          start_command?: string;
          /** @description TCP ports to expose via tunnel proxy (e.g., 5432 for Postgres) */
          tcp_ports?: number[];
          /** @description Working directory for commands (defaults to /app) */
          working_dir?: string;
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ServiceInfo"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized: Access denied or the resource is unavailable. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: The authorization subject disappeared during the request. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Get": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ServiceInfo"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized: Access denied or the resource is unavailable. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: The authorization subject disappeared during the request. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Delete": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/GetDiscovery": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ServiceDiscoveryResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/ListEnvVars": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/BulkSetEnvVars": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The full set of variables for the group, each sealed by the client to the node public key. */
          vars: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/MergeEnvVars": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The full set of variables for the group, each sealed by the client to the node public key. */
          vars: {
            [key: string]: components["schemas"]["SealedEnvVar"];
          };
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EnvVarsResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/SetEnvVar": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
        /** @description The environment variable name */
        key: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          value: components["schemas"]["SealedEnvVar"];
        };
      };
    };
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/DeleteEnvVar": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
        /** @description The environment variable name */
        key: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/ListLifecycleExecutions": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
        /** @description Maximum number of executions to return */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["LifecycleExecution"][];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Restart": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/UpdateRevision": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Update build command */
          build_command?: string;
          /** @description Reset these keys. Clearing http_ports restores automatic detection. Omit keys you clear from the rest of the request. */
          clear?: string[];
          /** @description Update dev command */
          dev_command?: string;
          /** @description Branch, tag or commit to deploy. A push to this ref redeploys the service. */
          git_ref?: string;
          /** @description Shell command to verify the service is healthy (e.g., 'curl -f http://localhost:3000/health'). Omit to use auto-detection. */
          health_check_command?: string;
          /** @description Replace the ordered list. The first port serves the service URL. Send [] to disable HTTP or clear this key to restore detection. */
          http_ports?: number[];
          /** @description Update OCI image reference. A changed image is resolved first and deploys when it is resolved; has_pending_revision stays true until then. Any other change keeps the image already resolved. */
          oci_image?: string;
          /** @description Update setup command */
          setup_command?: string;
          /** @description Repository to deploy from, by its platform id from GET /v1/code-hosts/{provider}/repos. Must be a repository you can write to. Set with git_ref, or on its own to keep the current ref. */
          source_repo_id?: string;
          /** @description Update SSH access */
          ssh_enabled?: boolean;
          /** @description Update start command */
          start_command?: string;
          /** @description Update TCP ports */
          tcp_ports?: number[];
          /** @description Update working directory */
          working_dir?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ServiceInfo"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized: Access denied or the resource is unavailable. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: The authorization subject disappeared during the request. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/ListRevisions": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
        /** @description Maximum number of revisions to return */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ServiceRevisionResult"][];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized: Access denied or the resource is unavailable. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: The authorization subject disappeared during the request. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/IssueSshCertificate": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description User's SSH public key in OpenSSH format */
          public_key: string;
          /**
           * Format: int64
           * @description Certificate validity in seconds (default: 3600, max: 86400). A person's login gets 600 at most. Use the returned `valid_until`.
           * @default 3600
           */
          ttl_seconds?: number;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SSHCertificateResult"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Start": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Services/Stop": {
    parameters: {
      query?: {
        /** @description The ref to use when looking up by name (default: 'production') */
        ref?: string;
        /** @description Filter by mode (dev or release) */
        mode?: "dev" | "release";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The service ID or name */
        service_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict: Conflict response. */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Snapshots/List": {
    parameters: {
      query?: {
        /** @description Only snapshots captured from this sandbox. */
        sandbox_id?: string;
        /** @description Only versions of this template. */
        template?: string;
        /** @description Case-sensitive tag on the specified template. Requires template. The name latest and all-digit names are reserved. */
        tag?: string;
        /** @description Only snapshots in these states. Repeat to include multiple states. */
        status?: ("creating" | "ready" | "failed")[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Snapshot"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
    };
  };
  "Snapshots/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
        /** @description Optional client key; replaying a create with the same key returns the original snapshot instead of making another. */
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /**
           * @description What to capture. `memory` (the default) keeps the sandbox's running processes as well as its files: a sandbox created from it resumes where the source was. `filesystem` keeps the files only. A memory snapshot is refused while the sandbox has a changed size that has not booted (409 `resources_pending`: restart it first). Every data volume is copied with the disk, and each sandbox made from the capture gets its own copies at the same mount paths, independent of the source's. With `mode: memory` the disk and every volume are cut at the same paused instant as the memory. With `mode: filesystem` the sandbox keeps running, so the disk and each volume are copied within moments of each other but not at one instant. In memory mode, the source pauses briefly during capture and keeps running afterwards.
           * @default memory
           * @enum {string}
           */
          mode?: "filesystem" | "memory";
          /** @description A note on the build, shown in its template's history. Needs `template`. */
          note?: string;
          /** @description The sandbox to capture. */
          sandbox_id: string;
          startup?: components["schemas"]["SnapshotStartup"];
          /** @description Tags to put on the snapshot the moment it is ready, at most 10, each taken from any other build of the template. Needs `template`. Neither `latest` nor a number is a tag: the bare name is the newest ready build. */
          tags?: string[];
          /** @description Save the snapshot as the next build of this template, made if the app has none of this name: a name that `POST /v1/sandboxes` takes as `template`, resolving to the highest-numbered ready build. Lowercase letters, digits and dashes. */
          template?: string;
        };
      };
    };
    responses: {
      /** @description Accepted response. */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Snapshot"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthorized, snapshot_limit */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description paused, not_ready, not_supported, resources_pending, idempotency_conflict, conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description snapshot_rate */
      429: {
        headers: {
          /** @description Seconds before retrying snapshot_rate. */
          "Retry-After"?: number;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
    };
  };
  "Snapshots/Get": {
    parameters: {
      query?: {
        /** @description Wait for a terminal capture state. The only value is `ready`. */
        wait?: "ready";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The snapshot ID */
        snapshot_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Snapshot"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description rate */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unavailable */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
    };
  };
  "Snapshots/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The snapshot ID */
        snapshot_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description snapshot_tagged, snapshot_in_use, snapshot_not_ready */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
    };
  };
  "Snapshots/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional. The snapshot's tags as in its `ETag`: `If-Match: "prod,v2"`, in any order. When the snapshot has another set, the request returns 412 `version_conflict` and changes nothing: read the snapshot again and decide. Omit it to apply the request whatever the tags. Any other form is 400. */
        "If-Match"?: string;
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The snapshot ID */
        snapshot_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The snapshot's tags: at most 10, each 1 to 63 letters, digits, dots, dashes or underscores, starting with a letter or digit. Neither `latest` nor a number is a tag: the bare name is the newest ready build. */
          tags?: string[];
          /** @description Save the snapshot as the next build of this template: a name that `POST /v1/sandboxes` takes as `template`. Lowercase letters, digits and dashes. Allowed once, while the snapshot has none. */
          template?: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Snapshot"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description snapshot_not_ready, template_required, template_fixed, not_supported */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SnapshotFailure"];
        };
      };
    };
  };
  "Templates/List": {
    parameters: {
      query?: {
        /** @description Only this app's templates. */
        app_id?: string;
        /** @description Only templates whose name contains this, ignoring case. */
        search?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Template"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Templates/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The template ID */
        template_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Template"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Templates/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The template ID */
        template_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_in_use: A sandbox created from one of the template's builds still exists */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Templates/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The template ID */
        template_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Whether to build each new commit of the followed branch. */
          auto_rebuild: boolean;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Template"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description company_sign_in_required: Forbidden response. */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description snapshot_in_use: A sandbox created from one of the template's builds still exists */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/List": {
    parameters: {
      query?: {
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Tenant"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The tenant ID to look up */
        tenant_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Tenant"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The ID of the org to update */
        tenant_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The display name of the org */
          display_name: string;
          /** @description The name of the org */
          name: string;
          profile: components["schemas"]["TenantProfile"];
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Tenant"];
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description Unsupported media type. Send application/json. */
      415: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            message: string;
            name: string;
          };
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Tenants/ListMembersByTenant": {
    parameters: {
      query?: {
        /** @description The role of the members to list */
        role?: ("owner" | "admin" | "member")[];
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
        /** @description Sort direction. Bare field name or -/+ prefix (e.g. '+timestamp' for ascending). */
        sort_by?: "created_at" | "-created_at" | "+created_at";
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The tenant ID to look up */
        tenant_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["TenantMember"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthorized */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: The request deadline elapsed. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Volumes/List": {
    parameters: {
      query?: {
        /** @description Only this app's volumes. */
        app_id?: string;
        /** @description Only volumes with exactly this name. */
        name?: string;
        /** @description A base64 encoded cursor that can be used to paginate results. */
        after?: string;
        /** @description The maximum number of results to return. */
        limit?: number;
      };
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": {
            /** @description An array of results. */
            data: components["schemas"]["Volume"][];
            /** @description Whether there are more results available. */
            has_more: boolean;
            /** @description The cursor for the next page of results as a base64 encoded string. */
            next_page?: string;
          };
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description plan_limit: The workspace is at one of its volume limits (`cause`: `limit`, `max`, `used`) */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description volume_in_use: A sandbox has the volume */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Volumes/Create": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description The app the volume is in. Omit to use the tenant's default app, where a sandbox created without `app_id` goes. */
          app_id?: string;
          /** @description Unique among the app's volumes. A lowercase letter, then lowercase letters, digits and `-`, up to 63 characters. */
          name: string;
          /**
           * @description Whether many sandboxes can mount the volume at once. Fixed when the volume is made. Only `false` is available today: `true` is 400.
           * @default false
           */
          shared?: boolean;
        };
      };
    };
    responses: {
      /** @description The app already had a volume of this name. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Volume"];
        };
      };
      /** @description The volume was made. */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Volume"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description plan_limit: The workspace is at one of its volume limits (`cause`: `limit`, `max`, `used`) */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description volume_in_use: A sandbox has the volume */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Volumes/Get": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The volume ID */
        volume_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Volume"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description plan_limit: The workspace is at one of its volume limits (`cause`: `limit`, `max`, `used`) */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description volume_in_use: A sandbox has the volume */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Volumes/Delete": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The volume ID */
        volume_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description No Content response. */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description plan_limit: The workspace is at one of its volume limits (`cause`: `limit`, `max`, `used`) */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description volume_in_use: A sandbox has the volume */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Volumes/Update": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path: {
        /** @description The volume ID */
        volume_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": {
          /** @description Unique among the app's volumes. A lowercase letter, then lowercase letters, digits and `-`, up to 63 characters. */
          name: string;
        };
      };
    };
    responses: {
      /** @description OK response. */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Volume"];
        };
      };
      /** @description bad_input: Bad Request response. */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unauthenticated: Unauthorized response. */
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description plan_limit: The workspace is at one of its volume limits (`cause`: `limit`, `max`, `used`) */
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_found: Not Found response. */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description volume_in_use: A sandbox has the volume */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description rate: Too Many Requests response. */
      429: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description internal: Internal Server Error response. */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description not_implemented: Not Implemented response. */
      501: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description unavailable: Service Unavailable response. */
      503: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
      /** @description timeout: Gateway Timeout response. */
      504: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Failure"];
        };
      };
    };
  };
  "Realtime/Connect": {
    parameters: {
      query?: never;
      header?: {
        /** @description Optional workspace ID. Must agree with the credential scope and the resource owner. Selecting a workspace does not grant permissions. */
        "x-tenant-id"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Switching Protocols response. */
      101: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RealtimeServerMessage"];
        };
      };
    };
  };
}

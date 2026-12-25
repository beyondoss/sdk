// Runs the scenario in a Cloudflare Worker: one request, one run.
import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import { scenario } from "./scenario.ts";

interface Env {
  readonly BEYOND_API_KEY: string;
  readonly BEYOND_BASE_URL: string;
  readonly RUNTIME_RUN: string;
}

export default {
  async fetch(_request: Request, env: Env): Promise<Response> {
    try {
      const beyond = new Beyond({
        apiKey: env.BEYOND_API_KEY,
        baseUrl: env.BEYOND_BASE_URL,
      });
      const labels = { "sdk-e2e": env.RUNTIME_RUN };
      const steps = await scenario(beyond, isBeyondError, labels);
      return Response.json({ steps });
    } catch (error) {
      return Response.json({ failed: String(error) });
    }
  },
};

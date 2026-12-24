// Do anything else on Beyond.
import { beyond, isBeyondError } from "@beyond.dev/sdk";

// Every operation, typed from the API's spec.
const { data: apps } = await beyond.api.GET("/v1/apps");
for (const app of apps) console.log(app.id, app.name);

try {
  await beyond.api.GET("/v1/apps/{app_id}", {
    params: { path: { app_id: "0123456789abc" } },
  });
} catch (error) {
  // The same errors as everywhere else.
  if (!isBeyondError(error, "not_found")) throw error;
  console.log(error.hint);
}

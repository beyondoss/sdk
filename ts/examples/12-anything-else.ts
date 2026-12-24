// Do anything else on Beyond.
import { beyond, isBeyondError } from "@beyond.dev/sdk";

// Every operation, typed from the API's spec.
const apps = await beyond.api.GET("/v1/apps");
console.log(apps);

try {
  const app = await beyond.api.GET("/v1/apps/{app_id}", {
    params: { path: { app_id: "0123456789abc" } },
  });
  console.log(app.name);
} catch (error) {
  // The same errors as everywhere else.
  if (!isBeyondError(error, "not_found")) throw error;
  console.log(error.hint);
}

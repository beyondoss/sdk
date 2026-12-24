import type { CallOptions } from "./common.js";
import type { paths } from "./generated/platform.js";

type Method = "get" | "put" | "post" | "delete" | "patch";

type Operation<P extends keyof paths, M extends Method> = Exclude<
  paths[P][M],
  undefined
>;

/**
 * The paths that have this method.
 *
 * @example
 * type Readable = PathsWith<"get">;
 */
export type PathsWith<M extends Method> = {
  [P in keyof paths]: paths[P][M] extends object ? P : never;
}[keyof paths];

// Keeps only the parameter groups the operation has, each as optional as the spec says.
type Params<O> = O extends { parameters: infer P } ? {
    [K in keyof P as [Exclude<P[K], undefined>] extends [never] ? never : K]:
      P[K];
  }
  : object;

type Body<O> = O extends
  { requestBody: { content: { "application/json": infer B } } } ? { body: B }
  : O extends { requestBody?: { content: { "application/json": infer B } } }
    ? { body?: B }
  : { body?: never };

type Input<O> = Partial<Params<O>> extends Params<O>
  ? Body<O> & CallOptions & { params?: Params<O> }
  : Body<O> & CallOptions & { params: Params<O> };

type Success<R> = {
  [S in keyof R]: S extends 200 | 201 | 202
    ? R[S] extends { content: { "application/json": infer B } } ? B : undefined
    : S extends 204 ? undefined
    : never;
}[keyof R];

type Output<O> = O extends { responses: infer R } ? Success<R> : never;

type Args<I> = Partial<I> extends I ? [init?: I] : [init: I];

type Call<M extends Method> = <P extends PathsWith<M>>(
  path: P,
  ...args: Args<Input<Operation<P, M>>>
) => Promise<Output<Operation<P, M>>>;

/**
 * Every Beyond operation, typed from the API's spec. Field names are exactly
 * the API's (`app_id`), as in the API reference. It returns the body and
 * throws `BeyondError`, like everything else.
 *
 * Answers are not checked: they are typed by the spec alone, unlike what the
 * rest of the SDK reads.
 *
 * It does not encrypt: use `envVars` and `env` for variables.
 *
 * @example
 * const app = await beyond.api.GET("/v1/apps/{app_id}", { params: { path: { app_id } } });
 */
export interface ApiClient {
  readonly GET: Call<"get">;
  readonly PUT: Call<"put">;
  readonly POST: Call<"post">;
  readonly PATCH: Call<"patch">;
  readonly DELETE: Call<"delete">;
}

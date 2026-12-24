// The engine's declarations name one DOM type, and this package compiles
// without the DOM. Node's own is the same shape.
type ReadableStreamReadResult<T> =
  import("node:stream/web").ReadableStreamReadResult<T>;

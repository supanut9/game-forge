import type { ProtocolErrorCode } from "./types.ts";

/** Error with a protocol error code; adapters throw it so handleRequest can map it 1:1. */
export class ProtocolError extends Error {
  constructor(
    public readonly code: ProtocolErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProtocolError";
  }
}

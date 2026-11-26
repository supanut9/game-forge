// JSON Schema (draft-07, Ajv-compatible) for Game Control Protocol requests and responses.
import { PROTOCOL_METHODS } from "./types.ts";

const inputFrame = {
  type: "object",
  additionalProperties: { type: ["boolean", "number"] },
} as const;

const selector = {
  type: "object",
  additionalProperties: false,
  properties: {
    type: { type: "string" },
    id: { type: "string" },
    within: {
      type: "object",
      required: ["x", "y", "r"],
      additionalProperties: false,
      properties: { x: { type: "number" }, y: { type: "number" }, r: { type: "number", minimum: 0 } },
    },
  },
} as const;

const trace = {
  type: "object",
  required: ["format", "game", "seed", "frames"],
  properties: {
    format: { const: "trace/v1" },
    game: { type: "string" },
    seed: { type: "number" },
    level: { type: ["string", "null"] },
    end: { type: "integer", minimum: 0 },
    frames: {
      type: "array",
      items: { type: "object", required: ["f", "input"], properties: { f: { type: "integer", minimum: 0 }, input: inputFrame } },
    },
    calls: {
      type: "array",
      items: { type: "object", required: ["f", "cmd"], properties: { f: { type: "integer", minimum: 0 }, cmd: { type: "string" }, args: {} } },
    },
    expect: { type: "object" },
  },
} as const;

const empty = { type: "object", maxProperties: 0 } as const;

/** Params schema per method (undefined params are always allowed where the schema is `empty`). */
export const paramsSchemas = {
  hello: empty,
  reset: {
    type: "object",
    required: ["seed"],
    additionalProperties: false,
    properties: { seed: { type: "number" }, level: { type: "string" } },
  },
  step: {
    type: "object",
    required: ["frames"],
    additionalProperties: false,
    properties: { frames: { type: "integer", minimum: 0 }, input: inputFrame },
  },
  getState: { type: "object", additionalProperties: false, properties: { path: { type: "string" } } },
  query: selector,
  call: { type: "object", required: ["cmd"], additionalProperties: false, properties: { cmd: { type: "string", minLength: 1 }, args: {} } },
  snapshot: { type: "object", additionalProperties: false, properties: { id: { type: "string" } } },
  restore: { type: "object", required: ["id"], additionalProperties: false, properties: { id: { type: "string" } } },
  replay: { type: "object", required: ["trace"], additionalProperties: false, properties: { trace, until: { type: "integer", minimum: 0 } } },
  events: { type: "object", additionalProperties: false, properties: { sinceFrame: { type: "integer", minimum: 0 }, type: { type: "string" } } },
  metrics: empty,
  ui: empty,
  screenshot: empty,
  raw: { type: "object", required: ["op"], additionalProperties: false, properties: { op: { type: "string" }, args: {} } },
} as const;

export const protocolRequestSchema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  $id: "https://game-forge.dev/schemas/gcp-request.v1.json",
  title: "Game Control Protocol request",
  type: "object",
  required: ["method"],
  additionalProperties: false,
  properties: {
    id: { type: ["string", "number"] },
    method: { enum: [...PROTOCOL_METHODS] },
    params: {},
  },
  allOf: PROTOCOL_METHODS.map((m) => ({
    if: { properties: { method: { const: m } } },
    then: { properties: { params: paramsSchemas[m] } },
  })),
} as const;

export const protocolResponseSchema = {
  $schema: "http://json-schema.org/draft-07/schema#",
  $id: "https://game-forge.dev/schemas/gcp-response.v1.json",
  title: "Game Control Protocol response",
  oneOf: [
    {
      type: "object",
      required: ["ok", "result"],
      properties: { id: { type: ["string", "number"] }, ok: { const: true }, result: {} },
    },
    {
      type: "object",
      required: ["ok", "error"],
      properties: {
        id: { type: ["string", "number"] },
        ok: { const: false },
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { enum: ["bad_request", "unknown_method", "unsupported", "not_found", "game_error"] },
            message: { type: "string" },
          },
        },
      },
    },
  ],
} as const;

/** Both schemas in one object, e.g. for Ajv addSchema or docs generation. */
export const protocolSchema = { request: protocolRequestSchema, response: protocolResponseSchema, params: paramsSchemas } as const;

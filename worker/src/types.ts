import { capabilitiesFor, userPayload } from "./users";

export type Role = "owner" | "director" | "manager" | "setter";

export type UserStatus = "active" | "disabled";

export interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface R2Object {
  key: string;
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
  writeHttpMetadata(headers: Headers): void;
}

export interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | R2Object | null>;
  put(key: string, value: ReadableStream<Uint8Array>, options?: { httpMetadata?: { contentType?: string } }): Promise<R2Object | null>;
  delete(key: string | string[]): Promise<void>;
  list(options?: { cursor?: string; limit?: number; prefix?: string }): Promise<{ objects: R2Object[]; truncated: boolean; cursor?: string }>;
}

export interface Queue<T> {
  send(message: T, options?: { delaySeconds?: number }): Promise<void>;
}

export interface QueueMessage<T> {
  body: T;
  attempts: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

export interface QueueBatch<T> {
  messages: QueueMessage<T>[];
}

export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export interface ScheduledController {
  cron: string;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  RECORDINGS: R2Bucket;
  TRANSCRIPTION_QUEUE: Queue<{ jobId: string }>;
  AI: AiBinding;
  RELEASE: string;
  R2_PREFIX?: string;
  CREDENTIAL_MODE?: "pbkdf2" | "hmac";
  CREDENTIAL_PEPPER?: string;
  GROQ_API_KEY?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
}

export interface UserRow {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: Role;
  status: UserStatus;
  supervisor_user_id?: string;
  credential_verifier: string;
  created_at: string;
  updated_at: string;
}

export interface SessionUser extends ReturnType<typeof userPayload> {
  capabilities: ReturnType<typeof capabilitiesFor>;
}

export type WorkflowRow = Record<string, unknown>;

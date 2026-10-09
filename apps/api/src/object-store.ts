import { AwsClient } from "aws4fetch";

/** Knowledge uploads. Separate from the backup bucket and its credentials. */
export interface ObjectStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export class ObjectStoreError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "ObjectStoreError";
  }
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const REQUEST_TIMEOUT_MS = 30_000;

export function knowledgeObjectKey(workspaceId: string, sourceId: string): string {
  if (!SAFE_ID.test(workspaceId) || !SAFE_ID.test(sourceId)) throw new ObjectStoreError("invalid_key", false);
  return `knowledge/${workspaceId}/${sourceId}`;
}

export function r2ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim() ?? "";
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  const bucket = env.R2_BUCKET?.trim() ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** S3 API on Cloudflare R2, signed with SigV4. Keys only ever start with `knowledge/`. */
export class R2ObjectStore implements ObjectStore {
  private readonly client: AwsClient;

  constructor(
    private readonly config: R2Config,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.client = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: "s3", region: "auto" });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const response = await this.send(key, { method: "PUT", body: new Uint8Array(body), headers: { "content-type": contentType } });
    if (!response.ok) throw failure(response.status);
  }

  async get(key: string): Promise<Buffer> {
    const response = await this.send(key, { method: "GET" });
    if (response.status === 404) throw new ObjectStoreError("object_missing", false);
    if (!response.ok) throw failure(response.status);
    return Buffer.from(await response.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const response = await this.send(key, { method: "DELETE" });
    if (!response.ok && response.status !== 404) throw failure(response.status);
  }

  private async send(key: string, init: RequestInit): Promise<Response> {
    if (!key.startsWith("knowledge/")) throw new ObjectStoreError("invalid_key", false);
    const path = key.split("/").map(encodeURIComponent).join("/");
    const url = `https://${this.config.accountId}.r2.cloudflarestorage.com/${this.config.bucket}/${path}`;
    try {
      const signed = await this.client.sign(url, init);
      return await this.fetchImpl(signed, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (error) {
      if (error instanceof ObjectStoreError) throw error;
      throw new ObjectStoreError(error instanceof Error && error.name === "TimeoutError" ? "storage_timeout" : "storage_unreachable", true);
    }
  }
}

function failure(status: number): ObjectStoreError {
  if (status === 401 || status === 403) return new ObjectStoreError("storage_denied", false);
  return new ObjectStoreError(`storage_${status}`, status >= 500 || status === 429);
}

export function objectStoreFromEnv(env: NodeJS.ProcessEnv = process.env): ObjectStore | null {
  const config = r2ConfigFromEnv(env);
  return config ? new R2ObjectStore(config) : null;
}

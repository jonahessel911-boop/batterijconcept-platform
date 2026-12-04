/**
 * Dunne Moneybird REST-client (Bearer token).
 * Docs: https://developer.moneybird.com/
 */
import { moneybirdConfigured, moneybirdEnv } from "@/lib/moneybird/config";

const API_BASE = "https://moneybird.com/api/v2";

export class MoneybirdError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "MoneybirdError";
    this.status = status;
    this.body = body;
  }
}

export function moneybirdEnabled(): boolean {
  return moneybirdConfigured().ok;
}

async function moneybirdFetch<T>(
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<T> {
  const cfg = moneybirdConfigured();
  if (!cfg.ok) {
    throw new MoneybirdError(
      `Moneybird niet geconfigureerd (${cfg.missing.join(", ")})`,
      503
    );
  }
  const { token, administrationId } = moneybirdEnv();
  const method = opts?.method || "GET";
  const url = `${API_BASE}/${administrationId}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  let body: string | undefined;
  if (opts?.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }

  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }

  if (!res.ok) {
    const detail =
      typeof json === "object" &&
      json &&
      "error" in json &&
      typeof (json as { error?: unknown }).error === "string"
        ? (json as { error: string }).error
        : typeof json === "object" &&
            json &&
            "errors" in json
          ? JSON.stringify((json as { errors: unknown }).errors)
          : text.slice(0, 400);
    console.error("Moneybird API:", method, path, res.status, detail);
    throw new MoneybirdError(
      detail || `Moneybird ${res.status}`,
      res.status,
      json
    );
  }

  // Sommige responses wrappen onder resource-key.
  if (json && typeof json === "object" && !Array.isArray(json)) {
    const obj = json as Record<string, unknown>;
    if ("id" in obj) return json as T;
    if (obj.sales_invoice) return obj.sales_invoice as T;
    if (obj.contact) return obj.contact as T;
    if (obj.payment) return obj.payment as T;
    if (obj.webhook) return obj.webhook as T;
  }

  return json as T;
}

export async function mbGet<T>(path: string): Promise<T> {
  return moneybirdFetch<T>(path, { method: "GET" });
}

export async function mbPost<T>(path: string, body: unknown): Promise<T> {
  return moneybirdFetch<T>(path, { method: "POST", body });
}

export async function mbPatch<T>(path: string, body: unknown): Promise<T> {
  return moneybirdFetch<T>(path, { method: "PATCH", body });
}

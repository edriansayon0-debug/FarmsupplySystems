// The Admin app may connect to only one Supabase project for its runtime environment.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const TEST_PROJECT_URL = "https://oikteknabksrnzlqvcsj.supabase.co";
const PRODUCTION_PROJECT_URL = "https://honvalvhndzulxsdhrmq.supabase.co";
const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const hostname = typeof globalThis.location?.hostname === "string"
  ? globalThis.location.hostname.toLowerCase()
  : "";
const isLocal = localHosts.has(hostname);

let config = null;

if (isLocal) {
  // Local development must opt in by creating the ignored test-config.local.js.
  try {
    await import("./test-config.local.js");
  } catch {
    throw new Error(
      "Local Supabase test settings are missing. Create test-config.local.js from the example and use only the isolated POS test project's publishable key."
    );
  }
  config = globalThis.__STPB_SUPABASE_CONFIG__ || null;
  if (config?.environment !== "local") {
    throw new Error("Local Supabase settings must explicitly declare environment: local.");
  }
} else {
  // Hosted deployments receive credentials only from a server endpoint that checks Vercel's environment and branch.
  let response;
  try {
    response = await fetch("/api/supabase-config", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
  } catch {
    throw new Error("Supabase runtime configuration could not be reached. No database connection was made.");
  }

  if (!response.ok) {
    throw new Error("Supabase is not configured for this deployment. No database connection was made.");
  }

  try {
    config = await response.json();
  } catch {
    throw new Error("Supabase returned invalid runtime configuration. No database connection was made.");
  }
}

const environment = config?.environment;
const expectedUrl = environment === "production"
  ? PRODUCTION_PROJECT_URL
  : environment === "preview" || environment === "local"
    ? TEST_PROJECT_URL
    : "";

const url = typeof config?.url === "string" ? config.url.trim() : "";
const publishableKey = typeof config?.publishableKey === "string"
  ? config.publishableKey.trim()
  : "";

if (
  !expectedUrl ||
  url !== expectedUrl ||
  !publishableKey.startsWith("sb_publishable_") ||
  publishableKey.startsWith("sb_secret_") ||
  /service[_-]?role/i.test(publishableKey)
) {
  throw new Error("Invalid Supabase runtime configuration. Refusing to connect to any database.");
}

export const supabase = createClient(url, publishableKey);

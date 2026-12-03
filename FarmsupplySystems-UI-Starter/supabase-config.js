// Fail closed: the Admin bundle can connect only to the isolated POS test project.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

let config = globalThis.__STPB_SUPABASE_CONFIG__ || null;

// Local test runs provide this object from the untracked test-config.local.js.
// Hosted Vercel Preview runs retrieve it from a Preview-only, branch-scoped serverless endpoint.
if (!config) {
  const response = await fetch("/api/pos-test-config", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Accept": "application/json" }
  });
  if (!response.ok) {
    throw new Error("The isolated POS Preview is not configured. No database connection was made.");
  }
  config = await response.json();
}

const url = typeof config?.url === "string" ? config.url.trim() : "";
const publishableKey = typeof config?.publishableKey === "string" ? config.publishableKey.trim() : "";

if (
  url !== "https://oikteknabksrnzlqvcsj.supabase.co" ||
  !publishableKey.startsWith("sb_publishable_") ||
  publishableKey.startsWith("sb_secret_")
) {
  throw new Error("Invalid POS test configuration. Refusing to connect to any other Supabase project.");
}

export const supabase = createClient(url, publishableKey);

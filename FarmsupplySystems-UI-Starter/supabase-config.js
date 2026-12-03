// Fail closed: no Production fallback is embedded in this bundle.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const config = globalThis.__STPB_SUPABASE_CONFIG__;
const url = typeof config?.url === "string" ? config.url.trim() : "";
const publishableKey = typeof config?.publishableKey === "string" ? config.publishableKey.trim() : "";

if (!url || !publishableKey || !/^https:\/\/[-a-z0-9.]+\.supabase\.co$/i.test(url)) {
  throw new Error("Supabase is not configured for this environment. Refusing to connect to any default or Production database.");
}

export const supabase = createClient(url, publishableKey);

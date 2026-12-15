// Return only the publishable key for the one project allowed in this Vercel environment.
const TEST_PROJECT_URL = "https://oikteknabksrnzlqvcsj.supabase.co";
const PRODUCTION_PROJECT_URL = "https://honvalvhndzulxsdhrmq.supabase.co";
const TEST_PREVIEW_BRANCHES = new Set([
  "feature/simple-pos",
  "review/customer-admin-ux-fixes",
  "feature/guest-product-browsing"
]);

function isPublishableKey(value) {
  return typeof value === "string" &&
    value.startsWith("sb_publishable_") &&
    !value.startsWith("sb_secret_") &&
    !/service[_-]?role/i.test(value);
}

module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const vercelEnvironment = process.env.VERCEL_ENV;
  const branch = process.env.VERCEL_GIT_COMMIT_REF;
  let environment;
  let expectedUrl;
  let url;
  let publishableKey;

  if (vercelEnvironment === "production" && branch === "main") {
    environment = "production";
    expectedUrl = PRODUCTION_PROJECT_URL;
    url = process.env.STPB_PRODUCTION_SUPABASE_URL;
    publishableKey = process.env.STPB_PRODUCTION_SUPABASE_PUBLISHABLE_KEY;
  } else if (
    vercelEnvironment === "preview" &&
    TEST_PREVIEW_BRANCHES.has(branch)
  ) {
    environment = "preview";
    expectedUrl = TEST_PROJECT_URL;
    url = process.env.STPB_POS_SUPABASE_URL;
    publishableKey = process.env.STPB_POS_SUPABASE_PUBLISHABLE_KEY;
  } else {
    return res.status(404).json({ error: "Not found" });
  }

  if (url !== expectedUrl || !isPublishableKey(publishableKey)) {
    return res.status(503).json({
      error: "The required Supabase project is not correctly configured for this deployment."
    });
  }

  return res.status(200).json({ environment, url, publishableKey });
};

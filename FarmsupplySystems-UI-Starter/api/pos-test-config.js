// Preview-only Supabase config for the isolated POS test project.
// This endpoint intentionally refuses Production and every other Git branch.
module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (
    process.env.VERCEL_ENV !== "preview" ||
    process.env.VERCEL_GIT_COMMIT_REF !== "feature/simple-pos"
  ) {
    return res.status(404).json({ error: "Not found" });
  }

  const url = process.env.STPB_POS_SUPABASE_URL;
  const publishableKey = process.env.STPB_POS_SUPABASE_PUBLISHABLE_KEY;

  if (
    url !== "https://oikteknabksrnzlqvcsj.supabase.co" ||
    typeof publishableKey !== "string" ||
    !publishableKey.startsWith("sb_publishable_") ||
    publishableKey.startsWith("sb_secret_")
  ) {
    return res.status(503).json({ error: "The isolated POS test project is not configured." });
  }

  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Vary", "Cookie");
  return res.status(200).json({ url, publishableKey });
};

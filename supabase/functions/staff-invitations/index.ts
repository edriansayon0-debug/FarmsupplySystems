import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const TEST_PROJECT_URL = "https://oikteknabksrnzlqvcsj.supabase.co";
const PRODUCTION_PROJECT_URL = "https://honvalvhndzulxsdhrmq.supabase.co";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ORG_ID = "4e762e56-2d6c-468d-a50b-6c009e700064";
const INVITE_HOURS = 1;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function cleanText(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function allowedRedirect(value: unknown) {
  let url: URL;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new Error("Staff invitation redirect URL is invalid.");
  }

  const host = url.hostname.toLowerCase();
  const isTestProject = SUPABASE_URL === TEST_PROJECT_URL;
  const isProductionProject = SUPABASE_URL === PRODUCTION_PROJECT_URL;
  const isTestPreview =
    /^farmsupplysystems-[a-z0-9-]+-edriansayon0-debug\\.vercel\\.app$/.test(host);
  // Only the attached Production domains are invitation destinations.
  // Generated deployment aliases remain SSO-protected and are not suitable for staff onboarding.
  const productionHosts = new Set([
    "farmsupplysystems.vercel.app",
    "stpb-farm-supplies-equipment.vercel.app",
  ]);
  const allowed =
    (isTestProject && isTestPreview) ||
    (isProductionProject && productionHosts.has(host));

  if (
    url.protocol !== "https:" ||
    !allowed ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error("Staff invitation redirect URL is not approved for this Supabase environment.");
  }

  url.pathname = "/staff-setup.html";
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function getAuthenticatedUser(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new Error("Authentication required.");
  const token = authorization.slice(7);
  const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await callerClient.auth.getUser(token);
  if (error || !data.user) throw new Error("Your administrator session is invalid or expired.");
  return data.user;
}

async function assertAdmin(userId: string, admin: ReturnType<typeof createClient>) {
  const [{ data: profile, error: profileError }, { data: membership, error: membershipError }, { data: superRole, error: roleError }] =
    await Promise.all([
      admin.from("profiles").select("role,is_active").eq("id", userId).maybeSingle(),
      admin.from("organization_memberships").select("role,status").eq("organization_id", ORG_ID).eq("user_id", userId).eq("role", "org_admin").eq("status", "active").maybeSingle(),
      admin.from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle(),
    ]);
  if (profileError || membershipError || roleError) throw new Error("Could not verify administrator permissions.");
  const isSuperAdmin = profile?.role === "super_admin" && profile.is_active === true && Boolean(superRole);
  const isOrgAdmin = profile?.role === "organization_admin" && profile.is_active === true && Boolean(membership);
  if (!isSuperAdmin && !isOrgAdmin) throw new Error("Only an active Organization A Administrator can manage Staff invitations.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405);
  let stage = "request_validation";
  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
      throw new Error("The Staff invitation service is not fully configured.");
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const caller = await getAuthenticatedUser(req);
    const body = await req.json();
    const action = cleanText(body?.action, 24);
    stage = action || "unknown_action";
    if (action !== "accept") await assertAdmin(caller.id, admin);

    if (action === "list") {
      await admin.from("staff_invitations")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("organization_id", ORG_ID).eq("status", "pending")
        .lt("expires_at", new Date().toISOString());
      const { data, error } = await admin.from("staff_invitations")
        .select("id,email,full_name,status,sent_at,expires_at,accepted_at,created_at")
        .eq("organization_id", ORG_ID).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return response({ invitations: data || [] });
    }

    if (action === "invite") {
      const fullName = cleanText(body?.full_name, 80);
      const email = cleanText(body?.email, 254).toLowerCase();
      const redirectTo = allowedRedirect(body?.redirect_to);
      if (fullName.length < 2 || /[\u0000-\u001f\u007f]/.test(fullName)) throw new Error("Enter a valid Staff member name (2–80 characters).");
      if (!validEmail(email)) throw new Error("Enter a valid email address.");
      const { data: existingPending, error: pendingError } = await admin.from("staff_invitations")
        .select("id").eq("organization_id", ORG_ID).eq("email", email).eq("status", "pending").maybeSingle();
      if (pendingError) throw pendingError;
      if (existingPending) throw new Error("A pending Staff invitation already exists for this email. Use Resend or Cancel.");
      stage = "create_invitation_record";
      const { data: invitation, error: insertError } = await admin.from("staff_invitations").insert({
        organization_id: ORG_ID, email, full_name: fullName, invited_by: caller.id,
        status: "pending", expires_at: new Date(Date.now() + INVITE_HOURS * 3600000).toISOString(),
      }).select("id").single();
      if (insertError) throw insertError;

      stage = "send_auth_invitation_email";
      const { data: inviteResult, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: { full_name: fullName, account_type: "staff_invite", organization_id: ORG_ID },
      });
      if (inviteError || !inviteResult.user) {
        await admin.from("staff_invitations").delete().eq("id", invitation.id);
        throw new Error(inviteError?.message || "Supabase did not create the invited account.");
      }
      const invitedUserId = inviteResult.user.id;
      stage = "link_staff_profile";
      const { error: profileError } = await admin.from("profiles").upsert({
        id: invitedUserId, full_name: fullName, role: "staff", is_active: false,
      }, { onConflict: "id" });
      const { error: membershipError } = await admin.from("organization_memberships").upsert({
        organization_id: ORG_ID, user_id: invitedUserId, role: "staff", status: "pending",
      }, { onConflict: "organization_id,user_id" });
      if (profileError || membershipError) {
        await admin.auth.admin.deleteUser(invitedUserId);
        await admin.from("staff_invitations").delete().eq("id", invitation.id);
        throw new Error("The invitation could not be linked to the Staff profile. No invitation was retained.");
      }
      stage = "finalize_invitation_record";
      const { error: updateError } = await admin.from("staff_invitations").update({
        auth_user_id: invitedUserId, sent_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", invitation.id);
      if (updateError) {
        await admin.auth.admin.deleteUser(invitedUserId);
        await admin.from("staff_invitations").delete().eq("id", invitation.id);
        throw updateError;
      }
      return response({ success: true, message: "Staff invitation sent.", invitation_id: invitation.id });
    }

    if (action === "resend") {
      const invitationId = cleanText(body?.invitation_id, 64);
      const { data: invitation, error } = await admin.from("staff_invitations").select("id,email,auth_user_id,expires_at,status")
        .eq("id", invitationId).eq("organization_id", ORG_ID).maybeSingle();
      if (error) throw error;
      if (!invitation || !["pending", "expired", "cancelled"].includes(invitation.status) || !invitation.auth_user_id) {
        throw new Error("This invitation cannot be resent. Create a new Staff invitation or contact the system administrator.");
      }
      const redirectTo = allowedRedirect(body?.redirect_to);
      const { data: invitedAuth, error: invitedAuthError } = await admin.auth.admin.getUserById(invitation.auth_user_id);
      if (invitedAuthError || !invitedAuth.user) throw new Error("The invited Auth account could not be found.");
      let resendError = null;
      if (invitedAuth.user.email_confirmed_at) {
        const result = await admin.auth.resetPasswordForEmail(invitation.email, { redirectTo });
        resendError = result.error;
      } else {
        const result = await admin.auth.resend({
          type: "signup", email: invitation.email, options: { emailRedirectTo: redirectTo },
        });
        resendError = result.error;
      }
      if (resendError) throw resendError;
      await admin.from("profiles").update({ is_active: false }).eq("id", invitation.auth_user_id);
      await admin.from("organization_memberships").update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("organization_id", ORG_ID).eq("user_id", invitation.auth_user_id).eq("role", "staff");
      await admin.from("staff_invitations").update({
        status: "pending", sent_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + INVITE_HOURS * 3600000).toISOString(),
        cancelled_at: null, updated_at: new Date().toISOString(),
      }).eq("id", invitation.id);
      return response({ success: true, message: "Staff setup email resent." });
    }

    if (action === "cancel") {
      const invitationId = cleanText(body?.invitation_id, 64);
      const { data: invitation, error } = await admin.from("staff_invitations").select("id,auth_user_id,status")
        .eq("id", invitationId).eq("organization_id", ORG_ID).maybeSingle();
      if (error) throw error;
      if (!invitation || invitation.status !== "pending") throw new Error("Only pending invitations can be cancelled.");
      const { error: cancelError } = await admin.from("staff_invitations").update({
        status: "cancelled", cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", invitation.id);
      if (cancelError) throw cancelError;
      if (invitation.auth_user_id) {
        await admin.from("profiles").update({ is_active: false }).eq("id", invitation.auth_user_id);
        await admin.from("organization_memberships").update({ status: "inactive", updated_at: new Date().toISOString() })
          .eq("organization_id", ORG_ID).eq("user_id", invitation.auth_user_id).eq("role", "staff");
      }
      return response({ success: true, message: "Staff invitation cancelled." });
    }

    if (action === "accept") {
      const { data: invitation, error } = await admin.from("staff_invitations")
        .select("id,full_name,email,auth_user_id,status,expires_at")
        .eq("organization_id", ORG_ID).eq("auth_user_id", caller.id).eq("status", "pending").maybeSingle();
      if (error) throw error;
      if (!invitation || new Date(invitation.expires_at).getTime() <= Date.now()) {
        throw new Error("No valid pending Staff invitation was found for this account.");
      }
      const { data: authUser, error: authError } = await admin.auth.admin.getUserById(caller.id);
      if (authError || !authUser.user?.email_confirmed_at ||
          authUser.user.email?.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new Error("Confirm the invited email address before activating your Staff account.");
      }
      const { error: profileError } = await admin.from("profiles").update({
        full_name: invitation.full_name, role: "staff", is_active: true,
      }).eq("id", caller.id);
      const { error: membershipError } = await admin.from("organization_memberships").update({
        status: "active", updated_at: new Date().toISOString(),
      }).eq("organization_id", ORG_ID).eq("user_id", caller.id).eq("role", "staff");
      const { error: acceptedError } = await admin.from("staff_invitations").update({
        status: "accepted", accepted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", invitation.id);
      if (profileError || membershipError || acceptedError) throw new Error("Email was confirmed, but Staff activation could not be completed. Contact the administrator.");
      return response({ success: true, message: "Your Staff account is active. You can now sign in." });
    }

    return response({ error: "Unknown invitation action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected invitation service error.";
    const details = error && typeof error === "object" ? error as Record<string, unknown> : {};
    console.error("staff-invitations failed", {
      stage,
      message,
      code: details.code ?? null,
      status: details.status ?? null,
      hint: details.hint ?? null,
    });
    const status = /Authentication required|session is invalid|Only an active/i.test(message) ? 403 : 400;
    return response({ error: message, stage }, status);
  }
});

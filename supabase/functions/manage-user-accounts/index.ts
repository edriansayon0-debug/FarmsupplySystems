import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ORG_ID = "4e762e56-2d6c-468d-a50b-6c009e700064";
const BAN_DURATION = "876000h";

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

async function getAuthenticatedUser(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new Error("Authentication required.");
  const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await callerClient.auth.getUser(authorization.slice(7));
  if (error || !data.user) throw new Error("Your administrator session is invalid or expired.");
  return data.user;
}

async function assertAdmin(userId: string, admin: ReturnType<typeof createClient>) {
  const [{ data: profile, error: profileError }, { data: membership, error: membershipError }, { data: superRole, error: roleError }] =
    await Promise.all([
      admin.from("profiles").select("role,is_active").eq("id", userId).maybeSingle(),
      admin.from("organization_memberships").select("role,status")
        .eq("organization_id", ORG_ID).eq("user_id", userId)
        .eq("role", "org_admin").eq("status", "active").maybeSingle(),
      admin.from("user_roles").select("role").eq("user_id", userId)
        .eq("role", "super_admin").maybeSingle(),
    ]);
  if (profileError || membershipError || roleError) throw new Error("Could not verify administrator permissions.");
  const isSuperAdmin = profile?.role === "super_admin" && profile.is_active === true && Boolean(superRole);
  const isOrgAdmin = profile?.role === "organization_admin" && profile.is_active === true && Boolean(membership);
  if (!isSuperAdmin && !isOrgAdmin) throw new Error("Only an active Organization A Administrator can manage accounts.");
}

async function listAuthUsers(admin: ReturnType<typeof createClient>) {
  const users = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const batch = data?.users || [];
    users.push(...batch);
    if (batch.length < 1000) break;
  }
  return users;
}

async function setAuthBan(admin: ReturnType<typeof createClient>, userId: string, active: boolean) {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: active ? "none" : BAN_DURATION,
  });
  if (error) throw error;
}

function validPhone(value: string) {
  if (!value) return true;
  const digits = value.replace(/\D/g, "");
  return value.length <= 20 && /^[+0-9\s().-]+$/.test(value) && digits.length >= 7 && digits.length <= 15;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405);

  let stage = "request_validation";
  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
      throw new Error("The account management service is not fully configured.");
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const caller = await getAuthenticatedUser(req);
    const body = await req.json();
    const action = cleanText(body?.action, 32);
    stage = action || "unknown_action";
    await assertAdmin(caller.id, admin);

    if (action === "list") {
      const [
        { data: memberships, error: membershipError },
        { data: profiles, error: profileError },
        { data: customers, error: customerError },
        authUsers,
      ] = await Promise.all([
        admin.from("organization_memberships")
          .select("user_id,role,status")
          .eq("organization_id", ORG_ID)
          .in("role", ["staff", "org_admin"])
          .in("status", ["active", "inactive"])
          .order("created_at", { ascending: true }),
        admin.from("profiles").select("id,full_name,role,is_active"),
        admin.from("customer_profiles").select("id,full_name,phone,is_active").order("full_name"),
        listAuthUsers(admin),
      ]);
      if (membershipError || profileError || customerError) {
        throw membershipError || profileError || customerError;
      }
      const profileById = new Map((profiles || []).map(row => [row.id, row]));
      const authById = new Map(authUsers.map(user => [user.id, user]));
      const staff = (memberships || []).flatMap(membership => {
        const profile = profileById.get(membership.user_id);
        const authUser = authById.get(membership.user_id);
        if (!profile || !authUser) return [];
        if (profile.role === "super_admin" || authUser.app_metadata?.role === "super_admin") return [];
        return [{
          id: membership.user_id,
          name: profile.full_name || "Unnamed user",
          email: authUser.email || "",
          role: membership.role,
          status: membership.status === "active" && profile.is_active === true ? "active" : "inactive",
        }];
      });
      const customerAccounts = (customers || []).map(customer => ({
        id: customer.id,
        name: customer.full_name || "Unnamed customer",
        email: authById.get(customer.id)?.email || "",
        phone: customer.phone || "",
        status: customer.is_active ? "active" : "inactive",
      }));
      return response({ staff, customers: customerAccounts });
    }

    if (action === "update_staff") {
      const targetId = cleanText(body?.user_id, 64);
      const role = cleanText(body?.role, 24);
      const status = cleanText(body?.status, 24);
      if (!/^[0-9a-f-]{36}$/i.test(targetId)) throw new Error("Invalid staff account.");
      if (targetId === caller.id) throw new Error("You cannot change your own account from this page.");
      if (!["staff", "org_admin"].includes(role) || !["active", "inactive"].includes(status)) {
        throw new Error("Choose a valid staff role and account status.");
      }
      const [{ data: current, error: currentError }, { data: currentProfile, error: currentProfileError }] = await Promise.all([
        admin.from("organization_memberships")
          .select("user_id,status,role")
          .eq("organization_id", ORG_ID).eq("user_id", targetId)
          .in("role", ["staff", "org_admin"]).maybeSingle(),
        admin.from("profiles").select("is_active,role").eq("id", targetId).maybeSingle(),
      ]);
      if (currentError || currentProfileError) throw currentError || currentProfileError;
      if (!current || !currentProfile) throw new Error("Staff account was not found in Organization A.");
      if (currentProfile.role === "super_admin") {
        throw new Error("Super Admin accounts are protected and cannot be changed here.");
      }

      const statusChanged = current.status !== status || currentProfile.is_active !== (status === "active");
      if (statusChanged) await setAuthBan(admin, targetId, status === "active");
      const { error: updateError } = await admin.rpc("manage_org_a_staff_account", {
        p_actor_id: caller.id,
        p_target_id: targetId,
        p_role: role,
        p_status: status,
      });
      if (updateError) {
        if (statusChanged) {
          try { await setAuthBan(admin, targetId, current.status === "active" && currentProfile.is_active === true); }
          catch (rollbackError) { console.error("Staff auth-status rollback failed", rollbackError); }
        }
        throw updateError;
      }
      return response({ success: true, message: "Staff account updated." });
    }

    if (action === "update_customer") {
      const targetId = cleanText(body?.user_id, 64);
      const fullName = cleanText(body?.full_name, 80);
      const phone = cleanText(body?.phone, 20);
      const status = cleanText(body?.status, 24);
      if (!/^[0-9a-f-]{36}$/i.test(targetId)) throw new Error("Invalid customer account.");
      if (targetId === caller.id) throw new Error("You cannot change your own account from this page.");
      if (fullName.length < 2 || /[\u0000-\u001f\u007f]/.test(fullName)) {
        throw new Error("Customer name must be 2–80 characters.");
      }
      if (!validPhone(phone)) throw new Error("Enter a valid phone number (7–15 digits).");
      if (!["active", "inactive"].includes(status)) throw new Error("Choose a valid customer account status.");

      const { data: current, error: currentError } = await admin.from("customer_profiles")
        .select("id,is_active").eq("id", targetId).maybeSingle();
      if (currentError) throw currentError;
      if (!current) throw new Error("Customer account was not found.");
      const active = status === "active";
      const { data: updatedProfile, error: updateError } = await admin.from("customer_profiles")
        .update({ full_name: fullName, phone: phone || null, is_active: active, updated_at: new Date().toISOString() })
        .eq("id", targetId)
        .select("id,is_active")
        .maybeSingle();

      if (updateError || !updatedProfile || updatedProfile.is_active !== active) {
        if (updateError) throw updateError;
        throw new Error("The customer account status could not be saved. Please refresh and try again.");
      }

      try {
        // Always enforce the requested Auth state, even when the profile already had
        // the selected status. This also repairs any previous profile/Auth mismatch.
        await setAuthBan(admin, targetId, active);
        const { data: authResult, error: authError } = await admin.auth.admin.getUserById(targetId);
        if (authError) throw authError;
        const bannedUntil = authResult.user?.banned_until ? Date.parse(authResult.user.banned_until) : 0;
        const isCurrentlyBanned = Number.isFinite(bannedUntil) && bannedUntil > Date.now();
        if (isCurrentlyBanned === active) {
          throw new Error("Customer sign-in access did not match the selected account status.");
        }
      } catch (accessError) {
        // Keep the profile and Auth access aligned if the Auth update or verification fails.
        const { error: rollbackError } = await admin.from("customer_profiles")
          .update({ is_active: current.is_active === true, updated_at: new Date().toISOString() })
          .eq("id", targetId);
        if (rollbackError) console.error("Customer profile-status rollback failed", rollbackError);
        try { await setAuthBan(admin, targetId, current.is_active === true); }
        catch (authRollbackError) { console.error("Customer auth-status rollback failed", authRollbackError); }
        throw accessError;
      }

      return response({ success: true, message: "Customer account updated." });
    }

    return response({ error: "Unknown account management action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected account management error.";
    const details = error && typeof error === "object" ? error as Record<string, unknown> : {};
    console.error("manage-user-accounts failed", {
      stage, message, code: details.code ?? null, status: details.status ?? null,
    });
    const status = /Authentication required|session is invalid|Only an active|not authorized/i.test(message) ? 403 : 400;
    return response({ error: message, stage }, status);
  }
});

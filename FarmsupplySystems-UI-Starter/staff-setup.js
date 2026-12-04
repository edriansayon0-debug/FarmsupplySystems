import { supabase } from "./supabase-config.js";

const emailBox = document.getElementById("staffSetupEmail");
const form = document.getElementById("staffSetupForm");
const message = document.getElementById("staffSetupMessage");
const submit = document.getElementById("staffSetupSubmit");
let invitedUser = null;

function showMessage(text, success = false) {
  message.textContent = text;
  message.className = "staff-setup-message" + (success ? " success" : "");
}

async function initialize() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    invitedUser = data.session?.user || null;
    if (!invitedUser) {
      throw new Error("This invitation link is invalid, expired, or already used. Ask your administrator to send a new invitation.");
    }
    if (!invitedUser.email_confirmed_at) {
      throw new Error("Your email address is not confirmed yet. Open the confirmation link from your invitation email.");
    }
    emailBox.textContent = invitedUser.email || "Verified Staff email";
    form.hidden = false;
    showMessage("Email confirmed. Create your password to finish setting up your account.", true);
  } catch (error) {
    emailBox.textContent = "Invitation verification failed";
    showMessage(error.message || "Unable to verify this invitation.");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!invitedUser || submit.disabled) return;
  const password = document.getElementById("staffSetupPassword").value;
  const confirm = document.getElementById("staffSetupConfirm").value;
  if (password.length < 8) return showMessage("Password must contain at least 8 characters.");
  if (password !== confirm) return showMessage("The passwords do not match.");
  submit.disabled = true;
  submit.textContent = "Creating account...";
  showMessage("Saving your password...");
  try {
    const { data: current, error: currentError } = await supabase.auth.getUser();
    if (currentError || current.user?.id !== invitedUser.id) throw new Error("Your invitation session could not be verified. Start again from the invitation email.");
    const { error: passwordError } = await supabase.auth.updateUser({ password });
    if (passwordError) throw passwordError;
    const { data: activation, error: activationError } = await supabase.functions.invoke("staff-invitations", {
      body: { action: "accept" }
    });
    if (activationError) throw activationError;
    if (!activation?.success) throw new Error(activation?.error || "Your account could not be activated.");
    showMessage("Your Staff account is ready. Opening the Staff workspace...", true);
    form.hidden = true;
    emailBox.textContent = invitedUser.email || "";
    window.setTimeout(() => { window.location.replace("/index.html"); }, 1200);
  } catch (error) {
    showMessage(error.message || "Unable to finish Staff account setup.");
    submit.disabled = false;
    submit.textContent = "Create Staff Account";
  }
});

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_IN" && session?.user && !invitedUser) {
    invitedUser = session.user;
    initialize();
  }
});
initialize();


import { supabase } from "./supabase-config.js";

// ==========================================
// ELEMENTS
// ==========================================

const authScreen = document.getElementById("authScreen");
const app = document.querySelector(".app");
const customerScreen = document.getElementById("customerScreen");
const staffScreen = document.getElementById("staffScreen");
window.__stpbAuthRouting = false;
window.__stpbStaffMode = false;

const loginForm = document.getElementById("loginForm");
const loginEmail = document.getElementById("loginEmail");
const loginPassword = document.getElementById("loginPassword");
const loginSubmit = document.getElementById("loginSubmit");
const authMessage = document.getElementById("authMessage");
const forgotPassword = document.getElementById("forgotPassword");
const customerSignupFields = document.getElementById("customerSignupFields");
const customerSignupFullName = document.getElementById("customerSignupFullName");
const authModeToggle = document.getElementById("authModeToggle");
const passwordRecoveryForm = document.getElementById("passwordRecoveryForm");
const recoveryNewPassword = document.getElementById("recoveryNewPassword");
const recoveryConfirmPassword = document.getElementById("recoveryConfirmPassword");
const recoverySubmit = document.getElementById("recoverySubmit");
const recoveryMessage = document.getElementById("recoveryMessage");
const recoveryUrl = new URL(window.location.href);
let passwordRecoveryPending =
  recoveryUrl.searchParams.get("password-recovery") === "1" ||
  new URLSearchParams(recoveryUrl.hash.replace(/^#/, "")).get("type") === "recovery";
let authMode = "login";

// Add accessible Show/Hide controls to every password field, including forms
// rendered later inside the Customer, Staff, and Admin workspaces.
function enhancePasswordVisibility(root = document) {
  root.querySelectorAll('input[type="password"]:not([data-password-toggle])').forEach(input => {
    input.dataset.passwordToggle = "true";
    const wrapper = document.createElement("span");
    wrapper.className = "password-field-wrap";
    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "password-visibility-toggle";
    toggle.textContent = "Show";
    toggle.setAttribute("aria-label", "Show password");
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", () => {
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      toggle.textContent = reveal ? "Hide" : "Show";
      toggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      toggle.setAttribute("aria-pressed", String(reveal));
      input.focus({ preventScroll: true });
    });
    wrapper.appendChild(toggle);
  });
}
enhancePasswordVisibility();
const passwordVisibilityObserver = new MutationObserver(records => {
  records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches?.('input[type="password"]')) {
      enhancePasswordVisibility(node.parentElement || document);
    } else if (node.querySelector?.('input[type="password"]')) {
      enhancePasswordVisibility(node);
    }
  }));
});
passwordVisibilityObserver.observe(document.documentElement, { childList: true, subtree: true });

const loginTitle = document.getElementById("loginTitle");
const loginDescription = document.getElementById("loginDescription");
const loginFooter = document.getElementById("loginFooter");

const customerName = document.getElementById("customerName");
const customerProducts = document.getElementById("customerProducts");
const customerSignOut = document.getElementById("customerSignOut");
const customerSearch = document.getElementById("customerProductSearch");
const customerSort = document.getElementById("customerProductSort");
const customerProductCount = document.getElementById("customerProductCount");
let selectedCustomerCategory = "all";

const ORGANIZATION_ID = "4e762e56-2d6c-468d-a50b-6c009e700064";

let currentCustomer = null;
let availableProducts = [];
let customerCart = new Map();

function getCustomerCartStorageKey() {
  return currentCustomer?.id
    ? `stpb_customer_cart_${currentCustomer.id}`
    : "stpb_guest_cart";
}

function saveCustomerCart() {
  const storageKey = getCustomerCartStorageKey();
  if (!storageKey) return;

  const savedItems = Array.from(customerCart.entries()).map(([productId, item]) => ({
    product_id: String(productId),
    quantity: Number(item.quantity)
  }));

  try {
    localStorage.setItem(storageKey, JSON.stringify(savedItems));
  } catch (error) {
    console.warn("Customer cart could not be saved in this browser:", error);
  }
}

function restoreCustomerCart() {
  customerCart = new Map();

  const storageKey = getCustomerCartStorageKey();
  const guestStorageKey = "stpb_guest_cart";
  const storageKeys = currentCustomer?.id ? [storageKey, guestStorageKey] : [guestStorageKey];

  try {
    const combinedItems = [];
    storageKeys.forEach(key => {
      const savedItems = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(savedItems)) combinedItems.push(...savedItems);
    });

    combinedItems.forEach(savedItem => {
      const product = availableProducts.find(
        item => String(item.id) === String(savedItem?.product_id)
      );
      const requestedQuantity = Number(savedItem?.quantity);
      if (!product || !Number.isInteger(requestedQuantity) || requestedQuantity <= 0) return;

      const availableStock = Number(product.stock_quantity);
      if (!Number.isFinite(availableStock) || availableStock <= 0) return;

      const existing = customerCart.get(product.id);
      const combinedQuantity = (existing?.quantity || 0) + requestedQuantity;
      customerCart.set(product.id, {
        product,
        quantity: Math.min(combinedQuantity, Math.floor(availableStock))
      });
    });

    saveCustomerCart();
    if (currentCustomer?.id) localStorage.removeItem(guestStorageKey);
  } catch (error) {
    console.warn("Saved customer cart could not be restored:", error);
    storageKeys.forEach(key => {
      try { localStorage.removeItem(key); } catch (storageError) {
        console.warn("Invalid saved cart could not be cleared:", storageError);
      }
    });
  }
}
let favoriteProductIds = new Set();
let showFavoritesOnly = false;
let recentlyViewedProductIds = [];
let comparedProductIds = [];

// ==========================================
// SCREEN MANAGEMENT
// ==========================================


function getAdminAvatarInitials(name){const parts=String(name||"Account").trim().split(/\s+/).filter(Boolean);return(parts.length>1?parts[0][0]+parts[1][0]:(parts[0]||"A").slice(0,2)).toUpperCase();}
function setAdminAvatar(element,name,url){if(!element)return;const initials=getAdminAvatarInitials(name);element.replaceChildren();let safe=null;try{const u=new URL(String(url||"").trim());if(u.protocol==="https:"&&u.hostname&&!u.username&&!u.password)safe=u.href;}catch{}if(!safe){element.textContent=initials;return;}const img=document.createElement("img");img.alt="";img.decoding="async";img.referrerPolicy="no-referrer";img.addEventListener("error",()=>element.replaceChildren(document.createTextNode(initials)),{once:true});img.src=safe;element.appendChild(img);}
function clearAdminAvatars(){setAdminAvatar(document.getElementById("sidebarAvatar"),"ST",null);setAdminAvatar(document.getElementById("headerAvatar"),"ST",null);}

function showLogin() {
  if (!currentCustomer) saveCustomerCart();
  if (loginForm) loginForm.hidden = false;
  if (passwordRecoveryForm) passwordRecoveryForm.hidden = true;
  clearAdminAvatars();
  window.__stpbStaffMode = false;
  window.__stpbAuthRouting = false;
  authScreen.style.display = "grid";
  app.style.display = "none";
  if (customerScreen) customerScreen.style.display = "none";
  if (staffScreen) staffScreen.style.display = "none";
  const continueBrowsing = document.getElementById("guestContinueBrowsing");
  if (continueBrowsing) continueBrowsing.hidden = false;
}

function showPasswordRecovery() {
  passwordRecoveryPending = true;
  window.__stpbAuthRouting = true;
  clearAdminAvatars();
  if (app) app.style.display = "none";
  if (customerScreen) customerScreen.style.display = "none";
  if (staffScreen) staffScreen.style.display = "none";
  authScreen.style.display = "grid";
  loginForm.hidden = true;
  passwordRecoveryForm.hidden = false;
  recoveryMessage.textContent = "";
  recoveryMessage.classList.remove("success");
  recoveryNewPassword.value = "";
  recoveryConfirmPassword.value = "";
  recoveryNewPassword.focus();
}

function showDashboard(user, profile) {
  window.__stpbStaffMode = false;
  window.__stpbAuthRouting = false;
  if (staffScreen) staffScreen.style.display = "none";
  authScreen.style.display = "none";
  app.style.display = "flex";
  if (customerScreen) customerScreen.style.display = "none";

  const name =
    profile.full_name ||
    user.user_metadata?.full_name ||
    user.user_metadata?.display_name ||
    user.email?.split("@")[0] ||
    "Account";

  const roleLabels = {
    super_admin: "Super Admin",
    organization_admin: "Organization Admin",
    staff: "Staff"
  };

  const roleName = roleLabels[profile.role];

  const userDetails = {
    sidebarUserName: name,
    headerUserName: name,
    sidebarUserRole: roleName,
    headerUserRole: roleName,
    organizationCardRole: roleName
  };

  Object.entries(userDetails).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  });
  setAdminAvatar(document.getElementById("sidebarAvatar"), name, profile.avatar_url);
  setAdminAvatar(document.getElementById("headerAvatar"), name, profile.avatar_url);
  window.dispatchEvent(new Event("stpb:admin-ready"));
}

function showStaff(user, profile) {
  clearAdminAvatars();
  window.__stpbStaffMode = true;
  window.__stpbAuthRouting = false;
  authScreen.style.display = "none";
  app.style.display = "none";
  if (customerScreen) customerScreen.style.display = "none";
  if (staffScreen) {
    staffScreen.style.display = "flex";
    if (window.__stpbAdminNotificationTimer) {
      clearInterval(window.__stpbAdminNotificationTimer);
      window.__stpbAdminNotificationTimer = null;
    }
    if (typeof window.openStaffWorkspace === "function") {
      window.openStaffWorkspace(user, profile);
    }
  }
}

function showCustomer(profile) {
  clearAdminAvatars();
  window.__stpbStaffMode = false;
  window.__stpbAuthRouting = false;
  if (staffScreen) staffScreen.style.display = "none";
  currentCustomer = profile;

  authScreen.style.display = "none";
  app.style.display = "none";
  customerScreen.style.display = "block";

  customerScreen.dataset.guest = "false";
  document.querySelectorAll(".shop-account-nav, .shop-account-nav-label, .shop-account").forEach(element => {
    element.hidden = false;
  });
  const favoritesNav = document.querySelector('[data-customer-view="favorites"]');
  if (favoritesNav) favoritesNav.hidden = false;
  const guestSignIn = document.getElementById("customerGuestSignIn");
  if (guestSignIn) guestSignIn.hidden = true;
  document.querySelectorAll(".shop-greeting, #customerTopbarAvatar, #customerAccountButton").forEach(element => {
    element.hidden = false;
  });
  customerName.textContent = profile.full_name || "Customer";
  const displayName = profile.full_name || "Customer";
  const sidebarName = document.getElementById("customerSidebarName");
  const avatar = document.getElementById("customerAvatar");
  if (sidebarName) sidebarName.textContent = displayName;
  setCustomerAvatar(avatar, displayName, profile.avatar_url);
  setCustomerAvatar(document.getElementById("customerTopbarAvatarImage"), displayName, profile.avatar_url);
  applyCustomerTheme(profile.theme_preference || "system");

  createCartElements();
createOrderHistoryElements();
createCustomerAccountElements();

loadCustomerProducts();
loadCustomerOrderHistory();

renderCart();
}

function showGuestShop() {
  clearAdminAvatars();
  window.__stpbStaffMode = false;
  window.__stpbAuthRouting = false;
  if (staffScreen) staffScreen.style.display = "none";
  currentCustomer = null;
  favoriteProductIds = new Set();

  if (authScreen) authScreen.style.display = "none";
  if (app) app.style.display = "none";
  if (customerScreen) {
    customerScreen.style.display = "block";
    customerScreen.dataset.guest = "true";
    customerScreen.dataset.customerView = "shop";
  }

  document.querySelectorAll(".shop-account-nav, .shop-account-nav-label, .shop-account").forEach(element => {
    element.hidden = true;
  });
  const favoritesNav = document.querySelector('[data-customer-view="favorites"]');
  if (favoritesNav) favoritesNav.hidden = true;
  showFavoritesOnly = false;
  document.querySelectorAll(".shop-greeting, #customerTopbarAvatar, #customerAccountButton").forEach(element => {
    element.hidden = true;
  });
  const guestSignIn = document.getElementById("customerGuestSignIn");
  if (guestSignIn) guestSignIn.hidden = false;
  const guestContinue = document.getElementById("guestContinueBrowsing");
  if (guestContinue) guestContinue.hidden = true;

  if (customerName) customerName.textContent = "Guest";
  const sidebarName = document.getElementById("customerSidebarName");
  if (sidebarName) sidebarName.textContent = "Guest";
  setCustomerAvatar(document.getElementById("customerAvatar"), "Guest", null);
  setCustomerAvatar(document.getElementById("customerTopbarAvatarImage"), "Guest", null);
  applyCustomerTheme("system");

  createCartElements();
  syncCustomerPortalView();
  loadCustomerProducts();
  renderCart();
}

function showMessage(message, success = false) {
  authMessage.textContent = message;
  authMessage.style.color = success ? "#2d8a50" : "#c0392b";
}

function setAuthMode(mode) {
  authMode = mode === "signup" ? "signup" : "login";
  const isSignup = authMode === "signup";

  loginTitle.textContent = isSignup ? "Create your customer account" : "Welcome back";
  loginDescription.textContent = isSignup
    ? "Create an account to shop farm supplies and manage your orders."
    : "Sign in to access your account.";
  loginSubmit.textContent = isSignup ? "Create account" : "Sign in";
  loginPassword.autocomplete = isSignup ? "new-password" : "current-password";
  loginPassword.minLength = isSignup ? 8 : 0;
  customerSignupFields.hidden = !isSignup;
  customerSignupFullName.required = isSignup;
  forgotPassword.hidden = isSignup;
  authModeToggle.textContent = isSignup
    ? "Already have an account? Sign in"
    : "New customer? Create an account";
  loginFooter.textContent = isSignup
    ? "Customer accounts are for shopping and order history."
    : "Secure access for S.T.P.B account holders.";
  showMessage("");
}

authModeToggle.addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "signup" : "login");
});
setAuthMode("login");

// ==========================================
// VALIDATE ADMINISTRATOR ACCOUNT
// ==========================================

async function loadAdminProfile(user) {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("full_name, role, is_active, avatar_url")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!profile) {
    return null;
  }

  if (!profile.is_active && profile.role !== "staff") {
    throw new Error(
      "Your administrator account is inactive. Please contact the system administrator."
    );
  }

  const allowedRoles = [
    "super_admin",
    "organization_admin",
    "staff"
  ];

  if (!allowedRoles.includes(profile.role)) {
    throw new Error(
      "Your administrator account has an invalid role."
    );
  }

  if (profile.role === "staff") {
    const { data: membership, error: membershipError } = await supabase
      .from("organization_memberships")
      .select("id")
      .eq("organization_id", ORGANIZATION_ID)
      .eq("user_id", user.id)
      .eq("role", "staff")
      .eq("status", "active")
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) {
      throw new Error("Your Staff invitation is not active yet. Confirm your invitation email and finish setting up your password, or contact your administrator.");
    }
  }

  return profile;
}

// ==========================================
// VALIDATE CUSTOMER ACCOUNT
// ==========================================

async function loadCustomerProfile(user) {
  const { data: profile, error } = await supabase
    .from("customer_profiles")
    .select("id, full_name, email, phone, delivery_address, avatar_url, theme_preference, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (profile && profile.is_active !== true) {
    return null;
  }

  return profile;
}

// ==========================================
// ROUTE AUTHENTICATED USER
// ==========================================

async function loadUserAndOpenScreen(user, preferredMode = null) {
  try {
    if (preferredMode === "customer") {
      const customerProfile = await loadCustomerProfile(user);

      if (!customerProfile) {
        throw new Error("No customer profile was found for this account.");
      }

      showCustomer(customerProfile);
      return true;
    }

    if (preferredMode === "admin") {
      const adminProfile = await loadAdminProfile(user);

      if (!adminProfile) {
        throw new Error("No administrator profile was found for this account.");
      }

      if (adminProfile.role === "staff") showStaff(user, adminProfile);
      else showDashboard(user, adminProfile);
      return true;
    }

    const adminProfile = await loadAdminProfile(user);

    if (adminProfile) {
      if (adminProfile.role === "staff") showStaff(user, adminProfile);
      else showDashboard(user, adminProfile);
      return true;
    }

    const customerProfile = await loadCustomerProfile(user);

    if (customerProfile) {
      showCustomer(customerProfile);
      return true;
    }

    throw new Error(
      "No authorized administrator or customer profile was found for this account."
    );

  } catch (error) {
    await supabase.auth.signOut();
    showLogin();
    showMessage(error.message);
    return false;
  }
}

// ==========================================
// LOGIN
// ==========================================

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = loginEmail.value.trim();
  const password = loginPassword.value;
  const isSignup = authMode === "signup";
  const fullName = customerSignupFullName.value.trim();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!email || !emailPattern.test(email)) {
    showMessage("Please enter a valid email address, such as name@gmail.com.");
    loginEmail.focus();
    return;
  }

  if (isSignup && fullName.length < 2) {
    showMessage("Please enter your full name.");
    customerSignupFullName.focus();
    return;
  }

  if (isSignup && password.length < 8) {
    showMessage("Use a password with at least 8 characters.");
    loginPassword.focus();
    return;
  }

  loginSubmit.disabled = true;
  loginSubmit.textContent = isSignup ? "Creating account..." : "Signing in...";
  showMessage("");
  window.__stpbAuthRouting = true;

  try {
    if (isSignup) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            account_type: "customer"
          },
          emailRedirectTo: window.location.origin
        }
      });

      if (error) throw error;

      // Supabase may return an obfuscated user with no identities when the
      // email is already registered and email confirmation is enabled.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        showMessage("An account with this email already exists. Please sign in or use Forgot Password.");
        return;
      }

      if (data.session && data.user) {
        const success = await loadUserAndOpenScreen(data.user, "customer");
        if (success) loginForm.reset();
      } else {
        loginForm.reset();
        setAuthMode("login");
        showMessage(
          "If this email address is eligible for registration, Supabase will send a confirmation email. Check your inbox and spam folder. If you already have an account, please sign in or use Forgot Password.",
          true
        );
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      const success = await loadUserAndOpenScreen(data.user);
      if (success) loginForm.reset();
    }
  } catch (error) {
    const code = String(error?.code || "").toLowerCase();
    const message = String(error?.message || "").toLowerCase();

    if (isSignup && (code.includes("email_address_invalid") || message.includes("invalid email"))) {
      showMessage("This email address is not valid. Check the spelling and enter a working email address.");
    } else if (isSignup && (code.includes("user_already_exists") || message.includes("already registered") || message.includes("already been registered"))) {
      showMessage("An account with this email already exists. Please sign in or use Forgot Password.");
    } else if (isSignup && (code.includes("over_email_send_rate_limit") || message.includes("email rate limit"))) {
      showMessage("Too many confirmation emails were requested. Please wait a while before trying again.");
    } else {
      showMessage(error.message || "Unable to complete your request. Please try again.");
    }
  } finally {
    window.__stpbAuthRouting = false;
    loginSubmit.disabled = false;
    loginSubmit.textContent = authMode === "signup" ? "Create account" : "Sign in";
  }
});
// ==========================================
// CUSTOMER PRODUCT BROWSING
// ==========================================

async function loadCustomerFavorites() {
  if (!currentCustomer) {
    favoriteProductIds = new Set();
    return;
  }

  const { data, error } = await supabase
    .from("customer_favorites")
    .select("product_id")
    .eq("customer_id", currentCustomer.id);

  if (error) {
    console.error("Saved favorites loading error:", error);
    favoriteProductIds = new Set();
    return;
  }

  favoriteProductIds = new Set((data || []).map(row => row.product_id));
}

async function toggleCustomerFavorite(productId, button) {
  if (!currentCustomer) {
    showLogin();
    setAuthMode("login");
    showMessage("Please sign in or create an account to save favorites. Your cart will be kept.");
    return;
  }
  if (button.disabled) return;

  const wasSaved = favoriteProductIds.has(productId);
  button.disabled = true;

  try {
    let result;

    if (wasSaved) {
      result = await supabase
        .from("customer_favorites")
        .delete()
        .eq("customer_id", currentCustomer.id)
        .eq("product_id", productId);
    } else {
      result = await supabase
        .from("customer_favorites")
        .insert({
          customer_id: currentCustomer.id,
          product_id: productId
        });
    }

    if (result.error) throw result.error;

    if (wasSaved) {
      favoriteProductIds.delete(productId);
    } else {
      favoriteProductIds.add(productId);
    }

    updateCustomerFavoriteButton(button, productId);
    applyCustomerProductView();
  } catch (error) {
    console.error("Saved favorite update error:", error);
    if (customerProductCount) {
      customerProductCount.textContent = "Could not update saved favorites. Please try again.";
    }
  } finally {
    button.disabled = false;
  }
}

function updateCustomerFavoriteButton(button, productId) {
  const isSaved = favoriteProductIds.has(productId);
  button.classList.toggle("is-saved", isSaved);
  button.setAttribute("aria-pressed", String(isSaved));
  button.setAttribute("aria-label", isSaved ? "Remove from saved favorites" : "Save to favorites");
  button.title = isSaved ? "Remove from saved favorites" : "Save to favorites";
  button.textContent = isSaved ? "♥" : "♡";
}

async function loadCustomerProducts() {
  customerProducts.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "shop-loading";
  loading.textContent = "Loading products...";
  customerProducts.appendChild(loading);

  let result;
  let timeoutId;
  try {
    result = await Promise.race([
      supabase
        .from("products")
        .select(
          "id, product_code, product_name, description, category, price, stock_quantity, unit, image_url"
        )
        .eq("organization_id", ORGANIZATION_ID)
        .eq("is_active", true)
        .order("product_name"),
      new Promise((_, reject) => {
        timeoutId = window.setTimeout(
          () => reject(new Error("Product catalogue request timed out after 15 seconds.")),
          15000
        );
      })
    ]);
  } catch (error) {
    console.error("Product catalogue request failed:", error);
    customerProducts.replaceChildren();
    const message = document.createElement("p");
    message.className = "shop-loading";
    message.textContent = "We couldn't load the product catalogue. Please check your connection and try again.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "shop-add-button";
    retry.textContent = "Try again";
    retry.addEventListener("click", loadCustomerProducts);
    customerProducts.append(message, retry);
    return;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }

  const { data: products, error } = result;
  if (error) {
    console.error("Product loading error:", error);
    customerProducts.replaceChildren();
    const message = document.createElement("p");
    message.className = "shop-loading";
    message.textContent = "The product catalogue is not available right now. Please try again.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "shop-add-button";
    retry.textContent = "Try again";
    retry.addEventListener("click", loadCustomerProducts);
    customerProducts.append(message, retry);
    return;
  }

  availableProducts = products || [];
  restoreCustomerCart();
  try {
    const savedRecent = currentCustomer?.id
      ? localStorage.getItem("stpb_recent_products_" + currentCustomer.id)
      : null;
    recentlyViewedProductIds = savedRecent ? JSON.parse(savedRecent) : [];
    if (!Array.isArray(recentlyViewedProductIds)) recentlyViewedProductIds = [];
  } catch {
    recentlyViewedProductIds = [];
  }
  recentlyViewedProductIds = recentlyViewedProductIds
    .filter(id => availableProducts.some(product => String(product.id) === String(id)))
    .slice(0, 5);
  await loadCustomerFavorites();
  customerProducts.replaceChildren();

  if (availableProducts.length === 0) {
    customerProducts.textContent = "No products are currently available.";
    renderCart();
    return;
  }

  const grid = document.createElement("div");
  grid.className = "shop-product-grid";

  availableProducts.forEach((product) => {
    const card = document.createElement("article");
    card.className = "shop-product-card";
    card.dataset.productId = product.id;

    const media = document.createElement("div");
    media.className = "shop-product-media";

    if (product.image_url) {
      const image = document.createElement("img");
      image.className = "shop-product-image";
      image.src = product.image_url;
      image.alt = product.product_name;
      image.loading = "lazy";
      image.addEventListener("error", () => {
        image.remove();
        media.classList.add("shop-product-media-fallback");
      }, { once: true });
      media.appendChild(image);
    } else {
      media.classList.add("shop-product-media-fallback");
      const fallback = document.createElement("span");
      fallback.textContent = "Farm essentials";
      media.appendChild(fallback);
    }

    const favoriteButton = document.createElement("button");
    favoriteButton.type = "button";
    favoriteButton.className = "shop-favorite-button";
    favoriteButton.dataset.favoriteProductId = product.id;
    favoriteButton.addEventListener("click", () =>
      toggleCustomerFavorite(product.id, favoriteButton)
    );
    updateCustomerFavoriteButton(favoriteButton, product.id);
    media.appendChild(favoriteButton);

    const category = document.createElement("span");
    category.className = "shop-product-category";
    category.textContent = product.category || "—";

    const name = document.createElement("h3");
    name.className = "shop-product-name";
    name.textContent = product.product_name;

    const description = document.createElement("p");
    description.className = "shop-product-description";
    description.textContent =
      product.description || "—";

    const price = document.createElement("strong");
    price.className = "shop-product-price";
    price.textContent = formatMoney(product.price);

    const stock = document.createElement("p");
    stock.className = "shop-product-stock";
    stock.textContent =
      product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === ""
        ? "Available stock: —"
        : "Available stock: " + product.stock_quantity + " " + (product.unit || "—");

    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.textContent =
      product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === ""
        ? "Stock Unavailable"
        : Number(product.stock_quantity) > 0 ? "Add to Cart" : "Out of Stock";

    addButton.className = "shop-add-button";
    addButton.disabled = product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === "" || Number(product.stock_quantity) <= 0;
    addButton.addEventListener("click", () => addToCart(product.id));

    const quickViewButton = document.createElement("button");
    quickViewButton.type = "button";
    quickViewButton.className = "shop-quick-view-button";
    quickViewButton.textContent = "Quick view";
    quickViewButton.addEventListener("click", event => {
      event.stopPropagation();
      openCustomerProductQuickView(product);
    });

    const compareButton = document.createElement("button");
    compareButton.type = "button";
    compareButton.className = "shop-compare-product-button";
    compareButton.dataset.compareProductId = product.id;
    compareButton.addEventListener("click", event => {
      event.stopPropagation();
      toggleCustomerProductComparison(product.id);
    });
    updateCustomerCompareCardButton(compareButton, product.id);

    card.append(media, category, name, description, price, stock, addButton, quickViewButton, compareButton);
    card.addEventListener("click", () => recordRecentlyViewedProduct(product.id));
    grid.appendChild(card);
  });

  customerProducts.appendChild(grid);
  applyCustomerProductSort();
  renderRecentlyViewedProducts();
  renderCustomerCompareTray();
  applyCustomerProductView();
  renderCart();
}

function closeCustomerProductQuickView() {
  const modal = document.getElementById("customerProductQuickView");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
}

function openCustomerProductQuickView(product) {
  if (!product) return;
  recordRecentlyViewedProduct(product.id);

  let modal = document.getElementById("customerProductQuickView");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "customerProductQuickView";
    modal.className = "shop-quick-view-overlay";
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `
      <section class="shop-quick-view-dialog" role="dialog" aria-modal="true" aria-labelledby="shopQuickViewTitle" tabindex="-1">
        <button type="button" class="shop-quick-view-close" aria-label="Close product details">×</button>
        <div class="shop-quick-view-content">
          <div class="shop-quick-view-media"></div>
          <div class="shop-quick-view-info">
            <span class="shop-quick-view-category"></span>
            <h2 id="shopQuickViewTitle"></h2>
            <p class="shop-quick-view-description"></p>
            <strong class="shop-quick-view-price"></strong>
            <p class="shop-quick-view-stock"></p>
            <div class="shop-quick-view-quantity">
              <button type="button" class="shop-quick-view-minus" aria-label="Decrease quantity">−</button>
              <output class="shop-quick-view-qty" aria-live="polite">1</output>
              <button type="button" class="shop-quick-view-plus" aria-label="Increase quantity">+</button>
            </div>
            <button type="button" class="shop-quick-view-add shop-add-button">Add to Cart</button>
          </div>
        </div>
      </section>
    `;
    document.body.appendChild(modal);
    modal.querySelector(".shop-quick-view-close").addEventListener("click", closeCustomerProductQuickView);
    modal.addEventListener("click", event => {
      if (event.target === modal) closeCustomerProductQuickView();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !modal.hidden) closeCustomerProductQuickView();
    });
  }

  const dialog = modal.querySelector(".shop-quick-view-dialog");
  const media = modal.querySelector(".shop-quick-view-media");
  media.replaceChildren();
  if (product.image_url) {
    const image = document.createElement("img");
    image.src = product.image_url;
    image.alt = product.product_name;
    image.addEventListener("error", () => {
      image.remove();
      media.textContent = "Farm supply";
    }, { once: true });
    media.appendChild(image);
  } else {
    media.textContent = "Farm supply";
  }

  modal.querySelector(".shop-quick-view-category").textContent = product.category || "—";
  modal.querySelector(".shop-quick-view-info h2").textContent = product.product_name;
  modal.querySelector(".shop-quick-view-description").textContent = product.description || "—";
  modal.querySelector(".shop-quick-view-price").textContent = formatMoney(product.price);
  const hasStock = product.stock_quantity !== null && product.stock_quantity !== undefined && product.stock_quantity !== "" && Number.isFinite(Number(product.stock_quantity));
  const stock = hasStock ? Math.max(0, Number(product.stock_quantity)) : null;
  modal.querySelector(".shop-quick-view-stock").textContent = hasStock ? "Available stock: " + stock + " " + (product.unit || "—") : "Available stock: —";
  const quantityOutput = modal.querySelector(".shop-quick-view-qty");
  const minus = modal.querySelector(".shop-quick-view-minus");
  const plus = modal.querySelector(".shop-quick-view-plus");
  const add = modal.querySelector(".shop-quick-view-add");
  let quantity = 1;
  const updateQuantity = () => {
    quantityOutput.textContent = String(quantity);
    minus.disabled = quantity <= 1;
    plus.disabled = quantity >= stock;
    add.disabled = stock <= 0;
    add.textContent = stock > 0 ? "Add " + quantity + " to Cart" : "Out of Stock";
  };
  minus.onclick = () => { quantity = Math.max(1, quantity - 1); updateQuantity(); };
  plus.onclick = () => { quantity = Math.min(stock, quantity + 1); updateQuantity(); };
  add.onclick = () => {
    const existing = customerCart.get(product.id);
    const inCart = existing ? existing.quantity : 0;
    if (inCart + quantity > stock) {
      alert("Your cart quantity plus this amount exceeds available stock.");
      return;
    }
    customerCart.set(product.id, { product, quantity: inCart + quantity });
    saveCustomerCart();
    renderCart();
    closeCustomerProductQuickView();
  };
  updateQuantity();
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  dialog.focus();
}

function recordRecentlyViewedProduct(productId) {
  if (!currentCustomer || !productId) return;
  recentlyViewedProductIds = [
    String(productId),
    ...recentlyViewedProductIds.filter(id => String(id) !== String(productId))
  ].slice(0, 5);

  try {
    localStorage.setItem(
      "stpb_recent_products_" + currentCustomer.id,
      JSON.stringify(recentlyViewedProductIds)
    );
  } catch (error) {
    console.warn("Recently viewed products could not be saved:", error);
  }

  renderRecentlyViewedProducts();
}

function renderRecentlyViewedProducts() {
  if (!customerProducts) return;
  const grid = customerProducts.querySelector(".shop-product-grid");
  if (!grid) return;

  let section = document.getElementById("customerRecentlyViewed");
  if (!section) {
    section = document.createElement("section");
    section.id = "customerRecentlyViewed";
    section.className = "shop-recently-viewed";
    const heading = document.createElement("h3");
    heading.textContent = "Recently viewed";
    const list = document.createElement("div");
    list.className = "shop-recently-viewed-list";
    section.append(heading, list);
    customerProducts.insertBefore(section, grid);
  }

  const list = section.querySelector(".shop-recently-viewed-list");
  list.replaceChildren();
  const recentProducts = recentlyViewedProductIds
    .map(id => availableProducts.find(product => String(product.id) === String(id)))
    .filter(Boolean);

  section.hidden = recentProducts.length === 0;
  recentProducts.forEach(product => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "shop-recently-viewed-item";
    const name = document.createElement("span");
    name.textContent = product.product_name;
    const price = document.createElement("strong");
    price.textContent = formatMoney(product.price);
    button.append(name, price);
    button.addEventListener("click", () => {
      setCustomerProductMode("shop");
      const card = Array.from(grid.children).find(item =>
        String(item.dataset.productId) === String(product.id)
      );
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    list.appendChild(button);
  });
}

function createCustomerOrderTracking(order) {
  const wrapper = document.createElement("div");
  wrapper.className = "customer-order-tracking";

  const status = String(order.order_status || "pending").toLowerCase();
  const isPickup = String(order.fulfillment_method || "delivery").toLowerCase() === "pickup";
  const terminalLabel = status === "cancelled" ? "This order was cancelled." :
    status === "rejected" ? "This order was not approved." : "";

  if (terminalLabel) {
    const message = document.createElement("p");
    message.className = "customer-order-tracking-terminal";
    message.textContent = terminalLabel;
    wrapper.appendChild(message);
    return wrapper;
  }

  const deliverySteps = [
    { label: "Order placed", statuses: ["pending"] },
    { label: "Order confirmed", statuses: ["approved"] },
    { label: "Order shipped", statuses: ["processing"] },
    { label: "Out for delivery", statuses: ["out_for_delivery"] },
    { label: "Delivered", statuses: ["completed"] }
  ];
  const pickupSteps = [
    { label: "Order placed", statuses: ["pending"] },
    { label: "Order confirmed", statuses: ["approved"] },
    { label: "Preparing order", statuses: ["processing"] },
    { label: "Ready for pickup", statuses: ["ready_for_pickup"] },
    { label: "Picked up", statuses: ["completed"] }
  ];
  const steps = isPickup ? pickupSteps : deliverySteps;
  const currentIndex = steps.findIndex(step => step.statuses.includes(status));

  if (currentIndex < 0) {
    const message = document.createElement("p");
    message.className = "customer-order-tracking-terminal";
    message.textContent = "Tracking details are not available for this order status yet.";
    wrapper.appendChild(message);
    return wrapper;
  }

  const list = document.createElement("ol");
  list.className = "customer-order-tracking-steps";
  steps.forEach((step, index) => {
    const item = document.createElement("li");
    item.className = "customer-order-tracking-step";
    if (index < currentIndex) item.classList.add("is-complete");
    if (index === currentIndex) item.classList.add("is-current");

    const marker = document.createElement("span");
    marker.className = "customer-order-tracking-marker";
    marker.textContent = index < currentIndex ? "✓" : String(index + 1);
    const label = document.createElement("small");
    label.textContent = step.label;
    item.append(marker, label);
    list.appendChild(item);
  });
  wrapper.appendChild(list);
  return wrapper;
}

function customerOrderStatusLabel(status) {
  const labels = {
    pending: "Awaiting Review",
    approved: "Confirmed",
    processing: "Shipped",
    out_for_delivery: "Out for Delivery",
    ready_for_pickup: "Ready for Pickup",
    completed: "Delivered",
    cancelled: "Cancelled",
    rejected: "Not Approved"
  };
  const key = String(status || "pending").toLowerCase();
  return labels[key] || key.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function customerPaymentMethodLabel(method) {
  const labels = { cash_on_delivery: "Cash on Delivery", pay_upon_pickup: "Pay upon Pickup", gcash_demo: "GCash", maya_demo: "Maya", bank_transfer_demo: "Bank Transfer" };
  return labels[method] || String(method || "Not recorded").replace(/[_-]+/g, " ");
}

function customerPaymentStatusLabel(status) {
  const labels = {
    pending: "Pending",
    unpaid: "Unpaid",
    paid: "Paid",
    refunded: "Refunded",
    partially_refunded: "Partially Refunded",
    failed: "Failed"
  };
  const key = String(status || "pending").toLowerCase();
  return labels[key] || key.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function createCustomerOrderMeta(label, value) {
  const item = document.createElement("div");
  item.className = "customer-order-meta";
  const caption = document.createElement("span");
  caption.textContent = label;
  const detail = document.createElement("strong");
  detail.textContent = value;
  item.append(caption, detail);
  return item;
}

function addPreviousOrderToCart(orderItems) {
  let added = 0;
  let skipped = 0;
  let adjusted = 0;

  (orderItems || []).forEach(orderItem => {
    const name = String(orderItem.product_name || '').trim().toLowerCase();
    const product = availableProducts.find(item =>
      String(item.product_name || '').trim().toLowerCase() === name
    );

    if (!product || Number(product.stock_quantity) <= 0) {
      skipped += 1;
      return;
    }

    const existing = customerCart.get(product.id);
    const currentQuantity = existing ? existing.quantity : 0;
    const requestedQuantity = Math.max(1, Number(orderItem.quantity) || 1);
    const availableQuantity = Math.max(0, Number(product.stock_quantity) - currentQuantity);
    const quantityToAdd = Math.min(requestedQuantity, availableQuantity);

    if (quantityToAdd <= 0) {
      skipped += 1;
      return;
    }

    customerCart.set(product.id, { product, quantity: currentQuantity + quantityToAdd });
    added += 1;
    if (quantityToAdd < requestedQuantity) adjusted += 1;
  });

  renderCart();
  document.getElementById('customerCartPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const messages = [];
  if (added) messages.push(added + ' product(s) added to your cart.');
  if (adjusted) messages.push(adjusted + ' product quantity(ies) reduced to available stock.');
  if (skipped) messages.push(skipped + ' product(s) skipped because unavailable or already at the stock limit.');
  if (!messages.length) messages.push('No products from this order could be added. Please check current stock.');
  alert(messages.join('\n'));
}

function applyCustomerOrderFilters() {
  const container = document.getElementById("customerOrderHistoryList");
  if (!container) return;
  const query = (document.getElementById("customerOrderSearch").value || "").trim().toLowerCase();
  const status = document.getElementById("customerOrderStatusFilter").value;
  const fulfillment = document.getElementById("customerOrderFulfillmentFilter").value;
  const cards = Array.from(container.querySelectorAll(".customer-order-card"));
  let visible = 0;
  cards.forEach(card => {
    const matchNumber = !query || (card.dataset.orderNumber || "").toLowerCase().includes(query);
    const matchStatus = status === "all" || card.dataset.orderStatus === status;
    const matchFulfillment = fulfillment === "all" || card.dataset.fulfillment === fulfillment;
    const show = matchNumber && matchStatus && matchFulfillment;
    card.hidden = !show;
    card.style.display = show ? "" : "none";
    if (show) visible++;
  });
  const count = document.getElementById("customerOrderFilterCount");
  if (count) count.textContent = cards.length ? "Showing " + visible + " of " + cards.length + " order(s)" : "";
  let empty = container.querySelector(".customer-order-filter-empty");
  if (cards.length && visible === 0) {
    if (!empty) {
      empty = document.createElement("p");
      empty.className = "customer-order-empty customer-order-filter-empty";
      empty.textContent = "No orders match your search or filters.";
      container.appendChild(empty);
    }
    empty.hidden = false;
  } else if (empty) empty.hidden = true;
}

async function loadCustomerOrderHistory() {
  const container = document.getElementById("customerOrderHistoryList");
  if (!container || !currentCustomer) return;

  container.textContent = "Loading your orders...";

  try {
    const { data: orders, error } = await supabase
      .from("customer_orders")
      .select(`
        id,
        order_number,
        fulfillment_method,
        payment_method,
        payment_reference,
        subtotal,
        total_amount,
        order_status,
        payment_status,
        delivery_address,
        customer_notes,
        created_at
      `)
      .eq("customer_id", currentCustomer.id)
      .eq("organization_id", ORGANIZATION_ID)
      .order("created_at", { ascending: false });

    if (error) throw error;

    container.replaceChildren();

    if (!orders || orders.length === 0) {
      const empty = document.createElement("p");
      empty.className = "customer-order-empty";
      empty.textContent = "You have not placed any orders yet.";
      container.appendChild(empty);
      return;
    }

    const orderIds = orders.map(order => order.id);
    const { data: orderItems, error: itemsError } = await supabase
      .from("customer_order_items")
      .select(`
        order_id,
        product_name,
        quantity,
        unit_price,
        subtotal
      `)
      .in("order_id", orderIds);

    if (itemsError) throw itemsError;

    const itemsByOrder = new Map();
    (orderItems || []).forEach(item => {
      if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
      itemsByOrder.get(item.order_id).push(item);
    });

    orders.forEach(order => {
      const orderItemsForCard = itemsByOrder.get(order.id) || [];
      const card = document.createElement("article");
      card.className = "customer-order-card";
      card.dataset.orderNumber = String(order.order_number || order.id);
      card.dataset.orderStatus = String(order.order_status || "pending").toLowerCase();
      card.dataset.fulfillment = String(order.fulfillment_method || "delivery").toLowerCase();

      const header = document.createElement("div");
      header.className = "customer-order-card-header";

      const identity = document.createElement("div");
      identity.className = "customer-order-identity";
      const heading = document.createElement("h3");
      heading.textContent = order.order_number || order.id;
      const date = document.createElement("p");
      date.textContent = new Date(order.created_at).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric"
      }).toUpperCase();
      identity.append(heading, date);

      const status = document.createElement("span");
      const statusKey = String(order.order_status || "pending").toLowerCase();
      status.className = "customer-order-status customer-order-status-" +
        statusKey.replace(/[^a-z0-9_-]/g, "");
      status.textContent = customerOrderStatusLabel(statusKey);
      header.append(identity, status);

      const summary = document.createElement("div");
      summary.className = "customer-order-summary";
      const summaryTitle = document.createElement("strong");
      summaryTitle.textContent = orderItemsForCard[0]?.product_name || "Customer order";
      const summaryMeta = document.createElement("p");
      const paymentText = customerPaymentMethodLabel(order.payment_method);
      const paymentStatusText = customerPaymentStatusLabel(order.payment_status);
      summaryMeta.textContent = "Order total " + formatMoney(order.total_amount) +
        " · " + paymentText + " · " + paymentStatusText;
      summary.append(summaryTitle, summaryMeta);

      const trackingButton = document.createElement("button");
      trackingButton.type = "button";
      trackingButton.className = "customer-order-details-toggle";
      trackingButton.textContent = "Track order & view details →";
      trackingButton.setAttribute("aria-expanded", "false");

      const trackingPanel = document.createElement("section");
      trackingPanel.className = "customer-order-details-panel customer-order-tracking-panel";
      trackingPanel.hidden = true;
      trackingPanel.setAttribute("aria-label", "Order tracking and details");

      const trackingHeader = document.createElement("div");
      trackingHeader.className = "customer-order-tracking-header";
      const etaLabel = document.createElement("span");
      etaLabel.textContent = "Estimated arrival";
      const etaValue = document.createElement("strong");
      etaValue.textContent = "To be confirmed";
      trackingHeader.append(etaLabel, etaValue);
      trackingPanel.appendChild(trackingHeader);
      trackingPanel.appendChild(createCustomerOrderTracking(order));

      const metadata = document.createElement("div");
      metadata.className = "customer-order-meta-grid";
      metadata.append(
        createCustomerOrderMeta(
          "Fulfillment",
          order.fulfillment_method === "pickup" ? "Pickup" : "Delivery"
        ),
        createCustomerOrderMeta("Payment", paymentText),
        createCustomerOrderMeta("Payment Status", paymentStatusText)
      );
      if (order.payment_reference) metadata.append(createCustomerOrderMeta("Payment Reference", order.payment_reference));
      trackingPanel.appendChild(metadata);

      const itemsSection = document.createElement("div");
      itemsSection.className = "customer-order-items-section";
      const itemsTitle = document.createElement("strong");
      itemsTitle.textContent = "Items in this order";
      const itemList = document.createElement("ul");
      itemList.className = "customer-order-items";

      orderItemsForCard.forEach(item => {
        const listItem = document.createElement("li");
        const itemName = document.createElement("span");
        itemName.textContent = item.product_name + " · Qty: " + item.quantity;
        const itemSubtotal = document.createElement("strong");
        itemSubtotal.textContent = formatMoney(item.subtotal);
        listItem.append(itemName, itemSubtotal);
        itemList.appendChild(listItem);
      });
      itemsSection.append(itemsTitle, itemList);
      trackingPanel.appendChild(itemsSection);

      const detailGrid = document.createElement("div");
      detailGrid.className = "customer-order-details-grid customer-order-tracking-extra";
      detailGrid.append(
        createCustomerOrderMeta("Order reference", order.id),
        createCustomerOrderMeta("Subtotal", formatMoney(order.subtotal))
      );
      if (order.fulfillment_method === "delivery" && order.delivery_address) {
        detailGrid.append(createCustomerOrderMeta("Delivery address", order.delivery_address));
      }
      if (order.customer_notes) detailGrid.append(createCustomerOrderMeta("Order notes", order.customer_notes));
      trackingPanel.appendChild(detailGrid);

      trackingButton.addEventListener("click", () => {
        const isOpen = !trackingPanel.hidden;
        trackingPanel.hidden = isOpen;
        trackingButton.textContent = isOpen ? "Track order & view details →" : "Hide order details ↑";
        trackingButton.setAttribute("aria-expanded", String(!isOpen));
      });

      const footer = document.createElement("div");
      footer.className = "customer-order-card-footer";
      const totalLabel = document.createElement("span");
      totalLabel.textContent = "Order total";
      const total = document.createElement("strong");
      total.textContent = formatMoney(order.total_amount);
      footer.append(totalLabel, total);

      const buyAgainButton = document.createElement("button");
      buyAgainButton.type = "button";
      buyAgainButton.className = "customer-order-buy-again";
      buyAgainButton.textContent = "Buy Again";
      buyAgainButton.addEventListener("click", () => {
        addPreviousOrderToCart(orderItemsForCard);
      });

      card.append(header, summary, footer, trackingButton, trackingPanel, buyAgainButton);
      container.appendChild(card);
    });
    applyCustomerOrderFilters();
  } catch (error) {
    console.error("Order history error:", error);
    container.textContent = "Unable to load your order history. Please try again.";
  }
}

// ==========================================
// CUSTOMER PRODUCT SEARCH, CATEGORY & SORT
// ==========================================

function updateCustomerCompareCardButton(button, productId) {
  const isSelected = comparedProductIds.some(id => String(id) === String(productId));
  button.textContent = isSelected ? "Selected for compare" : "Compare";
  button.classList.toggle("is-selected", isSelected);
  button.setAttribute("aria-pressed", String(isSelected));
}

function toggleCustomerProductComparison(productId) {
  const existingIndex = comparedProductIds.findIndex(id => String(id) === String(productId));
  if (existingIndex >= 0) {
    comparedProductIds.splice(existingIndex, 1);
  } else {
    if (comparedProductIds.length >= 3) {
      const status = document.getElementById("customerCompareStatus");
      if (status) status.textContent = "You can compare up to 3 products at a time. Remove one to add another.";
      return;
    }
    comparedProductIds.push(String(productId));
  }

  document.querySelectorAll("[data-compare-product-id]").forEach(button => {
    updateCustomerCompareCardButton(button, button.dataset.compareProductId);
  });
  renderCustomerCompareTray();
}

function renderCustomerCompareTray() {
  const grid = customerProducts?.querySelector(".shop-product-grid");
  if (!grid) return;

  let tray = document.getElementById("customerCompareTray");
  if (!tray) {
    tray = document.createElement("section");
    tray.id = "customerCompareTray";
    tray.className = "shop-compare-tray";
    tray.innerHTML = `
      <div class="shop-compare-tray-copy">
        <strong>Compare products</strong>
        <p class="shop-compare-tray-count"></p>
        <div class="shop-compare-selected-list"></div>
        <p id="customerCompareStatus" class="shop-compare-status" role="status" aria-live="polite"></p>
      </div>
      <div class="shop-compare-tray-actions">
        <button type="button" class="shop-compare-clear">Clear</button>
        <button type="button" class="shop-compare-open shop-add-button">Compare selected</button>
      </div>
    `;
    tray.querySelector(".shop-compare-clear").addEventListener("click", clearCustomerProductComparison);
    tray.querySelector(".shop-compare-open").addEventListener("click", openCustomerProductComparison);
  }

  tray.hidden = comparedProductIds.length === 0;
  tray.querySelector(".shop-compare-tray-count").textContent =
    comparedProductIds.length + " of 3 products selected";
  const selectedList = tray.querySelector(".shop-compare-selected-list");
  selectedList.replaceChildren();
  comparedProductIds.forEach(id => {
    const product = availableProducts.find(item => String(item.id) === String(id));
    if (!product) return;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "shop-compare-chip";
    chip.textContent = product.product_name + " ×";
    chip.setAttribute("aria-label", "Remove " + product.product_name + " from comparison");
    chip.addEventListener("click", () => toggleCustomerProductComparison(product.id));
    selectedList.appendChild(chip);
  });
  if (comparedProductIds.length < 2) {
    tray.querySelector(".shop-compare-open").disabled = true;
    const status = tray.querySelector(".shop-compare-status");
    if (status && !status.textContent) status.textContent = "Select at least 2 products to compare.";
  } else {
    tray.querySelector(".shop-compare-open").disabled = false;
    const status = tray.querySelector(".shop-compare-status");
    if (status) status.textContent = "";
  }
  customerProducts.insertBefore(tray, grid);
}

function clearCustomerProductComparison() {
  comparedProductIds = [];
  document.querySelectorAll("[data-compare-product-id]").forEach(button => {
    updateCustomerCompareCardButton(button, button.dataset.compareProductId);
  });
  renderCustomerCompareTray();
}

function closeCustomerProductComparison() {
  const modal = document.getElementById("customerProductComparisonModal");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
}

function openCustomerProductComparison() {
  const products = comparedProductIds
    .map(id => availableProducts.find(product => String(product.id) === String(id)))
    .filter(Boolean);
  if (products.length < 2) return;

  let modal = document.getElementById("customerProductComparisonModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "customerProductComparisonModal";
    modal.className = "shop-compare-modal-overlay";
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `
      <section class="shop-compare-modal" role="dialog" aria-modal="true" aria-labelledby="customerCompareTitle" tabindex="-1">
        <header class="shop-compare-modal-header">
          <div><p>PRODUCT COMPARISON</p><h2 id="customerCompareTitle">Compare farm supplies</h2></div>
          <button type="button" class="shop-compare-modal-close" aria-label="Close comparison">×</button>
        </header>
        <div class="shop-compare-table-wrap"><table class="shop-compare-table"></table></div>
      </section>
    `;
    document.body.appendChild(modal);
    modal.querySelector(".shop-compare-modal-close").addEventListener("click", closeCustomerProductComparison);
    modal.addEventListener("click", event => {
      if (event.target === modal) closeCustomerProductComparison();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !modal.hidden) closeCustomerProductComparison();
    });
  }

  const table = modal.querySelector(".shop-compare-table");
  table.replaceChildren();
  const header = document.createElement("tr");
  const firstHeader = document.createElement("th");
  firstHeader.scope = "col";
  firstHeader.textContent = "Product details";
  header.appendChild(firstHeader);
  products.forEach(product => {
    const cell = document.createElement("th");
    cell.scope = "col";
    const name = document.createElement("strong");
    name.textContent = product.product_name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "shop-compare-remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      toggleCustomerProductComparison(product.id);
      if (comparedProductIds.length < 2) closeCustomerProductComparison();
      else openCustomerProductComparison();
    });
    cell.append(name, remove);
    header.appendChild(cell);
  });
  const thead = document.createElement("thead");
  thead.appendChild(header);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const rows = [
    ["Category", product => product.category || "—"],
    ["Price", product => formatMoney(product.price)],
    ["Available stock", product => product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === "" ? "—" : Math.max(0, Number(product.stock_quantity)) + " " + (product.unit || "—")],
    ["Description", product => product.description || "—"]
  ];
  rows.forEach(([label, valueFor]) => {
    const row = document.createElement("tr");
    const labelCell = document.createElement("th");
    labelCell.scope = "row";
    labelCell.textContent = label;
    row.appendChild(labelCell);
    products.forEach(product => {
      const cell = document.createElement("td");
      cell.textContent = valueFor(product);
      row.appendChild(cell);
    });
    tbody.appendChild(row);
  });
  table.appendChild(tbody);

  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  modal.querySelector(".shop-compare-modal").focus();
}

const CUSTOMER_PRODUCT_CATEGORY_RANGES = Object.freeze({
  "tractors-planting": [1, 16],
  "irrigation-water": [17, 20],
  "fencing-livestock": [21, 34],
  "storage-handling": [35, 38],
  "maintenance-repair": [39, 43],
  "safety": [44, 47],
  "agricultural-chemicals": [48, 52],
  "additional": [53, 54]
});

function matchesCustomerProductCategory(product, selectedCategory) {
  if (selectedCategory === "all") return true;

  const range = CUSTOMER_PRODUCT_CATEGORY_RANGES[selectedCategory];
  if (!range) return false;

  const productCode = String(product.product_code || "").trim().toUpperCase();
  if (!productCode.startsWith("FS-") || productCode.length !== 6) return false;

  const productNumber = Number(productCode.slice(3));
  if (!Number.isInteger(productNumber)) return false;
  return productNumber >= range[0] && productNumber <= range[1];
}

function applyCustomerProductView() {
  const query = (customerSearch?.value || "").trim().toLowerCase();
  const grid = customerProducts.querySelector(".shop-product-grid");
  if (!grid) return;

  const cards = Array.from(grid.querySelectorAll(".shop-product-card"));
  let visible = 0;
  let visibleOutOfStock = 0;

  cards.forEach(card => {
    const product = availableProducts.find(item =>
      String(item.id) === String(card.dataset.productId)
    );
    if (!product) return;

    const matchesCategory = matchesCustomerProductCategory(
      product,
      selectedCustomerCategory
    );
    const haystack = [product.product_name, product.description, product.category]
      .filter(Boolean).join(" ").toLowerCase();
    const matchesSearch = !query || haystack.includes(query);
    const matchesFavorites = !showFavoritesOnly || favoriteProductIds.has(product.id);
    const shouldShowCard = matchesCategory && matchesSearch && matchesFavorites;

    card.hidden = !shouldShowCard;
    card.style.display = shouldShowCard ? "flex" : "none";

    if (shouldShowCard) {
      visible++;
      const stock = Number(product.stock_quantity);
      if (!Number.isFinite(stock) || stock <= 0) visibleOutOfStock++;
    }
  });

  const stockGroupHeading = grid.querySelector(".shop-out-of-stock-divider");
  if (stockGroupHeading) {
    stockGroupHeading.hidden = visibleOutOfStock === 0;
    stockGroupHeading.textContent =
      "Out of stock · " + visibleOutOfStock +
      (visibleOutOfStock === 1 ? " product" : " products");
  }

  if (customerProductCount) {
    customerProductCount.textContent = showFavoritesOnly
      ? `${visible} saved product${visible === 1 ? "" : "s"}`
      : `${visible} product${visible === 1 ? "" : "s"} available`;
  }

  let emptyState = customerProducts.querySelector(".shop-product-empty");
  if (visible === 0) {
    if (!emptyState) {
      emptyState = document.createElement("p");
      emptyState.className = "shop-product-empty";
      customerProducts.appendChild(emptyState);
    }
    emptyState.textContent = showFavoritesOnly
      ? "You have no saved favorites yet. Select the heart on a product to save it here."
      : "No products match your current search or category.";
  } else if (emptyState) {
    emptyState.remove();
  }
}
function syncCustomerPortalView() {
  let mode = customerScreen?.dataset.customerView || "shop";
  if (!currentCustomer && mode !== "shop") {
    mode = "shop";
    if (customerScreen) customerScreen.dataset.customerView = "shop";
  }
  const shopView = document.getElementById("customerShopView");
  const accountViews = document.getElementById("customerAccountViews");
  const orderHistory = document.getElementById("customerOrderHistory");
  const accountProfile = document.getElementById("customerAccountProfile");
  const isAccountView = mode === "orders" || mode === "account";

  if (shopView) shopView.hidden = isAccountView;
  if (accountViews) accountViews.hidden = !isAccountView;
  if (orderHistory) orderHistory.hidden = mode !== "orders";
  if (accountProfile) accountProfile.hidden = mode !== "account";

  document.querySelectorAll("[data-customer-view]").forEach(link => {
    const active = link.dataset.customerView === mode;
    link.classList.toggle("active", active);
    link.setAttribute("aria-current", active ? "page" : "false");
  });

  const breadcrumb = document.querySelector(".shop-breadcrumb strong");
  if (breadcrumb) {
    const labels = { shop: "Shop collection", favorites: "Saved favorites", orders: "My Order History", account: "My Account Settings" };
    breadcrumb.textContent = labels[mode] || labels.shop;
  }

  const heading = document.querySelector(".shop-products-heading h2");
  if (heading) heading.textContent = mode === "favorites" ? "Saved favorites" : "Available products";

  const search = document.querySelector(".shop-search");
  if (search) search.hidden = isAccountView;
}

function setCustomerProductMode(mode) {
  const nextMode = ["shop", "favorites", "orders", "account"].includes(mode) ? mode : "shop";
  if (!currentCustomer && nextMode !== "shop") {
    showLogin();
    setAuthMode("login");
    showMessage("Please sign in or create an account to access favorites, orders, and account settings. Your cart will be kept.");
    return;
  }
  showFavoritesOnly = nextMode === "favorites";
  if (customerScreen) customerScreen.dataset.customerView = nextMode;

  // Favorites show all saved items, independent of the shop's prior filters.
  if (showFavoritesOnly) {
    if (customerSearch) customerSearch.value = "";
    selectedCustomerCategory = "all";
    document.querySelectorAll("[data-shop-filter]").forEach(button => {
      const active = button.dataset.shopFilter === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-shop-category]").forEach(button => {
      const active = button.dataset.shopCategory === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  syncCustomerPortalView();
  if (nextMode === "shop" || nextMode === "favorites") applyCustomerProductView();
}

document.querySelectorAll("[data-customer-view]").forEach(link => {
  link.addEventListener("click", () => {
    setCustomerProductMode(link.dataset.customerView);
  });
});

function setCustomerCategory(category) {
  selectedCustomerCategory = category || "all";
  document.querySelectorAll("[data-shop-filter]").forEach(button => {
    const isSelected = button.dataset.shopFilter === selectedCustomerCategory;
    button.classList.toggle("active", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
  document.querySelectorAll("[data-shop-category]").forEach(button => {
    const isSelected = button.dataset.shopCategory === selectedCustomerCategory;
    button.classList.toggle("active", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });
  applyCustomerProductView();
}

document.querySelectorAll("[data-shop-filter]").forEach(button => {
  button.addEventListener("click", () => setCustomerCategory(button.dataset.shopFilter));
});
document.querySelectorAll("[data-shop-category]").forEach(button => {
  button.addEventListener("click", () => {
    setCustomerProductMode("shop");
    setCustomerCategory(button.dataset.shopCategory);
    document.getElementById("customerProducts")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

document.querySelectorAll("[data-customer-open-shop]").forEach(link => {
  link.addEventListener("click", () => setCustomerProductMode("shop"));
});
customerSearch?.addEventListener("input", applyCustomerProductView);
document.getElementById("customerAccountButton")?.addEventListener("click", () => {
  setCustomerProductMode("account");
  document.getElementById("customerAccountProfile")?.scrollIntoView({ behavior: "smooth", block: "start" });
});
function applyCustomerProductSort() {
  const grid = customerProducts.querySelector(".shop-product-grid");
  if (!grid) return;

  const sortValue = customerSort?.value || "recommended";
  let products = [...availableProducts];
  const stockOf = product => {
    const value = Number(product.stock_quantity);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  const nameOf = product => String(product.product_name || "");
  const byName = (a, b) => nameOf(a).localeCompare(nameOf(b));

  if (sortValue === "price-low") {
    products.sort((a, b) => Number(a.price) - Number(b.price) || byName(a, b));
  } else if (sortValue === "price-high") {
    products.sort((a, b) => Number(b.price) - Number(a.price) || byName(a, b));
  } else if (sortValue === "name") {
    products.sort(byName);
  } else if (sortValue === "stock-available") {
    const inStock = products
      .filter(product => stockOf(product) > 0)
      .sort((a, b) => stockOf(b) - stockOf(a) || byName(a, b));
    const outOfStock = products
      .filter(product => stockOf(product) <= 0)
      .sort(byName);

    // Build the grid in document order, with a dedicated out-of-stock
    // divider between available products and zero-stock products.
    products = [...inStock, ...outOfStock];

    const cardsByProductId = new Map(
      Array.from(grid.querySelectorAll(".shop-product-card")).map(card => [
        String(card.dataset.productId),
        card
      ])
    );
    const fragment = document.createDocumentFragment();

    inStock.forEach(product => {
      const card = cardsByProductId.get(String(product.id));
      if (card) {
        card.style.removeProperty("order");
        fragment.appendChild(card);
      }
    });

    if (outOfStock.length > 0) {
      const divider = document.createElement("div");
      divider.className = "shop-out-of-stock-divider";
      divider.setAttribute("role", "heading");
      divider.setAttribute("aria-level", "3");
      divider.textContent = "Out of stock · " + outOfStock.length +
        (outOfStock.length === 1 ? " product" : " products");
      fragment.appendChild(divider);
    }

    outOfStock.forEach(product => {
      const card = cardsByProductId.get(String(product.id));
      if (card) {
        card.style.removeProperty("order");
        fragment.appendChild(card);
      }
    });

    grid.replaceChildren(fragment);
    return;
  }

  // For all other sort modes, render the sorted product cards in the
  // exact DOM order rather than relying on CSS order values.
  const cardsByProductId = new Map(
    Array.from(grid.querySelectorAll(".shop-product-card")).map(card => [
      String(card.dataset.productId),
      card
    ])
  );
  const fragment = document.createDocumentFragment();

  products.forEach(product => {
    const card = cardsByProductId.get(String(product.id));
    if (card) {
      card.style.removeProperty("order");
      fragment.appendChild(card);
    }
  });

  grid.replaceChildren(fragment);
}
customerSort?.addEventListener("change", () => {
  applyCustomerProductSort();
  applyCustomerProductView();
});

// ==========================================
// CUSTOMER ORDER HISTORY
// ==========================================

// ==========================================
// CUSTOMER ACCOUNT PROFILE
// ==========================================

function setCustomerAvatar(element, name, url) {
  if (!element) return;
  const initials = String(name || "Customer").trim().split(/\s+/).filter(Boolean).map(part => part[0]).join("").slice(0, 2).toUpperCase() || "CU";
  element.replaceChildren();
  let safeUrl = null;
  try { const parsed = new URL(String(url || "").trim()); if ((parsed.protocol === "https:" && parsed.hostname && !parsed.username && !parsed.password) || parsed.protocol === "blob:") safeUrl = parsed.href; } catch {}
  if (!safeUrl) { element.textContent = initials; return; }
  const image = document.createElement("img");
  image.alt = ""; image.referrerPolicy = "no-referrer"; image.src = safeUrl;
  image.addEventListener("error", () => element.replaceChildren(document.createTextNode(initials)), { once: true });
  element.appendChild(image);
}

function applyCustomerTheme(preference) {
  // Default is intentionally the white/light appearance, independent of device settings.
  const theme = preference === "dark" ? "dark" : "light";
  if (!customerScreen) return;
  customerScreen.dataset.theme = theme;
  customerScreen.classList.toggle("customer-theme-dark", theme === "dark");
}

function createCustomerAccountElements() {
  if (document.getElementById("customerAccountProfile")) return;
  const section = document.createElement("section");
  section.id = "customerAccountProfile";
  section.className = "customer-account-profile";
  section.innerHTML = `
    <div class="customer-account-profile-heading"><div>
      <p class="customer-account-profile-eyebrow">YOUR ACCOUNT</p>
      <h2>My Account Settings</h2>
      <p>Manage your profile, password, appearance, and delivery details.</p>
    </div></div>
    <form id="customerAccountProfileForm" class="customer-account-profile-form">
      <div class="customer-account-profile-field"><label for="customerProfileEmail">Email address</label><input id="customerProfileEmail" type="email" maxlength="254" autocomplete="email" placeholder="Enter your email address"><small>You can add or change your sign-in email here. We will send a confirmation link to the new address.</small></div>
      <div class="customer-account-profile-field"><label for="customerProfileFullName">Full name</label><input id="customerProfileFullName" type="text" maxlength="100" autocomplete="name" required></div>
      <div class="customer-account-profile-field"><label for="customerProfilePhone">Contact number</label><input id="customerProfilePhone" type="tel" maxlength="30" autocomplete="tel" placeholder="Enter your contact number"></div>
      <div class="customer-account-profile-field"><label for="customerProfileDeliveryAddress">Saved delivery address</label><textarea id="customerProfileDeliveryAddress" rows="3" maxlength="500" autocomplete="street-address" placeholder="House or unit, street, barangay, city, province"></textarea><small>This address will be filled in automatically for delivery checkout.</small></div>
      <div class="customer-account-profile-field"><label for="customerProfileTheme">Appearance</label><select id="customerProfileTheme"><option value="system">Default (White)</option><option value="light">Light</option><option value="dark">Dark</option></select><small>Your choice is saved to your account.</small></div>
      <div class="customer-account-profile-field"><label for="customerProfileAvatarFile">Profile picture</label><input id="customerProfileAvatarFile" type="file" accept="image/jpeg,image/png,image/webp"><small>Choose an image from your device or gallery. JPG, PNG, or WebP, maximum 2 MB.</small><div class="customer-avatar-preview" id="customerAvatarPreview"></div></div>
      <div class="customer-account-profile-field customer-account-profile-address-field"><label for="customerProfileAvatarUrl">Or use an image URL</label><input id="customerProfileAvatarUrl" type="url" inputmode="url" placeholder="https://example.com/profile-picture.jpg"><small>Use a secure HTTPS image link. A selected file takes priority over the URL.</small></div>
      <div class="customer-account-profile-actions"><p id="customerAccountProfileMessage" role="status" aria-live="polite"></p><button type="submit" id="saveCustomerAccountProfile" class="customer-account-profile-save">Save changes</button></div>
    </form>
    <div class="customer-account-security"><h3>Change password</h3><p>Confirm your current password before setting a new one.</p>
      <form id="customerPasswordForm" class="customer-password-form">
        <label>Current password<input id="customerCurrentPassword" type="password" autocomplete="current-password" required></label>
        <label>New password<input id="customerNewPassword" type="password" autocomplete="new-password" minlength="8" required></label>
        <label>Confirm new password<input id="customerConfirmPassword" type="password" autocomplete="new-password" minlength="8" required></label>
        <div class="customer-account-profile-actions"><p id="customerPasswordMessage" role="status" aria-live="polite"></p><button type="submit" id="customerChangePassword" class="customer-account-profile-save">Update password</button></div>
      </form>
    </div>`;
  section.hidden = true;
  const mount = document.getElementById("customerOrderHistoryMount");
  const history = document.getElementById("customerOrderHistory");
  if (mount) mount.insertBefore(section, history || null); else customerProducts.parentElement.appendChild(section);
  syncCustomerPortalView();

  const topbarAvatar = document.getElementById("customerTopbarAvatar");
  if (topbarAvatar) topbarAvatar.addEventListener("click", () => document.getElementById("customerAccountButton")?.click());

  const form = document.getElementById("customerAccountProfileForm");
  const emailInput = document.getElementById("customerProfileEmail");
  const nameInput = document.getElementById("customerProfileFullName");
  const phoneInput = document.getElementById("customerProfilePhone");
  const addressInput = document.getElementById("customerProfileDeliveryAddress");
  const themeInput = document.getElementById("customerProfileTheme");
  const avatarFile = document.getElementById("customerProfileAvatarFile");
  const avatarUrl = document.getElementById("customerProfileAvatarUrl");
  const preview = document.getElementById("customerAvatarPreview");
  const message = document.getElementById("customerAccountProfileMessage");
  const saveButton = document.getElementById("saveCustomerAccountProfile");
  nameInput.value = currentCustomer?.full_name || "";
  phoneInput.value = currentCustomer?.phone || "";
  addressInput.value = currentCustomer?.delivery_address || "";
  themeInput.value = currentCustomer?.theme_preference || "system";
  avatarUrl.value = currentCustomer?.avatar_url || "";
  setCustomerAvatar(preview, currentCustomer?.full_name, currentCustomer?.avatar_url);
  supabase.auth.getUser().then(({ data, error }) => { if (!error && emailInput) emailInput.value = currentCustomer?.email || data.user?.email || ""; });

  avatarFile.addEventListener("change", () => {
    const file = avatarFile.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      avatarFile.value = ""; message.textContent = "Choose a JPG, PNG, or WebP image no larger than 2 MB."; return;
    }
    setCustomerAvatar(preview, currentCustomer?.full_name, URL.createObjectURL(file));
  });
  avatarUrl.addEventListener("input", () => { if (!avatarFile.files?.length) setCustomerAvatar(preview, currentCustomer?.full_name, avatarUrl.value); });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!currentCustomer) return;
    const fullName = nameInput.value.trim(), phone = phoneInput.value.trim(), deliveryAddress = addressInput.value.trim(), themePreference = themeInput.value;
    const requestedEmail = emailInput.value.trim().toLowerCase();
    if (!fullName) { message.textContent = "Please enter your full name."; return; }
    if (requestedEmail && !emailInput.validity.valid) { message.textContent = "Please enter a valid email address."; emailInput.focus(); return; }
    saveButton.disabled = true; message.textContent = "Saving your profile...";
    try {
      let avatarValue = currentCustomer.avatar_url || null;
      const file = avatarFile.files?.[0];
      if (file) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) throw new Error("Choose a JPG, PNG, or WebP image no larger than 2 MB.");
        const extension = ({ "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" })[file.type];
        const objectPath = currentCustomer.id + "/profile-" + Date.now() + "." + extension;
        const { error: uploadError } = await supabase.storage.from("customer-avatars").upload(objectPath, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
        if (uploadError) throw uploadError;
        avatarValue = supabase.storage.from("customer-avatars").getPublicUrl(objectPath).data.publicUrl;
      } else if (avatarUrl.value.trim()) {
        let parsed;
        try { parsed = new URL(avatarUrl.value.trim()); } catch { throw new Error("Enter a valid image URL."); }
        if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) throw new Error("Profile picture URLs must use HTTPS.");
        avatarValue = parsed.href;
      }
      const { data, error } = await supabase.from("customer_profiles").update({
        full_name: fullName, email: requestedEmail || null, phone: phone || null, delivery_address: deliveryAddress || null,
        avatar_url: avatarValue, theme_preference: themePreference, updated_at: new Date().toISOString()
      }).eq("id", currentCustomer.id).select("id, full_name, email, phone, delivery_address, avatar_url, theme_preference").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Your profile could not be updated. Please sign in again and retry.");
      currentCustomer = { ...currentCustomer, ...data };
      customerName.textContent = data.full_name || "Customer";
      const sidebarName = document.getElementById("customerSidebarName");
      if (sidebarName) sidebarName.textContent = data.full_name || "Customer";
      setCustomerAvatar(document.getElementById("customerAvatar"), data.full_name, data.avatar_url);
      setCustomerAvatar(document.getElementById("customerTopbarAvatarImage"), data.full_name, data.avatar_url);
      setCustomerAvatar(preview, data.full_name, data.avatar_url);
      applyCustomerTheme(data.theme_preference);
      avatarUrl.value = data.avatar_url || ""; avatarFile.value = "";
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw authError || new Error("Your sign-in session could not be verified.");
      const currentEmail = String(authData.user.email || "").trim().toLowerCase();
      if (requestedEmail && requestedEmail !== currentEmail) {
        const { error: emailUpdateError } = await supabase.auth.updateUser({ email: requestedEmail });
        if (emailUpdateError) throw new Error("Your profile was saved, but the email change could not be requested: " + emailUpdateError.message);
        emailInput.value = requestedEmail;
        message.textContent = "Your profile was saved. Check " + requestedEmail + " for the confirmation link. Your sign-in email will update after you confirm it.";
      } else {
        message.textContent = requestedEmail ? "Your profile and preferences have been saved." : "Your profile and preferences have been saved. You can add an email address anytime.";
      }
    } catch (error) {
      console.error("Customer profile update error:", error);
      message.textContent = error.message || "Unable to save your profile. Please try again.";
    } finally { saveButton.disabled = false; }
  });

  const passwordForm = document.getElementById("customerPasswordForm");
  const passwordMessage = document.getElementById("customerPasswordMessage");
  const passwordButton = document.getElementById("customerChangePassword");
  passwordForm.addEventListener("submit", async event => {
    event.preventDefault();
    const currentPassword = document.getElementById("customerCurrentPassword").value;
    const newPassword = document.getElementById("customerNewPassword").value;
    const confirmPassword = document.getElementById("customerConfirmPassword").value;
    if (newPassword.length < 8) { passwordMessage.textContent = "Use at least 8 characters for the new password."; return; }
    if (newPassword !== confirmPassword) { passwordMessage.textContent = "The new passwords do not match."; return; }
    if (currentPassword === newPassword) { passwordMessage.textContent = "Choose a password different from your current password."; return; }
    passwordButton.disabled = true; passwordMessage.textContent = "Verifying your current password...";
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user?.email) throw userError || new Error("Unable to verify your signed-in account.");
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email: userData.user.email, password: currentPassword });
      if (verifyError) throw new Error("Your current password is incorrect.");
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;
      passwordForm.reset(); passwordMessage.textContent = "Your password has been updated successfully.";
    } catch (error) { passwordMessage.textContent = error.message || "Unable to update your password. Please try again."; }
    finally { passwordButton.disabled = false; }
  });
}

function createOrderHistoryElements() {
  if (document.getElementById("customerOrderHistory")) {
    return;
  }

  const section = document.createElement("section");
  section.id = "customerOrderHistory";

  section.style.background = "#ffffff";
  section.style.padding = "20px";
  section.style.border = "1px solid #e5e9e5";
  section.style.borderRadius = "12px";
  section.style.margin = "20px 0";

  section.innerHTML = `
    <div style="
      display:flex;
      justify-content:space-between;
      align-items:center;
      gap:12px;
      flex-wrap:wrap;
    ">
      <h2 style="margin:0;color:#1b4332">
        My Order History
      </h2>

      <button
        type="button"
        id="refreshCustomerOrders"
        class="cart-action-button"
      >
        Refresh
      </button>
    </div>

    <div class="customer-order-history-tools" aria-label="Search and filter orders">
      <label class="customer-order-history-search"><span>Search order number</span><input id="customerOrderSearch" type="search" placeholder="Enter order number..." autocomplete="off"></label>
      <label><span>Order status</span><select id="customerOrderStatusFilter"><option value="all">All statuses</option><option value="pending">Awaiting Review</option><option value="approved">Approved</option><option value="ready_for_pickup">Ready for Pickup</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="rejected">Not Approved</option></select></label>
      <label><span>Fulfillment</span><select id="customerOrderFulfillmentFilter"><option value="all">Delivery & Pickup</option><option value="delivery">Delivery</option><option value="pickup">Pickup</option></select></label>
      <button type="button" id="resetCustomerOrderFilters" class="customer-order-filter-reset">Reset filters</button>
      <p id="customerOrderFilterCount" class="customer-order-filter-count" aria-live="polite"></p>
    </div>
    <div id="customerOrderHistoryList" style="margin-top:15px">Loading your orders...</div>
  `;

  section.hidden = true;
  const historyMount = document.getElementById("customerOrderHistoryMount");
  (historyMount || customerProducts.parentElement).appendChild(section);
  syncCustomerPortalView();

  document.getElementById("refreshCustomerOrders").addEventListener("click", loadCustomerOrderHistory);
  const search = document.getElementById("customerOrderSearch");
  const statusFilter = document.getElementById("customerOrderStatusFilter");
  const fulfillmentFilter = document.getElementById("customerOrderFulfillmentFilter");
  search.addEventListener("input", applyCustomerOrderFilters);
  statusFilter.addEventListener("change", applyCustomerOrderFilters);
  fulfillmentFilter.addEventListener("change", applyCustomerOrderFilters);
  document.getElementById("resetCustomerOrderFilters").addEventListener("click", () => {
    search.value = "";
    statusFilter.value = "all";
    fulfillmentFilter.value = "all";
    applyCustomerOrderFilters();
  });
}

// ==========================================
// SHOPPING CART
// ==========================================

function formatMoney(amount) {
  if (amount === null || amount === undefined || amount === "" || !Number.isFinite(Number(amount))) return "—";
  return "₱" + Number(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function createCartElements() {
  if (document.getElementById("customerCartPanel")) return;

  const panel = document.createElement("section");
  panel.id = "customerCartPanel";
  panel.className = "cart-panel shop-cart-card";

  panel.innerHTML = `
    <div class="shop-cart-heading">
      <div>
        <span class="shop-cart-icon" aria-hidden="true">▣</span>
        <div>
          <h2>Your farm cart</h2>
          <small id="customerCartCount">0 items</small>
        </div>
      </div>
    </div>
    <div class="shop-cart-items" id="customerCartItems" aria-live="polite"></div>
    <div class="shop-cart-summary">
      <div><span>Subtotal</span><strong id="customerCartTotal">₱0.00</strong></div>
      <p>Delivery or pickup details are confirmed at checkout.</p>
    </div>
    <button type="button" class="cart-action-button shop-checkout-button"
      id="customerCheckoutButton" disabled>
      <span>Continue to checkout</span><span aria-hidden="true">→</span>
    </button>
    <p class="shop-cart-secure" id="customerCartNotice">✓ Secure order processing</p>
  `;

  const cartMount = document.getElementById("customerCartMount");
  (cartMount || customerProducts.parentElement).appendChild(panel);

  document.getElementById("customerCheckoutButton")
    .addEventListener("click", openCheckout);

  const modal = document.createElement("div");
  modal.id = "customerCheckoutModal";
  modal.className = "checkout-overlay";

  modal.innerHTML = `
    <section class="checkout-box" role="dialog" aria-modal="true"
      aria-labelledby="checkoutTitle" tabindex="-1">
      <div class="checkout-header">
        <div>
          <span class="checkout-eyebrow">ORDER REVIEW</span>
          <h2 id="checkoutTitle">Complete your order</h2>
          <p>Confirm your items and choose how you would like to receive them.</p>
        </div>
        <button type="button" class="checkout-close" id="closeCheckout"
          aria-label="Close checkout">×</button>
      </div>

      <div class="checkout-order-summary">
        <div class="checkout-summary-heading">
          <strong>Order summary</strong>
          <span id="checkoutItemCount">0 items</span>
        </div>
        <div id="checkoutSummary" class="checkout-summary-items"></div>
        <div class="checkout-summary-total">
          <span>Subtotal</span>
          <strong id="checkoutTotal">₱0.00</strong>
        </div>
      </div>

      <div class="checkout-section">
        <h3>Delivery or pickup</h3>
        <label for="checkoutFulfillment">Fulfillment method</label>
        <select id="checkoutFulfillment" class="checkout-input">
          <option value="delivery">Delivery</option>
          <option value="pickup">Pickup</option>
        </select>

        <label for="checkoutPayment">Payment method</label>
        <select id="checkoutPayment" class="checkout-input">
          <option value="cash_on_delivery">Cash on Delivery</option>
          <option value="pay_upon_pickup">Pay upon Pickup</option>
          <option value="gcash_demo">GCash</option>
          <option value="maya_demo">Maya</option>
          <option value="bank_transfer_demo">Bank Transfer</option>
        </select>
        <p class="checkout-field-note" id="checkoutPaymentNote">Payment will be collected when your order is delivered.</p>

        <div class="checkout-address-group">
          <label id="checkoutAddressLabel" for="checkoutAddress">Delivery address</label>
          <textarea id="checkoutAddress" class="checkout-input"
            rows="3" placeholder="Enter your complete delivery address"
            autocomplete="street-address"></textarea>
        </div>

        <label for="checkoutNotes">Order notes <span>(optional)</span></label>
        <textarea id="checkoutNotes" class="checkout-input checkout-notes"
          rows="2" placeholder="Any instructions for your order?"></textarea>
      </div>

      <p id="checkoutMessage" class="checkout-message" role="alert"
        aria-live="polite"></p>

      <div class="checkout-actions">
        <button type="button" id="cancelCheckout" class="checkout-back-button">
          Back to cart
        </button>
        <button type="button" class="cart-action-button checkout-place-button"
          id="placeCustomerOrder">
          Place order <span aria-hidden="true">→</span>
        </button>
      </div>
      <p class="checkout-footnote">Your order will be submitted securely for processing.</p>
    </section>
  `;

  document.body.appendChild(modal);

  document.getElementById("cancelCheckout")
    .addEventListener("click", closeCheckout);

  document.getElementById("closeCheckout")
    .addEventListener("click", closeCheckout);

  document.getElementById("placeCustomerOrder")
    .addEventListener("click", submitCustomerOrder);

  document.getElementById("checkoutFulfillment")
    .addEventListener("change", updateCheckoutFields);
  document.getElementById("checkoutPayment")
    .addEventListener("change", updateCheckoutFields);

  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeCheckout();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("open")) {
      closeCheckout();
    }
  });
}

function getCartTotal() {
  let total = 0;

  customerCart.forEach(({ product, quantity }) => {
    total += Number(product.price) * quantity;
  });

  return total;
}

function addToCart(productId) {
  const product = availableProducts.find(
    item => item.id === productId
  );

  if (!product) return;

  const existing = customerCart.get(productId);
  const quantity = existing ? existing.quantity : 0;

  if (quantity >= Number(product.stock_quantity)) {
    alert("You cannot add more than the available stock.");
    return;
  }

  customerCart.set(productId, {
    product,
    quantity: quantity + 1
  });

  saveCustomerCart();
  renderCart();
}

function changeCartQuantity(productId, change) {
  const item = customerCart.get(productId);
  if (!item) return;

  const newQuantity = item.quantity + change;

  if (newQuantity <= 0) {
    customerCart.delete(productId);
  } else if (newQuantity > Number(item.product.stock_quantity)) {
    alert("Requested quantity exceeds available stock.");
    return;
  } else {
    item.quantity = newQuantity;
  }

  saveCustomerCart();
  renderCart();
}

function removeFromCart(productId) {
  customerCart.delete(productId);
  saveCustomerCart();
  renderCart();
}

function renderCart() {
  const panel = document.getElementById("customerCartPanel");
  if (!panel) return;

  const count = Array.from(customerCart.values())
    .reduce((sum, item) => sum + item.quantity, 0);

  const cartHeading = document.getElementById("customerCartCount");
  if (cartHeading) {
    cartHeading.textContent = `${count} ${count === 1 ? "item" : "items"}`;
  }

  const totalElement = document.getElementById("customerCartTotal");
  if (totalElement) totalElement.textContent = formatMoney(getCartTotal());

  const container = document.getElementById("customerCartItems");
  const checkoutButton = document.getElementById("customerCheckoutButton");
  if (!container || !checkoutButton) return;
  checkoutButton.textContent = currentCustomer ? "Continue to checkout" : "Log in to checkout";
  const cartNotice = document.getElementById("customerCartNotice");
  if (cartNotice) cartNotice.textContent = currentCustomer
    ? "✓ Secure order processing"
    : "Your cart is saved in this browser. Sign in to place your order.";

  container.replaceChildren();

  if (customerCart.size === 0) {
    const empty = document.createElement("div");
    empty.className = "shop-cart-empty";

    const emptyIcon = document.createElement("span");
    emptyIcon.className = "shop-cart-empty-icon";
    emptyIcon.setAttribute("aria-hidden", "true");
    emptyIcon.textContent = "🛒";

    const emptyTitle = document.createElement("strong");
    emptyTitle.textContent = "Your cart is empty";

    const emptyMessage = document.createElement("p");
    emptyMessage.textContent = "Browse farm supplies and add the items you need.";

    const browseButton = document.createElement("button");
    browseButton.type = "button";
    browseButton.className = "shop-cart-browse";
    browseButton.textContent = "Browse products";
    browseButton.addEventListener("click", () => {
      document.getElementById("customerProducts")?.scrollIntoView({ behavior: "smooth" });
    });

    empty.append(emptyIcon, emptyTitle, emptyMessage, browseButton);
    container.appendChild(empty);
    checkoutButton.disabled = true;
    return;
  }

  checkoutButton.disabled = false;

  customerCart.forEach(({ product, quantity }) => {
    const line = document.createElement("article");
    line.className = "shop-cart-line";

    const top = document.createElement("div");
    top.className = "shop-cart-line-top";

    const thumb = document.createElement("div");
    thumb.className = "shop-cart-thumb";

    if (product.image_url) {
      const image = document.createElement("img");
      image.src = product.image_url;
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", () => {
        image.remove();
        thumb.classList.add("shop-cart-thumb-fallback");
      }, { once: true });
      thumb.appendChild(image);
    } else {
      thumb.classList.add("shop-cart-thumb-fallback");
      thumb.textContent = "🌱";
    }

    const details = document.createElement("div");
    details.className = "shop-cart-line-details";

    const name = document.createElement("h3");
    name.textContent = product.product_name;

    const unitPrice = document.createElement("p");
    unitPrice.textContent = `${formatMoney(product.price)} each`;

    details.append(name, unitPrice);

    const lineTotal = document.createElement("strong");
    lineTotal.className = "shop-cart-line-total";
    lineTotal.textContent = formatMoney(Number(product.price) * quantity);

    top.append(thumb, details, lineTotal);

    const bottom = document.createElement("div");
    bottom.className = "shop-cart-line-bottom";

    const quantityLabel = document.createElement("span");
    quantityLabel.className = "shop-cart-quantity-label";
    quantityLabel.textContent = "Quantity";

    const controls = document.createElement("div");
    controls.className = "shop-cart-quantity-controls";

    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "cart-qty-button";
    minus.textContent = "−";
    minus.setAttribute("aria-label", `Decrease ${product.product_name} quantity`);
    minus.addEventListener("click", () => changeCartQuantity(product.id, -1));

    const qty = document.createElement("span");
    qty.className = "shop-cart-quantity";
    qty.textContent = String(quantity);
    qty.setAttribute("aria-label", `Quantity ${quantity}`);

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "cart-qty-button";
    plus.textContent = "+";
    plus.disabled = quantity >= Number(product.stock_quantity);
    plus.setAttribute("aria-label", `Increase ${product.product_name} quantity`);
    plus.addEventListener("click", () => changeCartQuantity(product.id, 1));

    controls.append(minus, qty, plus);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "shop-cart-remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => removeFromCart(product.id));

    bottom.append(quantityLabel, controls, remove);
    line.append(top, bottom);
    container.appendChild(line);
  });
}

// ==========================================
// CHECKOUT
// ==========================================

function renderCheckoutSummary() {
  const summary = document.getElementById("checkoutSummary");
  const countElement = document.getElementById("checkoutItemCount");
  const totalElement = document.getElementById("checkoutTotal");
  if (!summary || !countElement || !totalElement) return;

  summary.replaceChildren();

  let itemCount = 0;
  customerCart.forEach(({ product, quantity }) => {
    itemCount += quantity;

    const row = document.createElement("div");
    row.className = "checkout-summary-row";

    const itemName = document.createElement("span");
    itemName.textContent = `${product.product_name} × ${quantity}`;

    const itemTotal = document.createElement("strong");
    itemTotal.textContent = formatMoney(Number(product.price) * quantity);

    row.append(itemName, itemTotal);
    summary.appendChild(row);
  });

  countElement.textContent = `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
  totalElement.textContent = formatMoney(getCartTotal());
}

function openCheckout() {
  if (customerCart.size === 0) return;
  if (!currentCustomer) {
    showLogin();
    setAuthMode("login");
    showMessage("Please sign in or create a customer account to complete your purchase. Your cart has been saved.");
    return;
  }

  renderCheckoutSummary();
  document.getElementById("checkoutMessage").textContent = "";
  document.getElementById("checkoutFulfillment").value = "delivery";
  document.getElementById("checkoutPayment").value = "cash_on_delivery";
  document.getElementById("checkoutAddress").value =
    currentCustomer?.delivery_address || "";
  document.getElementById("checkoutNotes").value = "";

  updateCheckoutFields();

  const modal = document.getElementById("customerCheckoutModal");
  modal.classList.add("open");
  modal.querySelector(".checkout-box")?.focus();
}

function closeCheckout() {
  document.getElementById("customerCheckoutModal")
    .classList.remove("open");
  document.getElementById("customerCheckoutButton")?.focus();
}

function updateCheckoutFields() {
  const fulfillment = document.getElementById("checkoutFulfillment").value;
  const address = document.getElementById("checkoutAddress");
  const label = document.getElementById("checkoutAddressLabel");
  const payment = document.getElementById("checkoutPayment");
  const addressGroup = document.querySelector(".checkout-address-group");
  const paymentNote = document.getElementById("checkoutPaymentNote");
  if (fulfillment === "pickup") {
    if (addressGroup) addressGroup.style.display = "none";
    label.style.display = "none"; address.style.display = "none"; address.required = false;
    if (payment.value === "cash_on_delivery") payment.value = "pay_upon_pickup";
  } else {
    if (addressGroup) addressGroup.style.display = "block";
    label.style.display = "block"; address.style.display = "block"; address.required = true;
    if (payment.value === "pay_upon_pickup") payment.value = "cash_on_delivery";
  }
  Array.from(payment.options).forEach(option => {
    option.disabled = (option.value === "cash_on_delivery" && fulfillment !== "delivery") || (option.value === "pay_upon_pickup" && fulfillment !== "pickup");
  });
  const notes = {
    cash_on_delivery: "Payment will be collected when your order is delivered.",
    pay_upon_pickup: "Payment will be collected when you pick up your order.",
    gcash_demo: "Demo only. No money will be transferred. An administrator will record this payment as Paid or Failed.",
    maya_demo: "Demo only. No money will be transferred. An administrator will record this payment as Paid or Failed.",
    bank_transfer_demo: "Demo only. No money will be transferred. An administrator will record this payment as Paid or Failed."
  };
  if (paymentNote) paymentNote.textContent = notes[payment.value] || "Choose how you want to pay.";
}

async function submitCustomerOrder() {
  if (customerCart.size === 0) return;
  if (!currentCustomer) {
    closeCheckout();
    showLogin();
    setAuthMode("login");
    showMessage("Please sign in or create a customer account to place your order. Your cart has been saved.");
    return;
  }

  const button = document.getElementById("placeCustomerOrder");
  const message = document.getElementById("checkoutMessage");

  const fulfillment =
    document.getElementById("checkoutFulfillment").value;

  const address =
    document.getElementById("checkoutAddress").value.trim();

  const notes =
    document.getElementById("checkoutNotes").value.trim();

  const paymentMethod = document.getElementById("checkoutPayment").value;

  if (fulfillment === "delivery" && !address) {
    message.textContent = "Please enter your delivery address.";
    return;
  }

  const items = Array.from(customerCart.values()).map(
    ({ product, quantity }) => ({
      product_id: product.id,
      quantity
    })
  );

  button.disabled = true;
  button.textContent = "Placing Order...";

  try {
    const { data, error } = await supabase.rpc(
      "place_customer_order",
      {
        p_items: items,
        p_fulfillment_method: fulfillment,
        p_payment_method: paymentMethod,
        p_delivery_address:
          fulfillment === "delivery" ? address : null,
        p_customer_notes: notes || null
      }
    );

    if (error) throw error;

    customerCart.clear();
    saveCustomerCart();
    renderCart();
    closeCheckout();

    let paymentInfo = null;
    try {
      const { data: savedPayment } = await supabase.from("customer_orders")
        .select("order_number, payment_reference, payment_status").eq("id", data).maybeSingle();
      paymentInfo = savedPayment;
    } catch (lookupError) {
      console.warn("Order was placed, but payment details could not be reloaded:", lookupError);
    }
    const orderReference = paymentInfo?.order_number || (typeof data === "string" ? data : JSON.stringify(data));
    const paymentReference = paymentInfo?.payment_reference;
    const paymentStatus = paymentInfo?.payment_status === "pending" ? "Pending" : "Unpaid";
    alert("Your order was successfully placed. Order: " + orderReference +
      (paymentReference ? "\nPayment reference: " + paymentReference : "") +
      "\nPayment status: " + paymentStatus +
      (paymentReference ? "\nDemo only — no money was transferred." : ""));

   await loadCustomerProducts();
await loadCustomerOrderHistory();

  } catch (error) {
    console.error("Order placement error:", error);
    message.textContent = error.message ||
      "Unable to place your order. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Place Order";
  }
}

// ==========================================
// CHECK EXISTING SESSION
// ==========================================

async function checkSession() {
  // The public storefront is always the first page, even when this browser
  // has a saved administrator, staff, or customer session. Signing in is an
  // intentional action from the storefront's Log in / Sign up control.
  if (passwordRecoveryPending) {
    document.body.dataset.authLoading = "false";
    showPasswordRecovery();
    return;
  }

  showGuestShop();
  document.body.dataset.authLoading = "false";
}

// ==========================================
// LOGOUT
// ==========================================

const signOutDialog = document.getElementById("signOutDialog");
const signOutCancel = document.getElementById("signOutCancel");
const signOutConfirm = document.getElementById("signOutConfirm");
let pendingSignOutAction = null;
let signOutReturnFocus = null;

function closeSignOutConfirmation() {
  if (!signOutDialog || signOutDialog.hidden) return;
  signOutDialog.hidden = true;
  document.body.classList.remove("signout-dialog-open");
  pendingSignOutAction = null;
  if (signOutReturnFocus && document.contains(signOutReturnFocus)) signOutReturnFocus.focus();
}

window.requestSignOutConfirmation = function (action, trigger) {
  if (!signOutDialog) {
    if (window.confirm("Are you sure you want to sign out?")) action();
    return;
  }
  pendingSignOutAction = action;
  signOutReturnFocus = trigger || document.activeElement;
  signOutDialog.hidden = false;
  document.body.classList.add("signout-dialog-open");
  signOutCancel?.focus();
};

signOutCancel?.addEventListener("click", closeSignOutConfirmation);
signOutDialog?.addEventListener("click", event => {
  if (event.target === signOutDialog) closeSignOutConfirmation();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && signOutDialog && !signOutDialog.hidden) {
    event.preventDefault();
    closeSignOutConfirmation();
  }
});
signOutConfirm?.addEventListener("click", async () => {
  if (!pendingSignOutAction) return;
  const action = pendingSignOutAction;
  signOutConfirm.disabled = true;
  signOutCancel.disabled = true;
  signOutConfirm.textContent = "Signing out...";
  let completed = false;
  try {
    completed = (await action()) !== false;
  } catch (error) {
    completed = false;
  } finally {
    signOutConfirm.disabled = false;
    signOutCancel.disabled = false;
    signOutConfirm.textContent = "Yes, sign out";
    if (completed) closeSignOutConfirmation();
  }
});

async function signOutUser(button) {
  window.requestSignOutConfirmation(async () => {
    button.disabled = true;
    const { error } = await supabase.auth.signOut();
    button.disabled = false;
    if (error) {
      showMessage(error.message);
      return false;
    }
    customerCart.clear();
    currentCustomer = null;
    return true;
  }, button);
}

const adminProfileMenu = document.getElementById("adminProfileMenu");
const adminProfileTrigger = document.getElementById("adminProfileTrigger");
const adminProfileDropdown = document.getElementById("adminProfileDropdown");
const signOutButton = document.getElementById("signOutButton");

function setAdminProfileMenuOpen(open, restoreFocus = false) {
  if (!adminProfileMenu || !adminProfileTrigger || !adminProfileDropdown) return;
  adminProfileDropdown.hidden = !open;
  adminProfileTrigger.setAttribute("aria-expanded", String(open));
  if (open && signOutButton) signOutButton.focus();
  if (!open && restoreFocus) adminProfileTrigger.focus();
}

if (adminProfileMenu && adminProfileTrigger && adminProfileDropdown) {
  adminProfileTrigger.addEventListener("click", () => {
    setAdminProfileMenuOpen(adminProfileDropdown.hidden);
  });

  adminProfileTrigger.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setAdminProfileMenuOpen(true);
    } else if (event.key === "Escape" && !adminProfileDropdown.hidden) {
      event.preventDefault();
      setAdminProfileMenuOpen(false, true);
    }
  });

  adminProfileDropdown.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      setAdminProfileMenuOpen(false, true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp" ||
               event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (signOutButton) signOutButton.focus();
    }
  });

  adminProfileMenu.addEventListener("focusout", event => {
    if (!adminProfileMenu.contains(event.relatedTarget)) {
      setAdminProfileMenuOpen(false);
    }
  });

  document.addEventListener("pointerdown", event => {
    if (!adminProfileMenu.contains(event.target)) setAdminProfileMenuOpen(false);
  });
}

if (signOutButton) {
  signOutButton.addEventListener("click", () => {
    setAdminProfileMenuOpen(false);
    signOutUser(signOutButton);
  });
}

if (customerSignOut) {
  customerSignOut.addEventListener("click", () => {
    signOutUser(customerSignOut);
  });
}

document.getElementById("customerGuestSignIn")?.addEventListener("click", () => {
  showLogin();
  setAuthMode("login");
  showMessage("Sign in or create an account to continue. Your guest cart will be kept.");
});
document.getElementById("guestContinueBrowsing")?.addEventListener("click", () => {
  showGuestShop();
});

const customerMobileMenu = document.getElementById("customerMobileMenu");
const customerMobileMenuClose = document.getElementById("customerMobileMenuClose");
const setCustomerMobileMenuOpen = open => {
  customerScreen?.classList.toggle("customer-menu-open", open);
  document.body.classList.toggle("customer-menu-open", open);
  customerMobileMenu?.setAttribute("aria-expanded", String(open));
  customerMobileMenu?.setAttribute("aria-label", open ? "Close customer menu" : "Open customer menu");
  if (customerMobileMenu) customerMobileMenu.textContent = open ? "×" : "☰";
};
if (customerMobileMenu) {
  customerMobileMenu.addEventListener("click", () => {
    setCustomerMobileMenuOpen(!customerScreen.classList.contains("customer-menu-open"));
  });
  customerMobileMenuClose?.addEventListener("click", () => setCustomerMobileMenuOpen(false));
  customerScreen?.addEventListener("click", event => {
    if (event.target.closest(".shop-nav a, .shop-account-nav a, .shop-category-nav button")) {
      setCustomerMobileMenuOpen(false);
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && customerScreen?.classList.contains("customer-menu-open")) {
      setCustomerMobileMenuOpen(false);
    }
  });
}

const adminMobileSignOut = document.getElementById("adminMobileSignOut");
adminMobileSignOut?.addEventListener("click", () => signOutUser(adminMobileSignOut));

// ==========================================
// MONITOR AUTHENTICATION CHANGES
// ==========================================

supabase.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    showPasswordRecovery();
    return;
  }

  if (event === "SIGNED_OUT") {
    customerCart.clear();
    currentCustomer = null;
    showGuestShop();
  }
});

// ==========================================
// FORGOT PASSWORD
// ==========================================

passwordRecoveryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const newPassword = recoveryNewPassword.value;
  const confirmPassword = recoveryConfirmPassword.value;

  if (newPassword.length < 8) {
    recoveryMessage.textContent = "Use at least 8 characters for your new password.";
    recoveryNewPassword.focus();
    return;
  }
  if (newPassword !== confirmPassword) {
    recoveryMessage.textContent = "The passwords do not match. Please try again.";
    recoveryConfirmPassword.focus();
    return;
  }

  recoverySubmit.disabled = true;
  recoverySubmit.textContent = "Updating password...";
  recoveryMessage.textContent = "Updating your password securely...";
  recoveryMessage.classList.remove("success");

  try {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;

    passwordRecoveryPending = false;
    await supabase.auth.signOut();
    passwordRecoveryForm.reset();
    showLogin();
    loginForm.reset();
    setAuthMode("login");
    showMessage("Your password has been updated. Please sign in with your new password.", true);
  } catch (error) {
    recoveryMessage.textContent = error.message || "Unable to update your password. Please request a new reset link and try again.";
  } finally {
    recoverySubmit.disabled = false;
    recoverySubmit.textContent = "Update password";
  }
});

forgotPassword.addEventListener("click", async () => {
  const email = loginEmail.value.trim();

  if (!email) {
    showMessage("Please enter your email address first.");
    loginEmail.focus();
    return;
  }

  const recoveryRedirect = new URL(window.location.origin);
  recoveryRedirect.searchParams.set("password-recovery", "1");

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: recoveryRedirect.toString()
  });

  if (error) {
    showMessage(error.message);
  } else {
    showMessage(
      "Password reset instructions sent to your email.",
      true
    );
  }
});

// ==========================================
// START AUTHENTICATION
// ==========================================

checkSession();

import { supabase } from "./supabase-config.js";

const STAFF_ORG_ID = "4e762e56-2d6c-468d-a50b-6c009e700064";
const staffRoot = document.getElementById("staffScreen");
const staffContent = document.getElementById("staffContent");
const staffTitle = document.getElementById("staffPageTitle");
const staffSidebar = document.getElementById("staffSidebar");
let staffUser = null;
let staffProfile = null;
let staffPage = "dashboard";
let staffThreshold = 10;
let staffProducts = [];
let staffCustomers = [];
let staffOrders = [];
let staffSelectedOrderId = null;
let staffBasket = new Map();
let staffSaleKey = newSaleKey();
let staffSaleBusy = false;

function staffEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, function (char) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
  });
}
function staffMoney(value) {
  return "₱" + Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function staffDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}
function staffInitials(name) {
  const parts = String(name || "Staff").trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || "S").slice(0, 2)).toUpperCase();
}
function newSaleKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  throw new Error("A secure browser context is required to complete a POS sale.");
}
function staffStatusLabel(status) {
  return ({
    pending: "Pending", approved: "Approved", processing: "Processing",
    ready_for_pickup: "Ready for Pickup", out_for_delivery: "Out for Delivery",
    completed: "Completed", rejected: "Rejected", cancelled: "Cancelled",
    paid: "Paid", unpaid: "Unpaid"
  })[status] || String(status || "—");
}
function staffStatusClass(status) {
  return String(status || "").replace(/[^a-z_]/g, "");
}
function staffNotice(message, type) {
  const box = document.getElementById("staffNotice");
  if (!box) return;
  box.textContent = message;
  box.className = "staff-notice" + (type ? " " + type : "");
  box.hidden = false;
}
function setStaffPage(page) {
  staffPage = page;
  const titles = { dashboard: "Staff Dashboard", pos: "Sales / POS", orders: "Customer Orders", inventory: "Inventory", customers: "Customers" };
  staffTitle.textContent = titles[page] || "Staff Dashboard";
  staffRoot.querySelectorAll("[data-staff-page]").forEach(function (button) {
    button.classList.toggle("active", button.dataset.staffPage === page);
  });
  staffSidebar.classList.remove("open");
  if (page === "dashboard") renderStaffDashboard();
  else if (page === "pos") renderStaffPOS();
  else if (page === "orders") renderStaffOrders();
  else if (page === "inventory") renderStaffInventory();
  else if (page === "customers") renderStaffCustomers();
}
async function loadStaffProducts() {
  const result = await supabase.from("products")
    .select("id,product_code,product_name,category,price,stock_quantity,unit")
    .eq("organization_id", STAFF_ORG_ID).eq("is_active", true)
    .order("product_name", { ascending: true });
  if (result.error) throw result.error;
  staffProducts = result.data || [];
  return staffProducts;
}
async function loadStaffCustomers() {
  const result = await supabase.from("staff_customer_directory")
    .select("id,organization_id,customer_type,full_name,business_name,status,auth_user_id")
    .eq("organization_id", STAFF_ORG_ID).eq("status", "active")
    .order("full_name", { ascending: true });
  if (result.error) throw result.error;
  staffCustomers = result.data || [];
  return staffCustomers;
}
async function loadStaffOrders() {
  const result = await supabase.from("customer_orders")
    .select("id,order_number,customer_id,fulfillment_method,delivery_address,total_amount,order_status,payment_status,created_at")
    .eq("organization_id", STAFF_ORG_ID)
    .order("created_at", { ascending: false }).limit(200);
  if (result.error) throw result.error;
  staffOrders = result.data || [];
  return staffOrders;
}
async function loadStaffThreshold() {
  const result = await supabase.from("organization_inventory_settings")
    .select("low_stock_threshold").eq("organization_id", STAFF_ORG_ID).maybeSingle();
  if (result.error) throw result.error;
  staffThreshold = Number(result.data?.low_stock_threshold ?? 10);
  return staffThreshold;
}
function staffCustomerName(userId) {
  const row = staffCustomers.find(function (customer) { return customer.auth_user_id === userId; });
  return row ? (row.business_name || row.full_name || "Customer") : "Registered customer";
}
function staffStockStatus(product) {
  const qty = Number(product.stock_quantity || 0);
  if (qty <= 0) return "out";
  if (qty <= staffThreshold) return "low";
  return "in";
}
async function renderStaffDashboard() {
  staffContent.innerHTML = "<div class='staff-loading'>Loading your daily overview...</div>";
  try {
    const results = await Promise.all([
      loadStaffProducts(), loadStaffOrders(), loadStaffCustomers(), loadStaffThreshold(),
      supabase.from("pos_sales").select("id,sale_number,total_amount,created_at")
        .eq("organization_id", STAFF_ORG_ID).order("created_at", { ascending: false }).limit(100)
    ]);
    if (results[4].error) throw results[4].error;
    const sales = results[4].data || [];
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
    const todaySales = sales.filter(function (sale) {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(sale.created_at)) === today;
    });
    const todayTotal = todaySales.reduce(function (sum, sale) { return sum + Number(sale.total_amount || 0); }, 0);
    const openOrders = staffOrders.filter(function (order) { return ["pending", "approved", "processing", "ready_for_pickup", "out_for_delivery"].includes(order.order_status); }).length;
    const low = staffProducts.filter(function (product) { return staffStockStatus(product) === "low"; }).length;
    const out = staffProducts.filter(function (product) { return staffStockStatus(product) === "out"; }).length;
    const recent = staffOrders.slice(0, 5).map(function (order) {
      return "<tr><td>" + staffEscape(order.order_number) + "</td><td>" + staffEscape(staffCustomerName(order.customer_id)) + "</td><td>" + staffEscape(staffStatusLabel(order.order_status)) + "</td><td>" + staffEscape(staffMoney(order.total_amount)) + "</td></tr>";
    }).join("");
    staffContent.innerHTML =
      "<div class='staff-welcome'><div><span class='staff-kicker'>DAILY OPERATIONS</span><h2>Welcome, " + staffEscape(staffProfile?.full_name || "Staff") + "</h2><p>Here is the latest activity for Farm Supplies &amp; Equipment.</p></div><button type='button' class='staff-button secondary' data-staff-action='refresh-dashboard'>↻ Refresh</button></div>" +
      "<div id='staffNotice' class='staff-notice' role='status' hidden></div>" +
      "<section class='staff-stat-grid'>" +
        "<article class='staff-stat-card'><span>Today's POS Sales</span><strong>" + todaySales.length + "</strong><small>" + staffEscape(staffMoney(todayTotal)) + " total</small></article>" +
        "<article class='staff-stat-card'><span>Open Customer Orders</span><strong>" + openOrders + "</strong><small>Orders requiring attention</small></article>" +
        "<article class='staff-stat-card'><span>Low Stock</span><strong>" + low + "</strong><small>At or below " + staffThreshold + " units</small></article>" +
        "<article class='staff-stat-card'><span>Out of Stock</span><strong>" + out + "</strong><small>Active products with zero stock</small></article>" +
      "</section>" +
      "<section class='staff-panel'><div class='staff-panel-heading'><div><h3>Recent Customer Orders</h3><p>Latest Organization A orders</p></div><button type='button' class='staff-button secondary' data-staff-page='orders'>View Orders</button></div>" +
      "<div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Total</th></tr></thead><tbody>" + (recent || "<tr><td colspan='4'>No customer orders found.</td></tr>") + "</tbody></table></div></section>" +
      "<section class='staff-quick-actions'><button type='button' class='staff-quick-card' data-staff-page='pos'><b>Open Sales / POS</b><span>Process an in-store customer sale</span></button><button type='button' class='staff-quick-card' data-staff-page='inventory'><b>Check Inventory</b><span>View current stock and alerts</span></button><button type='button' class='staff-quick-card' data-staff-page='orders'><b>Process Orders</b><span>Review and update customer orders</span></button></section>";
  } catch (error) {
    staffContent.innerHTML = "<div class='staff-error'><h2>Unable to load Staff Dashboard</h2><p>" + staffEscape(error.message || "Please try again.") + "</p><button type='button' class='staff-button' data-staff-action='refresh-dashboard'>Try Again</button></div>";
  }
}
async function renderStaffPOS() {
  staffContent.innerHTML = "<div class='staff-loading'>Loading POS products and customers...</div>";
  try {
    await Promise.all([loadStaffProducts(), loadStaffCustomers()]);
    const available = staffProducts.filter(function (product) { return Number(product.stock_quantity) > 0; });
    staffContent.innerHTML =
      "<div class='staff-page-intro'><div><span class='staff-kicker'>IN-STORE CHECKOUT</span><h2>Sales / POS</h2><p>Complete a sale using current product prices and available stock.</p></div></div>" +
      "<div id='staffNotice' class='staff-notice' role='status' hidden></div>" +
      "<div class='staff-pos-layout'><section class='staff-panel'><div class='staff-panel-heading'><div><h3>Add Products</h3><p>Select an active product and quantity</p></div></div>" +
      "<label class='staff-field'><span>Product</span><select id='staffPosProduct'><option value=''>Choose a product</option>" + available.map(function (product) {
        return "<option value='" + staffEscape(product.id) + "'>" + staffEscape(product.product_code + " — " + product.product_name + " · " + staffMoney(product.price) + " · Stock " + product.stock_quantity) + "</option>";
      }).join("") + "</select></label>" +
      "<label class='staff-field'><span>Quantity</span><input id='staffPosQuantity' type='number' min='1' step='1' value='1'></label>" +
      "<button type='button' class='staff-button' data-staff-action='add-pos-item'>Add to Sale</button></section>" +
      "<section class='staff-panel'><div class='staff-panel-heading'><div><h3>Current Sale</h3><p>Review items before completing checkout</p></div></div>" +
      "<div id='staffPosBasket'>" + staffBasketMarkup() + "</div>" +
      "<label class='staff-field'><span>Customer (optional)</span><select id='staffPosCustomer'><option value=''>Walk-in Customer</option>" + staffCustomers.map(function (customer) {
        return "<option value='" + staffEscape(customer.id) + "'>" + staffEscape(customer.business_name || customer.full_name) + "</option>";
      }).join("") + "</select></label>" +
      "<label class='staff-field'><span>Payment Method</span><select id='staffPosPayment'><option value='cash'>Cash</option><option value='gcash'>GCash</option><option value='bank_transfer'>Bank Transfer</option></select></label>" +
      "<div class='staff-pos-total'><span>Sale Total</span><strong id='staffPosTotal'>" + staffEscape(staffMoney(staffBasketTotal())) + "</strong></div>" +
      "<button type='button' class='staff-button' id='staffCompleteSale' data-staff-action='complete-pos' " + (staffBasket.size ? "" : "disabled") + ">Complete Sale</button>" +
      "<p class='staff-small-note'>Prices and stock are rechecked by the database during checkout. POS records are not official receipts.</p></section></div>";
    document.getElementById("staffPosCustomer").addEventListener("change", function () { staffSaleKey = newSaleKey(); });
    document.getElementById("staffPosPayment").addEventListener("change", function () { staffSaleKey = newSaleKey(); });
  } catch (error) {
    staffContent.innerHTML = "<div class='staff-error'><h2>Unable to open POS</h2><p>" + staffEscape(error.message || "Please try again.") + "</p><button type='button' class='staff-button' data-staff-page='pos'>Try Again</button></div>";
  }
}
function staffBasketTotal() {
  return Array.from(staffBasket.values()).reduce(function (sum, line) { return sum + Number(line.product.price || 0) * Number(line.quantity || 0); }, 0);
}
function staffBasketMarkup() {
  if (!staffBasket.size) return "<p class='staff-empty'>No products added yet.</p>";
  return "<div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>Product</th><th>Qty</th><th>Subtotal</th><th></th></tr></thead><tbody>" +
    Array.from(staffBasket.values()).map(function (line) {
      return "<tr><td>" + staffEscape(line.product.product_name) + "<small>" + staffEscape(staffMoney(line.product.price)) + " each</small></td><td>" + line.quantity + "</td><td>" + staffEscape(staffMoney(line.product.price * line.quantity)) + "</td><td><button type='button' class='staff-link-button' data-staff-remove='" + staffEscape(line.product.id) + "'>Remove</button></td></tr>";
    }).join("") + "</tbody></table></div>";
}
function refreshStaffBasket() {
  const basket = document.getElementById("staffPosBasket");
  const total = document.getElementById("staffPosTotal");
  const complete = document.getElementById("staffCompleteSale");
  if (basket) basket.innerHTML = staffBasketMarkup();
  if (total) total.textContent = staffMoney(staffBasketTotal());
  if (complete) complete.disabled = !staffBasket.size || staffSaleBusy;
}
async function addStaffPOSItem() {
  const select = document.getElementById("staffPosProduct");
  const quantityInput = document.getElementById("staffPosQuantity");
  const product = staffProducts.find(function (row) { return row.id === select?.value; });
  const quantity = Number(quantityInput?.value);
  if (!product) return staffNotice("Choose a product first.", "error");
  if (!Number.isInteger(quantity) || quantity < 1) return staffNotice("Quantity must be a whole number greater than zero.", "error");
  const existing = staffBasket.get(product.id)?.quantity || 0;
  if (existing + quantity > Number(product.stock_quantity)) return staffNotice("Requested quantity exceeds available stock (" + product.stock_quantity + ").", "error");
  staffBasket.set(product.id, { product: product, quantity: existing + quantity });
  staffSaleKey = newSaleKey();
  refreshStaffBasket();
  staffNotice("Product added to the sale.", "success");
}
async function completeStaffPOS() {
  if (staffSaleBusy || !staffBasket.size) return;
  const button = document.getElementById("staffCompleteSale");
  const customer = document.getElementById("staffPosCustomer");
  const payment = document.getElementById("staffPosPayment");
  staffSaleBusy = true;
  if (button) { button.disabled = true; button.textContent = "Saving Sale..."; }
  try {
    const result = await supabase.rpc("create_admin_pos_sale", {
      p_organization_id: STAFF_ORG_ID,
      p_customer_id: customer?.value || null,
      p_payment_method: payment?.value || "cash",
      p_idempotency_key: staffSaleKey,
      p_items: Array.from(staffBasket.values()).map(function (line) { return { product_id: line.product.id, quantity: Number(line.quantity) }; })
    });
    if (result.error) throw result.error;
    if (!result.data?.sale_number) throw new Error("The database did not confirm the sale number. Refresh before retrying.");
    const saleNumber = result.data.sale_number;
    staffBasket.clear();
    staffSaleKey = newSaleKey();
    await renderStaffPOS();
    staffNotice("Sale " + saleNumber + " saved successfully.", "success");
  } catch (error) {
    staffNotice(error.message || "The sale could not be confirmed. Your basket is kept so you can retry safely.", "error");
  } finally {
    staffSaleBusy = false;
    const current = document.getElementById("staffCompleteSale");
    if (current) { current.disabled = !staffBasket.size; current.textContent = "Complete Sale"; }
  }
}
async function renderStaffOrders() {
  staffContent.innerHTML = "<div class='staff-loading'>Loading customer orders...</div>";
  try {
    await Promise.all([loadStaffOrders(), loadStaffCustomers()]);
    const rows = staffOrders.map(function (order) {
      return "<tr><td><b>" + staffEscape(order.order_number) + "</b><small>" + staffEscape(staffDate(order.created_at)) + "</small></td><td>" + staffEscape(staffCustomerName(order.customer_id)) + "</td><td>" + staffEscape(order.fulfillment_method === "delivery" ? "Delivery" : "Pickup") + "</td><td>" + staffEscape(staffStatusLabel(order.order_status)) + "</td><td>" + staffEscape(staffMoney(order.total_amount)) + "</td><td><button type='button' class='staff-button secondary small' data-staff-order='" + staffEscape(order.id) + "'>View / Update</button></td></tr>";
    }).join("");
    staffContent.innerHTML =
      "<div class='staff-page-intro'><div><span class='staff-kicker'>ORDER PROCESSING</span><h2>Customer Orders</h2><p>View Organization A orders and update only the next permitted processing step.</p></div><button type='button' class='staff-button secondary' data-staff-action='refresh-orders'>↻ Refresh</button></div>" +
      "<div id='staffNotice' class='staff-notice' role='status' hidden></div>" +
      "<section class='staff-panel'><div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>Order</th><th>Customer</th><th>Fulfillment</th><th>Status</th><th>Total</th><th>Action</th></tr></thead><tbody>" + (rows || "<tr><td colspan='6'>No customer orders found.</td></tr>") + "</tbody></table></div></section>" +
      "<section class='staff-panel' id='staffOrderDetails'><p class='staff-empty'>Select an order to view its items and available next step.</p></section>";
    if (staffSelectedOrderId) await showStaffOrderDetails(staffSelectedOrderId);
  } catch (error) {
    staffContent.innerHTML = "<div class='staff-error'><h2>Unable to load Customer Orders</h2><p>" + staffEscape(error.message || "Please try again.") + "</p><button type='button' class='staff-button' data-staff-action='refresh-orders'>Try Again</button></div>";
  }
}
function staffNextStatuses(order) {
  if (order.order_status === "pending") return ["approved"];
  if (order.order_status === "approved") return ["processing"];
  if (order.order_status === "processing") return [order.fulfillment_method === "pickup" ? "ready_for_pickup" : "out_for_delivery"];
  if (order.order_status === "ready_for_pickup" || order.order_status === "out_for_delivery") return ["completed"];
  return [];
}
async function showStaffOrderDetails(orderId) {
  staffSelectedOrderId = orderId;
  const panel = document.getElementById("staffOrderDetails");
  if (!panel) return;
  const order = staffOrders.find(function (row) { return row.id === orderId; });
  if (!order) { panel.innerHTML = "<p class='staff-empty'>Order not found.</p>"; return; }
  panel.innerHTML = "<p class='staff-loading'>Loading order details...</p>";
  const result = await supabase.from("customer_order_items")
    .select("product_name,quantity,unit_price,subtotal").eq("order_id", orderId).order("created_at", { ascending: true });
  if (result.error) { panel.innerHTML = "<p class='staff-error-text'>" + staffEscape(result.error.message) + "</p>"; return; }
  const items = result.data || [];
  const next = staffNextStatuses(order);
  panel.innerHTML =
    "<div class='staff-panel-heading'><div><span class='staff-kicker'>ORDER DETAILS</span><h3>" + staffEscape(order.order_number) + "</h3><p>" + staffEscape(staffCustomerName(order.customer_id)) + " · " + staffEscape(staffDate(order.created_at)) + "</p></div><span class='staff-status " + staffStatusClass(order.order_status) + "'>" + staffEscape(staffStatusLabel(order.order_status)) + "</span></div>" +
    "<div class='staff-order-meta'><div><small>Fulfillment</small><b>" + staffEscape(order.fulfillment_method === "delivery" ? "Delivery" : "Pickup") + "</b></div><div><small>Payment</small><b>" + staffEscape(staffStatusLabel(order.payment_status)) + "</b></div><div><small>Total</small><b>" + staffEscape(staffMoney(order.total_amount)) + "</b></div></div>" +
    (order.fulfillment_method === "delivery" ? "<p class='staff-address'><b>Delivery address:</b> " + staffEscape(order.delivery_address || "No address provided") + "</p>" : "") +
    "<div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>Product</th><th>Quantity</th><th>Unit Price</th><th>Subtotal</th></tr></thead><tbody>" +
    items.map(function (item) { return "<tr><td>" + staffEscape(item.product_name) + "</td><td>" + item.quantity + "</td><td>" + staffEscape(staffMoney(item.unit_price)) + "</td><td>" + staffEscape(staffMoney(item.subtotal)) + "</td></tr>"; }).join("") +
    "</tbody></table></div>" +
    (next.length ? "<div class='staff-order-action'><label class='staff-field'><span>Next status</span><select id='staffNextOrderStatus'>" + next.map(function (status) { return "<option value='" + status + "'>" + staffEscape(staffStatusLabel(status)) + "</option>"; }).join("") + "</select></label><button type='button' class='staff-button' data-staff-action='save-order-status' data-order-id='" + staffEscape(order.id) + "'>Update Order Status</button></div>" : "<p class='staff-small-note'>This order is closed. No further status changes are available to staff.</p>");
}
async function saveStaffOrderStatus(orderId) {
  const select = document.getElementById("staffNextOrderStatus");
  const newStatus = select?.value;
  if (!newStatus) return;
  const button = staffContent.querySelector("[data-staff-action='save-order-status']");
  if (button) { button.disabled = true; button.textContent = "Updating..."; }
  try {
    const result = await supabase.rpc("admin_update_customer_order", {
      p_order_id: orderId, p_order_status: newStatus, p_payment_status: null
    });
    if (result.error) throw result.error;
    await loadStaffOrders();
    await showStaffOrderDetails(orderId);
    staffNotice("Order status updated to " + staffStatusLabel(newStatus) + ".", "success");
  } catch (error) {
    staffNotice(error.message || "Unable to update this order.", "error");
    if (button) { button.disabled = false; button.textContent = "Update Order Status"; }
  }
}
async function renderStaffInventory() {
  staffContent.innerHTML = "<div class='staff-loading'>Loading current stock...</div>";
  try {
    await Promise.all([loadStaffProducts(), loadStaffThreshold()]);
    const rows = staffProducts.map(function (product) {
      const status = staffStockStatus(product);
      const label = status === "out" ? "Out of Stock" : status === "low" ? "Low Stock" : "In Stock";
      return "<tr><td>" + staffEscape(product.product_code) + "</td><td>" + staffEscape(product.product_name) + "</td><td>" + staffEscape(product.category || "—") + "</td><td>" + Number(product.stock_quantity || 0).toLocaleString("en-PH") + " " + staffEscape(product.unit || "unit") + "</td><td><span class='staff-status " + status + "'>" + label + "</span></td></tr>";
    }).join("");
    staffContent.innerHTML =
      "<div class='staff-page-intro'><div><span class='staff-kicker'>STOCK VISIBILITY</span><h2>Inventory</h2><p>View active product quantities and low-stock alerts. Stock adjustments are handled by an administrator.</p></div><button type='button' class='staff-button secondary' data-staff-action='refresh-inventory'>↻ Refresh</button></div>" +
      "<section class='staff-stat-grid compact'><article class='staff-stat-card'><span>Active Products</span><strong>" + staffProducts.length + "</strong></article><article class='staff-stat-card'><span>Low Stock</span><strong>" + staffProducts.filter(function (p) { return staffStockStatus(p) === "low"; }).length + "</strong><small>Threshold: " + staffThreshold + "</small></article><article class='staff-stat-card'><span>Out of Stock</span><strong>" + staffProducts.filter(function (p) { return staffStockStatus(p) === "out"; }).length + "</strong></article></section>" +
      "<section class='staff-panel'><div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Available Stock</th><th>Status</th></tr></thead><tbody>" + (rows || "<tr><td colspan='5'>No active products found.</td></tr>") + "</tbody></table></div></section>";
  } catch (error) {
    staffContent.innerHTML = "<div class='staff-error'><h2>Unable to load Inventory</h2><p>" + staffEscape(error.message || "Please try again.") + "</p><button type='button' class='staff-button' data-staff-action='refresh-inventory'>Try Again</button></div>";
  }
}
async function renderStaffCustomers() {
  staffContent.innerHTML = "<div class='staff-loading'>Loading limited customer directory...</div>";
  try {
    await loadStaffCustomers();
    const rows = staffCustomers.map(function (customer) {
      return "<tr><td>" + staffEscape(customer.business_name || customer.full_name) + "</td><td>" + staffEscape(customer.customer_type === "business" ? "Business" : "Individual") + "</td><td>" + staffEscape(customer.status) + "</td></tr>";
    }).join("");
    staffContent.innerHTML =
      "<div class='staff-page-intro'><div><span class='staff-kicker'>CUSTOMER REFERENCE</span><h2>Customers</h2><p>Limited customer information for sales and order processing. Contact details and account management are not available in the Staff workspace.</p></div></div>" +
      "<section class='staff-panel'><div class='staff-table-wrap'><table class='staff-table'><thead><tr><th>Customer</th><th>Type</th><th>Status</th></tr></thead><tbody>" + (rows || "<tr><td colspan='3'>No active customers found.</td></tr>") + "</tbody></table></div></section>";
  } catch (error) {
    staffContent.innerHTML = "<div class='staff-error'><h2>Unable to load Customers</h2><p>" + staffEscape(error.message || "Please try again.") + "</p><button type='button' class='staff-button' data-staff-page='customers'>Try Again</button></div>";
  }
}
staffRoot.addEventListener("click", function (event) {
  const pageButton = event.target.closest("[data-staff-page]");
  if (pageButton) { setStaffPage(pageButton.dataset.staffPage); return; }
  const orderButton = event.target.closest("[data-staff-order]");
  if (orderButton) { showStaffOrderDetails(orderButton.dataset.staffOrder); return; }
  const removeButton = event.target.closest("[data-staff-remove]");
  if (removeButton) {
    staffBasket.delete(removeButton.dataset.staffRemove);
    staffSaleKey = newSaleKey();
    refreshStaffBasket();
    return;
  }
  const action = event.target.closest("[data-staff-action]");
  if (!action) return;
  if (action.dataset.staffAction === "refresh-dashboard") renderStaffDashboard();
  else if (action.dataset.staffAction === "refresh-orders") renderStaffOrders();
  else if (action.dataset.staffAction === "refresh-inventory") renderStaffInventory();
  else if (action.dataset.staffAction === "add-pos-item") addStaffPOSItem();
  else if (action.dataset.staffAction === "complete-pos") completeStaffPOS();
  else if (action.dataset.staffAction === "save-order-status") saveStaffOrderStatus(action.dataset.orderId);
});
document.getElementById("staffMenu").addEventListener("click", function () {
  staffSidebar.classList.toggle("open");
});
document.getElementById("staffSignOut").addEventListener("click", async function (event) {
  const button = event.currentTarget;
  button.disabled = true;
  const result = await supabase.auth.signOut();
  button.disabled = false;
  if (result.error) staffNotice(result.error.message || "Unable to sign out.", "error");
});
window.openStaffWorkspace = function (user, profile) {
  staffUser = user;
  staffProfile = profile;
  staffRoot.style.display = "flex";
  document.getElementById("staffUserName").textContent = profile.full_name || user.email || "Staff";
  document.getElementById("staffAvatar").textContent = staffInitials(profile.full_name || user.email);
  staffBasket.clear();
  staffSaleKey = newSaleKey();
  setStaffPage("dashboard");
};

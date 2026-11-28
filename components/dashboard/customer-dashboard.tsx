"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/format";
import { getProductImageUrl, ProductImageView } from "./product-images";
import type {
  Customer,
  CustomerOrder,
  Delivery,
  OrderDetail,
  ProductCategory,
  ProductWithStock,
} from "./types";
import {
  EmptyState,
  Notice,
  SectionHeading,
  StatusBadge,
  buttonClass,
  fieldClass,
  secondaryButtonClass,
} from "./shared";

type CustomerView = "products" | "cart" | "checkout" | "confirmation" | "orders";
type CartLine = {
  productId: string;
  product: ProductWithStock | null;
  quantity: number;
};

function getManilaDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function splitSavedAddress(value: string | null | undefined) {
  const parts = (value ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 3) {
    return {
      addressLine: parts.slice(0, -2).join(", "),
      city: parts[parts.length - 2],
      province: parts[parts.length - 1],
    };
  }
  return { addressLine: value ?? "", city: "", province: "" };
}

export function CustomerDashboard({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<CustomerView>("products");
  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [orderDetails, setOrderDetails] = useState<OrderDetail[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [province, setProvince] = useState("");
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(getManilaDate);
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [confirmedDetails, setConfirmedDetails] = useState(false);
  const [confirmationOrderNo, setConfirmationOrderNo] = useState<number | null>(null);
  const [confirmationFallback, setConfirmationFallback] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cartLoading, setCartLoading] = useState(true);
  const [cartUpdatingProductId, setCartUpdatingProductId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setCartLoading(true);
    setError(null);

    const [productResult, categoryResult, inventoryResult, customerResult] = await Promise.all([
      supabase.from("products").select("*").eq("status", true).order("product_name"),
      supabase.from("product_categories").select("*").order("category_name"),
      supabase.from("inventory").select("product_id,current_stock,last_updated"),
      supabase.from("customers").select("*").eq("user_id", userId).maybeSingle(),
    ]);

    const firstError =
      productResult.error ?? categoryResult.error ?? inventoryResult.error ?? customerResult.error;
    if (firstError) {
      setError(firstError.message);
      setLoading(false);
      setCartLoading(false);
      return;
    }

    const inventoryByProduct = new Map(
      (inventoryResult.data ?? []).map((item) => [
        item.product_id,
        { stock: item.current_stock, updatedAt: item.last_updated },
      ]),
    );

    setProducts(
      (productResult.data ?? []).map((product) => ({
        ...product,
        current_stock: inventoryByProduct.get(product.product_id)?.stock ?? 0,
        last_stock_updated: inventoryByProduct.get(product.product_id)?.updatedAt ?? null,
      })),
    );

    const categoryRows = categoryResult.data ?? [];
    setCategories(categoryRows);

    const customerRecord = customerResult.data as Customer | null;
    setCustomer(customerRecord);

    if (!customerRecord) {
      setOrders([]);
      setOrderDetails([]);
      setDeliveries([]);
      setCart({});
      setError("Your customer profile is not available. Contact the administrator.");
      setLoading(false);
      setCartLoading(false);
      return;
    }

    setRecipientName(customerRecord.customer_name ?? "");
    setContactNumber(customerRecord.contact_number ?? "");
    const savedAddress = splitSavedAddress(customerRecord.address);
    setAddressLine(savedAddress.addressLine);
    setCity(savedAddress.city);
    setProvince(savedAddress.province);

    const [cartIdResult, ordersResult] = await Promise.all([
      supabase.rpc("get_or_create_customer_cart"),
      supabase
        .from("customer_orders")
        .select("*")
        .eq("customer_id", customerRecord.customer_id)
        .order("order_date", { ascending: false })
        .limit(50),
    ]);

    if (cartIdResult.error) {
      setError(cartIdResult.error.message);
      setCart({});
      setCartLoading(false);
    } else if (!cartIdResult.data) {
      setError("Your saved cart could not be opened. Please refresh the page.");
      setCart({});
      setCartLoading(false);
    } else {
      const cartItemsResult = await supabase
        .from("customer_cart_items")
        .select("product_id,quantity")
        .eq("cart_id", cartIdResult.data)
        .order("created_at", { ascending: true });

      if (cartItemsResult.error) {
        setError(cartItemsResult.error.message);
        setCart({});
      } else {
        setCart(
          Object.fromEntries(
            (cartItemsResult.data ?? []).map((item) => [item.product_id, item.quantity]),
          ),
        );
      }
      setCartLoading(false);
    }

    if (ordersResult.error) {
      setError(ordersResult.error.message);
      setOrders([]);
      setOrderDetails([]);
      setDeliveries([]);
      setLoading(false);
      return;
    }

    const orderRows = ordersResult.data ?? [];
    setOrders(orderRows);

    if (orderRows.length > 0) {
      const orderIds = orderRows.map((order) => order.order_id);
      const [detailsResult, deliveriesResult] = await Promise.all([
        supabase.from("order_details").select("*").in("order_id", orderIds),
        supabase.from("deliveries").select("*").in("order_id", orderIds),
      ]);

      if (detailsResult.error || deliveriesResult.error) {
        setError(
          detailsResult.error?.message ??
            deliveriesResult.error?.message ??
            "Unable to load order details.",
        );
      } else {
        setOrderDetails(detailsResult.data ?? []);
        setDeliveries(deliveriesResult.data ?? []);
      }
    } else {
      setOrderDetails([]);
      setDeliveries([]);
    }

    setLoading(false);
  }, [supabase, userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredProducts = products.filter((product) => {
    const query = search.trim().toLowerCase();
    const matchesSearch =
      product.product_name.toLowerCase().includes(query) ||
      product.description.toLowerCase().includes(query);
    const matchesCategory =
      selectedCategoryId === "all" || product.category_id === selectedCategoryId;
    return matchesSearch && matchesCategory;
  });

  const cartItems: CartLine[] = Object.entries(cart)
    .filter(([, quantity]) => quantity > 0)
    .map(([productId, quantity]) => ({
      productId,
      product: products.find((item) => item.product_id === productId) ?? null,
      quantity,
    }));

  const cartItemCount = cartItems.reduce((total, item) => total + item.quantity, 0);
  const cartTotal = cartItems.reduce(
    (total, item) =>
      total + (item.product ? item.product.unit_price * item.quantity : 0),
    0,
  );
  const unavailableCartItems = cartItems.filter(
    (item) => !item.product || item.quantity > item.product.current_stock,
  );
  const canCheckout =
    cartItems.length > 0 &&
    unavailableCartItems.length === 0 &&
    !cartLoading &&
    cartUpdatingProductId === null;

  const setCartQuantity = async (productId: string, quantity: number) => {
    if (cartUpdatingProductId !== null || cartLoading) return;

    const product = products.find((item) => item.product_id === productId);
    if (quantity > 0 && !product) {
      setError("This product is no longer available. Remove it from your cart.");
      return;
    }
    if (quantity > 0 && product && quantity > product.current_stock) {
      setError(`Only ${product.current_stock} unit(s) of ${product.product_name} are currently available.`);
      return;
    }

    setCartUpdatingProductId(productId);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase.rpc("set_customer_cart_item", {
      p_product_id: productId,
      p_quantity: quantity,
    });

    if (updateError) {
      setError(updateError.message);
      setCartUpdatingProductId(null);
      return;
    }

    setCart((current) => {
      const next = { ...current };
      if (quantity <= 0) {
        delete next[productId];
      } else {
        next[productId] = quantity;
      }
      return next;
    });
    setCartUpdatingProductId(null);
  };

  const changeQuantity = (product: ProductWithStock, change: number) => {
    const nextQuantity = (cart[product.product_id] ?? 0) + change;
    void setCartQuantity(product.product_id, nextQuantity);
  };

  const removeCartItem = (productId: string) => {
    void setCartQuantity(productId, 0);
  };

  const placeOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setError(null);

    if (!customer) {
      setError("Your customer profile is not available.");
      return;
    }
    if (!canCheckout) {
      setError("Resolve unavailable or over-stock cart items before checking out.");
      setView("cart");
      return;
    }
    if (recipientName.trim().length < 2) {
      setError("Enter the recipient name.");
      return;
    }
    if (contactNumber.trim().length < 7) {
      setError("Enter a valid contact number.");
      return;
    }
    if (addressLine.trim().length < 5 || city.trim().length < 2 || province.trim().length < 2) {
      setError("Complete your delivery address, city or municipality, and province.");
      return;
    }
    if (!requestedDeliveryDate || requestedDeliveryDate < getManilaDate()) {
      setError("Choose a delivery date that is today or later.");
      return;
    }
    if (!confirmedDetails) {
      setError("Confirm that your order and delivery details are correct.");
      return;
    }

    setSubmitting(true);

    const { data, error: checkoutError } = await supabase.rpc("checkout_customer_cart", {
      p_recipient_name: recipientName.trim(),
      p_contact_number: contactNumber.trim(),
      p_address_line: addressLine.trim(),
      p_city: city.trim(),
      p_province: province.trim(),
      p_requested_delivery_date: requestedDeliveryDate,
      p_delivery_notes: deliveryNotes.trim() || undefined,
      p_confirmed: true,
    });

    if (checkoutError || !data) {
      const message = checkoutError?.message ?? "Unable to place your order. Please try again.";
      setSubmitting(false);
      await loadData();
      setError(message);
      return;
    }

    const { data: orderData } = await supabase
      .from("customer_orders")
      .select("order_no")
      .eq("order_id", data)
      .maybeSingle();

    setConfirmationOrderNo(orderData?.order_no ?? null);
    setConfirmationFallback(String(data).slice(0, 8).toUpperCase());
    setCart({});
    setConfirmedDetails(false);
    setDeliveryNotes("");
    setView("confirmation");
    setSubmitting(false);
    await loadData();
  };

  const navClass = (active: boolean) =>
    `shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      active
        ? "bg-primary text-primary-foreground"
        : "text-muted-foreground hover:bg-muted hover:text-foreground"
    }`;

  const renderProductCatalog = () => (
    <section className="space-y-4">
      <div className="space-y-1">
        <SectionHeading
          title="Products"
          description="Browse available products from Hawaiian-Philippine Company."
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <label className="block min-w-0">
          <span className="sr-only">Search products</span>
          <input
            className={fieldClass}
            type="search"
            placeholder="Search products"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="block min-w-0">
          <span className="sr-only">Filter by category</span>
          <select
            className={fieldClass}
            value={selectedCategoryId}
            onChange={(event) => setSelectedCategoryId(event.target.value)}
          >
            <option value="all">All categories</option>
            {categories.filter((category) => category.is_active).map((category) => (
              <option key={category.category_id} value={category.category_id}>
                {category.category_name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading ? (
        <EmptyState>Loading products...</EmptyState>
      ) : filteredProducts.length === 0 ? (
        <EmptyState>No available products found.</EmptyState>
      ) : (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filteredProducts.map((product) => {
            const inCart = cart[product.product_id] ?? 0;
            const available = product.current_stock > inCart;
            return (
              <article
                key={product.product_id}
                className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4"
              >
                <div className="flex-1">
                  <ProductImageView
                    imageUrl={getProductImageUrl(supabase, product.image_path)}
                    alt={product.product_name}
                    className="mb-3 h-40 w-full"
                  />
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {categories.find((category) => category.category_id === product.category_id)?.category_name ?? "Uncategorized"}
                  </p>
                  <h3 className="break-words font-semibold">{product.product_name}</h3>
                  {product.description ? (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {product.description}
                    </p>
                  ) : null}
                  <p className="mt-4 text-lg font-semibold">
                    {formatCurrency(product.unit_price)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {product.current_stock > 0
                      ? `${product.current_stock} available`
                      : "Out of stock"}
                  </p>
                </div>
                <button
                  type="button"
                  className={secondaryButtonClass + " mt-4 w-full"}
                  disabled={!available || cartLoading || cartUpdatingProductId !== null}
                  onClick={() => changeQuantity(product, 1)}
                >
                  {product.current_stock === 0
                    ? "Out of stock"
                    : inCart > 0
                      ? `${inCart} in cart · Add one more`
                      : "Add to cart"}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderCart = () => (
    <section className="space-y-5">
      <div className="space-y-1">
        <SectionHeading
          title="My cart"
          description="Review your items before placing an order."
        />
        <p className="text-xs font-medium text-primary">
          01 Cart <span className="px-2 text-muted-foreground">—</span>
          02 Delivery details <span className="px-2 text-muted-foreground">—</span>
          03 Confirmation
        </p>
      </div>

      {cartLoading ? (
        <EmptyState>Loading your saved cart...</EmptyState>
      ) : cartItems.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <p className="font-medium">Your cart is empty.</p>
          <p className="mt-1 text-sm text-muted-foreground">Browse the product catalog to add items.</p>
          <button className={buttonClass + " mt-4"} type="button" onClick={() => setView("products")}>
            Continue shopping
          </button>
        </div>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-3">
            {cartItems.map((item) => {
              const product = item.product;
              const exceedsStock = product !== null && item.quantity > product.current_stock;
              return (
                <article
                  key={item.productId}
                  className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center"
                >
                  {product ? (
                    <ProductImageView
                      imageUrl={getProductImageUrl(supabase, product.image_path)}
                      alt={product.product_name}
                      className="h-24 w-full shrink-0 sm:h-24 sm:w-24"
                    />
                  ) : (
                    <div className="grid h-24 w-full shrink-0 place-items-center rounded-lg bg-muted text-xs text-muted-foreground sm:w-24">
                      Unavailable
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold">
                      {product?.product_name ?? "Unavailable product"}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {product ? categories.find((category) => category.category_id === product.category_id)?.category_name ?? "Uncategorized" : "This product is no longer available."}
                    </p>
                    {product ? (
                      <>
                        <p className="mt-2 text-sm">{formatCurrency(product.unit_price)} each</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {product.current_stock} currently available
                        </p>
                      </>
                    ) : null}
                    {exceedsStock ? (
                      <p className="mt-2 text-xs text-destructive">
                        Only {product?.current_stock ?? 0} unit(s) remain. Reduce this quantity before checkout.
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <div className="flex items-center gap-2 rounded-lg border border-border p-1">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        className="grid size-8 place-items-center rounded hover:bg-muted disabled:opacity-50"
                        disabled={cartUpdatingProductId !== null}
                        onClick={() => void setCartQuantity(item.productId, item.quantity - 1)}
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        className="grid size-8 place-items-center rounded hover:bg-muted disabled:opacity-50"
                        disabled={
                          cartUpdatingProductId !== null ||
                          !product ||
                          item.quantity >= product.current_stock
                        }
                        onClick={() => product && changeQuantity(product, 1)}
                      >
                        +
                      </button>
                    </div>
                    <div className="min-w-24 text-right">
                      <p className="font-semibold tabular-nums">
                        {product ? formatCurrency(product.unit_price * item.quantity) : "—"}
                      </p>
                      <button
                        type="button"
                        className="mt-1 text-xs font-medium text-destructive underline underline-offset-2 disabled:opacity-50"
                        disabled={cartUpdatingProductId !== null}
                        onClick={() => removeCartItem(item.productId)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <aside className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-6 lg:self-start">
            <SectionHeading title="Order summary" />
            <div className="space-y-3">
              {cartItems.map((item) => (
                <div key={item.productId} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words text-muted-foreground">
                    {item.product?.product_name ?? "Unavailable product"} × {item.quantity}
                  </span>
                  <span className="shrink-0 font-medium">
                    {item.product ? formatCurrency(item.product.unit_price * item.quantity) : "—"}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-sm font-medium">Total · {cartItemCount} item(s)</span>
              <strong className="text-lg tabular-nums">{formatCurrency(cartTotal)}</strong>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              No online payment is collected. Payment is arranged and recorded by staff.
            </p>
            {unavailableCartItems.length > 0 ? (
              <p className="text-xs text-destructive">
                Remove unavailable items or reduce quantities to continue.
              </p>
            ) : null}
            <button
              type="button"
              className={buttonClass + " w-full"}
              disabled={!canCheckout}
              onClick={() => {
                setError(null);
                setView("checkout");
              }}
            >
              Continue to checkout →
            </button>
          </aside>
        </div>
      )}

      {cartItems.length > 0 ? (
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => setView("products")}
        >
          Continue shopping
        </button>
      ) : null}
    </section>
  );

  const renderCheckout = () => (
    <section className="space-y-5">
      <div className="space-y-1">
        <SectionHeading
          title="Checkout"
          description="Confirm your delivery information. No online payment is required."
        />
        <p className="text-xs font-medium text-primary">
          01 Cart <span className="px-2 text-muted-foreground">—</span>
          02 Delivery details <span className="px-2 text-muted-foreground">—</span>
          03 Confirmation
        </p>
      </div>

      <form onSubmit={placeOrder} className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold">Delivery information</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Your saved contact and address details are updated after you place the order.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">Recipient name *</span>
              <input
                className={fieldClass}
                value={recipientName}
                onChange={(event) => setRecipientName(event.target.value)}
                maxLength={100}
                autoComplete="name"
                required
                minLength={2}
                placeholder="Full name"
              />
            </label>
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">Contact number *</span>
              <input
                className={fieldClass}
                value={contactNumber}
                onChange={(event) => setContactNumber(event.target.value)}
                type="tel"
                autoComplete="tel"
                maxLength={30}
                required
                minLength={7}
                placeholder="09XX XXX XXXX"
              />
            </label>
          </div>

          <label className="block min-w-0 space-y-1.5">
            <span className="text-sm font-medium">Business / delivery address *</span>
            <input
              className={fieldClass}
              value={addressLine}
              onChange={(event) => setAddressLine(event.target.value)}
              autoComplete="street-address"
              maxLength={255}
              required
              minLength={5}
              placeholder="House number, street, barangay"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">City / municipality *</span>
              <input
                className={fieldClass}
                value={city}
                onChange={(event) => setCity(event.target.value)}
                maxLength={100}
                required
                minLength={2}
                placeholder="City or municipality"
              />
            </label>
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">Province *</span>
              <input
                className={fieldClass}
                value={province}
                onChange={(event) => setProvince(event.target.value)}
                maxLength={100}
                required
                minLength={2}
                placeholder="Province"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">Requested delivery date *</span>
              <input
                className={fieldClass}
                value={requestedDeliveryDate}
                onChange={(event) => setRequestedDeliveryDate(event.target.value)}
                type="date"
                min={getManilaDate()}
                required
              />
            </label>
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">Delivery notes</span>
              <input
                className={fieldClass}
                value={deliveryNotes}
                onChange={(event) => setDeliveryNotes(event.target.value)}
                maxLength={1000}
                placeholder="Optional instructions"
              />
            </label>
          </div>

          <label className="flex items-start gap-2 border-t border-border pt-4 text-sm">
            <input
              className="mt-0.5 size-4 shrink-0 accent-primary"
              type="checkbox"
              checked={confirmedDetails}
              onChange={(event) => setConfirmedDetails(event.target.checked)}
              required
            />
            <span>I confirm that the order and delivery details are correct.</span>
          </label>
        </section>

        <aside className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-6 lg:self-start">
          <SectionHeading title="Order summary" />
          <div className="space-y-3">
            {cartItems.map((item) => (
              <div key={item.productId} className="flex justify-between gap-3 text-sm">
                <span className="min-w-0 break-words text-muted-foreground">
                  {item.product?.product_name ?? "Unavailable product"} × {item.quantity}
                </span>
                <span className="shrink-0 font-medium">
                  {item.product ? formatCurrency(item.product.unit_price * item.quantity) : "—"}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-border pt-3">
            <span className="text-sm font-medium">Total · {cartItemCount} item(s)</span>
            <strong className="text-lg tabular-nums">{formatCurrency(cartTotal)}</strong>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            No online payment is required. A staff member will confirm product availability and your delivery schedule.
          </p>
          <button
            type="submit"
            className={buttonClass + " w-full"}
            disabled={submitting || !canCheckout}
          >
            {submitting ? "Placing order..." : `Place order · ${formatCurrency(cartTotal)}`}
          </button>
          <button
            type="button"
            className={secondaryButtonClass + " w-full"}
            disabled={submitting}
            onClick={() => {
              setError(null);
              setView("cart");
            }}
          >
            Back to cart
          </button>
        </aside>
      </form>
    </section>
  );

  const renderOrders = () => (
    <section className="space-y-4">
      <SectionHeading title="My orders" description="Order status and delivery information." />
      {loading ? (
        <EmptyState>Loading orders...</EmptyState>
      ) : orders.length === 0 ? (
        <EmptyState>You have not placed an order yet.</EmptyState>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const delivery = deliveries.find((item) => item.order_id === order.order_id);
            const lines = orderDetails.filter((item) => item.order_id === order.order_id);
            return (
              <article
                key={order.order_id}
                className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">Order #{order.order_no}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDate(order.order_date)}
                    </p>
                    {delivery?.delivery_date ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Requested delivery: {formatDate(delivery.delivery_date)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={order.order_status} />
                    {delivery ? <StatusBadge status={delivery.delivery_status} /> : null}
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    {lines.length} product line{lines.length === 1 ? "" : "s"}
                    {delivery?.tracking_number ? ` · ${delivery.tracking_number}` : ""}
                  </p>
                  <strong>{formatCurrency(order.total_amount)}</strong>
                </div>
                {delivery?.remarks ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Delivery notes: {delivery.remarks}
                  </p>
                ) : null}
                {lines.length > 0 ? (
                  <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                    {lines.map((line) => (
                      <li
                        key={line.order_detail_id}
                        className="flex justify-between gap-3"
                      >
                        <span>
                          {line.quantity} ×{" "}
                          {products.find((product) => product.product_id === line.product_id)?.product_name ??
                            "Product"}
                        </span>
                        <span className="shrink-0">
                          {formatCurrency(line.subtotal ?? 0)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Customer portal
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Welcome, {displayName}
        </h1>
        <p className="text-sm text-muted-foreground">
          Browse products, review your cart, and manage your orders.
        </p>
      </header>

      <nav
        aria-label="Customer workspace"
        className="flex gap-2 overflow-x-auto border-b border-border pb-2"
      >
        <button
          type="button"
          aria-current={view === "products" ? "page" : undefined}
          className={navClass(view === "products")}
          onClick={() => setView("products")}
        >
          Products
        </button>
        <button
          type="button"
          aria-current={view === "cart" || view === "checkout" ? "page" : undefined}
          className={navClass(view === "cart" || view === "checkout")}
          onClick={() => setView("cart")}
        >
          My Cart ({cartItemCount})
        </button>
        <button
          type="button"
          aria-current={view === "orders" ? "page" : undefined}
          className={navClass(view === "orders")}
          onClick={() => setView("orders")}
        >
          My Orders
        </button>
      </nav>

      {error ? <Notice message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {view === "products" ? renderProductCatalog() : null}
      {view === "cart" ? renderCart() : null}
      {view === "checkout" ? renderCheckout() : null}
      {view === "orders" ? renderOrders() : null}

      {view === "confirmation" ? (
        <section className="mx-auto max-w-xl space-y-4 rounded-xl border border-border bg-card p-6 text-center sm:p-8">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/10 text-2xl text-primary">
            ✓
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            Order confirmation
          </p>
          <h2 className="text-2xl font-semibold tracking-tight">Your order has been placed.</h2>
          <p className="text-sm text-muted-foreground">
            {confirmationOrderNo
              ? `Order #${confirmationOrderNo}`
              : `Order reference ${confirmationFallback ?? ""}`}
          </p>
          <p className="text-sm text-muted-foreground">
            Your cart has been cleared. A staff member will confirm product availability and your requested delivery schedule. Payment is arranged and recorded by staff.
          </p>
          <div className="flex flex-col justify-center gap-2 pt-2 sm:flex-row">
            <button
              type="button"
              className={buttonClass}
              onClick={() => setView("orders")}
            >
              View my orders
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setView("products")}
            >
              Continue shopping
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

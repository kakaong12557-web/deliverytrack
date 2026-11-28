"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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

export function CustomerDashboard({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [orderDetails, setOrderDetails] = useState<OrderDetail[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [address, setAddress] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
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
      return;
    }

    const categoryRows = categoryResult.data ?? [];
    setCategories(categoryRows);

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

    const customerRecord = customerResult.data as Customer | null;
    setCustomer(customerRecord);
    if (customerRecord?.address) setAddress(customerRecord.address);

    if (!customerRecord) {
      setOrders([]);
      setOrderDetails([]);
      setDeliveries([]);
      setError("Your customer profile is not available. Contact the administrator.");
      setLoading(false);
      return;
    }

    const ordersResult = await supabase
      .from("customer_orders")
      .select("*")
      .eq("customer_id", customerRecord.customer_id)
      .order("order_date", { ascending: false })
      .limit(50);

    if (ordersResult.error) {
      setError(ordersResult.error.message);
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
        setError(detailsResult.error?.message ?? deliveriesResult.error?.message ?? "Unable to load order details.");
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

  const cartItems = Object.entries(cart)
    .map(([productId, quantity]) => ({
      product: products.find((item) => item.product_id === productId),
      quantity,
    }))
    .filter((item): item is { product: ProductWithStock; quantity: number } =>
      Boolean(item.product && item.quantity > 0),
    );

  const cartTotal = cartItems.reduce(
    (total, item) => total + item.product.unit_price * item.quantity,
    0,
  );

  const changeQuantity = (product: ProductWithStock, change: number) => {
    setCart((current) => {
      const nextQuantity = (current[product.product_id] ?? 0) + change;
      if (nextQuantity <= 0) {
        const next = { ...current };
        delete next[product.product_id];
        return next;
      }
      if (nextQuantity > product.current_stock) return current;
      return { ...current, [product.product_id]: nextQuantity };
    });
  };

  const placeOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setError(null);

    if (!customer) {
      setError("Your customer profile is not available.");
      return;
    }
    if (cartItems.length === 0) {
      setError("Add at least one product before placing an order.");
      return;
    }
    if (address.trim().length < 8) {
      setError("Enter a complete delivery address.");
      return;
    }

    setSubmitting(true);
    const { data, error: orderError } = await supabase.rpc("create_customer_order", {
      p_items: cartItems.map(({ product, quantity }) => ({
        product_id: product.product_id,
        quantity,
      })),
      p_delivery_address: address.trim(),
    });

    if (orderError) {
      setError(orderError.message);
      setSubmitting(false);
      return;
    }

    await supabase
      .from("customers")
      .update({ address: address.trim() })
      .eq("user_id", userId);

    setCart({});
    setNotice(`Order #${String(data).slice(0, 8).toUpperCase()} placed successfully.`);
    setSubmitting(false);
    await loadData();
  };

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Customer workspace</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Welcome, {displayName}
        </h1>
        <p className="text-sm text-muted-foreground">
          Browse available products and manage your orders.
        </p>
      </header>

      {error ? <Notice message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <section className="min-w-0 space-y-4">
          <SectionHeading title="Products" description="Available products from Hawaiian-Philippine Company." />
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
                      className={`${secondaryButtonClass} mt-4 w-full`}
                      disabled={!available}
                      onClick={() => changeQuantity(product, 1)}
                    >
                      {product.current_stock === 0 ? "Out of stock" : "Add to order"}
                    </button>
                    {inCart > 0 ? (
                      <p className="mt-2 text-center text-xs text-muted-foreground">
                        {inCart} in your order
                      </p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-6 lg:self-start">
          <SectionHeading title="Your order" />
          {cartItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your order is empty.</p>
          ) : (
            <div className="space-y-3">
              {cartItems.map(({ product, quantity }) => (
                <div key={product.product_id} className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{product.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatCurrency(product.unit_price)} each
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Remove one ${product.product_name}`}
                      className="grid size-8 place-items-center rounded border border-border"
                      onClick={() => changeQuantity(product, -1)}
                    >
                      −
                    </button>
                    <span className="w-5 text-center text-sm tabular-nums">{quantity}</span>
                    <button
                      type="button"
                      aria-label={`Add one ${product.product_name}`}
                      className="grid size-8 place-items-center rounded border border-border disabled:opacity-40"
                      disabled={quantity >= product.current_stock}
                      onClick={() => changeQuantity(product, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-border pt-3">
                <span className="text-sm text-muted-foreground">Order total</span>
                <strong>{formatCurrency(cartTotal)}</strong>
              </div>
            </div>
          )}

          <form className="space-y-3 border-t border-border pt-4" onSubmit={placeOrder}>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Delivery address</span>
              <textarea
                className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                required
                minLength={8}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="Enter your complete delivery address"
              />
            </label>
            <button
              className={`${buttonClass} w-full`}
              type="submit"
              disabled={submitting || loading || cartItems.length === 0}
            >
              {submitting ? "Placing order..." : "Place order"}
            </button>
          </form>
        </aside>
      </div>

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
                <article key={order.order_id} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold">Order #{order.order_no}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{formatDate(order.order_date)}</p>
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
                  {lines.length > 0 ? (
                    <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                      {lines.map((line) => (
                        <li key={line.order_detail_id} className="flex justify-between gap-3">
                          <span>{line.quantity} × {products.find((product) => product.product_id === line.product_id)?.product_name ?? "Product"}</span>
                          <span className="shrink-0">{formatCurrency(line.subtotal ?? 0)}</span>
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
    </div>
  );
}

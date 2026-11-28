"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  getProductImageUrl,
  ProductImageView,
  removeProductImage,
  uploadProductImage,
  validateProductImage,
} from "./product-images";
import type {
  AppRole,
  Customer,
  CustomerOrder,
  Delivery,
  OrderDetail,
  ProductWithStock,
  ProductCategory,
  Profile,
  StockTransaction,
  DeliveryStatusHistory,
  DeliveryLocationRecord,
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

type Section =
  | "overview"
  | "products"
  | "orders"
  | "inventory"
  | "deliveries"
  | "deliveryHistory"
  | "gps"
  | "customers"
  | "users"
  | "reports";

const sections: { id: Section; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products" },
  { id: "orders", label: "Orders" },
  { id: "inventory", label: "Inventory" },
  { id: "deliveries", label: "Delivery tracking" },
  { id: "deliveryHistory", label: "Delivery history" },
  { id: "gps", label: "GPS location records" },
  { id: "customers", label: "Customers" },
  { id: "users", label: "Users" },
  { id: "reports", label: "Reports" },
];

export function AdminDashboard({
  userId,
  role,
  displayName,
}: {
  userId: string;
  role: "admin" | "staff";
  displayName: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [section, setSection] = useState<Section>("overview");
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [products, setProducts] = useState<ProductWithStock[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [orderDetails, setOrderDetails] = useState<OrderDetail[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [deliveryHistory, setDeliveryHistory] = useState<DeliveryStatusHistory[]>([]);
  const [locationRecords, setLocationRecords] = useState<DeliveryLocationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [
      productResult,
      categoryResult,
      inventoryResult,
      customerResult,
      orderResult,
      detailResult,
      deliveryResult,
      profileResult,
      transactionResult,
      historyResult,
      locationResult,
    ] = await Promise.all([
      supabase.from("products").select("*").order("product_name").limit(200),
      supabase.from("product_categories").select("*").order("category_name").limit(200),
      supabase.from("inventory").select("*").limit(500),
      supabase.from("customers").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("customer_orders").select("*").order("order_date", { ascending: false }).limit(200),
      supabase.from("order_details").select("*").limit(1000),
      supabase.from("deliveries").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("stock_transactions").select("*").order("transaction_date", { ascending: false }).limit(100),
      supabase.from("delivery_status_history").select("*").order("created_at", { ascending: false }).limit(300),
      supabase.from("delivery_location_records").select("*").order("captured_at", { ascending: false }).limit(200),
    ]);

    const firstError =
      productResult.error ??
      categoryResult.error ??
      inventoryResult.error ??
      customerResult.error ??
      orderResult.error ??
      detailResult.error ??
      deliveryResult.error ??
      profileResult.error ??
      transactionResult.error ??
      historyResult.error ??
      locationResult.error;

    if (firstError) {
      setError(firstError.message);
      setLoading(false);
      return;
    }

    const stockByProduct = new Map(
      (inventoryResult.data ?? []).map((item) => [
        item.product_id,
        { stock: item.current_stock, updatedAt: item.last_updated },
      ]),
    );

    setProducts(
      (productResult.data ?? []).map((product) => ({
        ...product,
        current_stock: stockByProduct.get(product.product_id)?.stock ?? 0,
        last_stock_updated: stockByProduct.get(product.product_id)?.updatedAt ?? null,
      })),
    );
    setCategories(categoryResult.data ?? []);
    setCustomers(customerResult.data ?? []);
    setOrders(orderResult.data ?? []);
    setOrderDetails(detailResult.data ?? []);
    setDeliveries(deliveryResult.data ?? []);
    setProfiles(profileResult.data ?? []);
    setTransactions(transactionResult.data ?? []);
    setDeliveryHistory(historyResult.data ?? []);
    setLocationRecords(locationResult.data ?? []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const lowStockProducts = products.filter(
    (product) => product.current_stock <= product.reorder_level,
  );
  const activeDeliveries = deliveries.filter(
    (delivery) => !["delivered", "failed", "cancelled"].includes(delivery.delivery_status),
  );
  const deliveredSales = orders
    .filter((order) => order.order_status === "delivered")
    .reduce((total, order) => total + order.total_amount, 0);
  const deliveryProfiles = profiles.filter(
    (profile) => profile.role === "delivery" && profile.status,
  );
  const visibleSections = sections.filter(
    (item) => item.id !== "users" || role === "admin",
  );

  const addCategory = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const categoryName = String(form.get("category_name") ?? "").trim();

    if (categoryName.length < 1 || categoryName.length > 80) {
      setError("Category name must contain between 1 and 80 characters.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const { error: insertError } = await supabase
      .from("product_categories")
      .insert({ category_name: categoryName });

    if (insertError) {
      setError(
        insertError.code === "23505"
          ? "A category with that name already exists."
          : insertError.message,
      );
    } else {
      formElement.reset();
      setNotice("Product category added.");
      await loadData();
    }

    setSaving(false);
  };

  const updateCategory = async (
    event: React.FormEvent<HTMLFormElement>,
    categoryId: string,
  ) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const categoryName = String(form.get("category_name") ?? "").trim();

    if (categoryName.length < 1 || categoryName.length > 80) {
      setError("Category name must contain between 1 and 80 characters.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase
      .from("product_categories")
      .update({
        category_name: categoryName,
        updated_at: new Date().toISOString(),
      })
      .eq("category_id", categoryId);

    if (updateError) {
      setError(
        updateError.code === "23505"
          ? "A category with that name already exists."
          : updateError.message,
      );
    } else {
      setEditingCategoryId(null);
      setNotice("Product category updated.");
      await loadData();
    }

    setSaving(false);
  };

  const toggleCategory = async (category: ProductCategory) => {
    setSaving(true);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase
      .from("product_categories")
      .update({
        is_active: !category.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq("category_id", category.category_id);

    if (updateError) {
      setError(updateError.message);
    } else {
      setNotice(
        category.is_active
          ? "Category deactivated. Existing products and order records were preserved."
          : "Category activated.",
      );
      await loadData();
    }

    setSaving(false);
  };

  const saveProduct = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get("product_name") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const unitPrice = Number(form.get("unit_price"));
    const reorderLevel = Number(form.get("reorder_level"));
    const initialStock = Number(form.get("initial_stock"));
    const selectedCategoryId = String(form.get("category_id") ?? "") || null;
    const selectedImage = form.get("image");
    const imageFile =
      selectedImage instanceof File && selectedImage.size > 0
        ? selectedImage
        : null;

    if (
      !name ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !Number.isInteger(reorderLevel) ||
      reorderLevel < 0 ||
      !Number.isInteger(initialStock) ||
      initialStock < 0 ||
      initialStock > 1000000
    ) {
      setError("Enter a valid name, price, reorder level, and initial stock quantity.");
      setSaving(false);
      return;
    }

    const imageValidationError = validateProductImage(imageFile);
    if (imageValidationError) {
      setError(imageValidationError);
      setSaving(false);
      return;
    }

    if (
      selectedCategoryId &&
      !categories.some((category) => category.category_id === selectedCategoryId && category.is_active)
    ) {
      setError("Choose an active product category.");
      setSaving(false);
      return;
    }

    let uploadedImagePath: string | null = null;
    try {
      if (imageFile) {
        uploadedImagePath = await uploadProductImage(supabase, imageFile);
      }

      const { error: createError } = await supabase.rpc("create_product_with_stock_and_category", {
        p_product_name: name,
        p_description: description,
        p_unit_price: unitPrice,
        p_reorder_level: reorderLevel,
        p_initial_stock: initialStock,
        p_image_path: uploadedImagePath ?? undefined,
        p_category_id: selectedCategoryId ?? undefined,
      });

      if (createError) throw createError;

      formElement.reset();
      setNotice("Product added with its initial stock.");
      await loadData();
    } catch (caughtError: unknown) {
      if (uploadedImagePath) {
        try {
          await removeProductImage(supabase, uploadedImagePath);
        } catch {
          setError("Product creation failed and the uploaded image could not be cleaned up.");
          setSaving(false);
          return;
        }
      }
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to create the product.",
      );
    }
    setSaving(false);
  };


  const updateProduct = async (
    event: React.FormEvent<HTMLFormElement>,
    productId: string,
  ) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const productName = String(form.get("product_name") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const unitPrice = Number(form.get("unit_price"));
    const reorderLevel = Number(form.get("reorder_level"));
    const additionalStock = Number(form.get("additional_stock"));
    const selectedCategoryId = String(form.get("category_id") ?? "") || null;

    if (
      !productName ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !Number.isInteger(reorderLevel) ||
      reorderLevel < 0 ||
      !Number.isInteger(additionalStock) ||
      additionalStock < 0 ||
      additionalStock > 1000000
    ) {
      setError("Enter a valid product name, price, reorder level, and stock quantity.");
      return;
    }

    if (
      selectedCategoryId &&
      !categories.some((category) => category.category_id === selectedCategoryId)
    ) {
      setError("Choose an existing product category.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase.rpc("update_product_and_add_stock_with_category", {
      p_product_id: productId,
      p_product_name: productName,
      p_description: description,
      p_unit_price: unitPrice,
      p_reorder_level: reorderLevel,
      p_additional_stock: additionalStock,
      p_category_id: selectedCategoryId ?? undefined,
    });

    if (updateError) {
      setError(updateError.message);
    } else {
      setEditingProductId(null);
      setNotice(
        additionalStock > 0
          ? `Product updated and ${additionalStock} unit(s) added to stock.`
          : "Product updated.",
      );
      await loadData();
    }

    setSaving(false);
  };

  const toggleProduct = async (product: ProductWithStock) => {
    setError(null);
    const { error: updateError } = await supabase
      .from("products")
      .update({ status: !product.status })
      .eq("product_id", product.product_id);

    if (updateError) setError(updateError.message);
    else {
      setNotice(product.status ? "Product deactivated." : "Product activated.");
      await loadData();
    }
  };

  const recordStock = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const productId = String(form.get("product_id") ?? "");
    const transactionType = String(form.get("transaction_type") ?? "");
    const quantity = Number(form.get("quantity"));
    const remarks = String(form.get("remarks") ?? "").trim();

    if (!productId || !["stock_in", "stock_out"].includes(transactionType) || !Number.isInteger(quantity) || quantity < 1) {
      setError("Select a product and enter a valid quantity.");
      setSaving(false);
      return;
    }

    const { error: rpcError } = await supabase.rpc("record_stock_transaction", {
      p_product_id: productId,
      p_transaction_type: transactionType,
      p_quantity: quantity,
      p_remarks: remarks || undefined,
    });

    if (rpcError) setError(rpcError.message);
    else {
      formElement.reset();
      setNotice("Inventory updated.");
      await loadData();
    }
    setSaving(false);
  };

  const changeOrderStatus = async (orderId: string, nextStatus: string) => {
    setError(null);
    setNotice(null);
    const { error: rpcError } = await supabase.rpc("update_order_status", {
      p_order_id: orderId,
      p_new_status: nextStatus,
    });
    if (rpcError) setError(rpcError.message);
    else {
      setNotice("Order status updated.");
      await loadData();
    }
  };

  const assignDelivery = async (deliveryId: string, userIdToAssign: string) => {
    if (!userIdToAssign) return;
    setError(null);
    setNotice(null);
    const { error: rpcError } = await supabase.rpc("assign_delivery", {
      p_delivery_id: deliveryId,
      p_delivery_user_id: userIdToAssign,
    });
    if (rpcError) setError(rpcError.message);
    else {
      setNotice("Delivery assigned.");
      await loadData();
    }
  };

  const updateProfile = async (
    profileId: string,
    updates: { role?: AppRole; status?: boolean },
  ) => {
    setError(null);
    setNotice(null);
    const { error: updateError } = await supabase
      .from("profiles")
      .update(updates)
      .eq("id", profileId);
    if (updateError) setError(updateError.message);
    else {
      setNotice("User account updated.");
      await loadData();
    }
  };


  const updateCustomer = async (
    event: React.FormEvent<HTMLFormElement>,
    customerId: string,
  ) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const customerName = String(form.get("customer_name") ?? "").trim();
    const contactNumber = String(form.get("contact_number") ?? "").trim();
    const address = String(form.get("address") ?? "").trim();

    if (!customerName || !address) {
      setError("Customer name and address are required.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    const { error: updateError } = await supabase
      .from("customers")
      .update({
        customer_name: customerName,
        contact_number: contactNumber || null,
        address,
      })
      .eq("customer_id", customerId);

    if (updateError) {
      setError(updateError.message);
    } else {
      setEditingCustomerId(null);
      setNotice("Customer information updated.");
      await loadData();
    }
    setSaving(false);
  };

  const customerForOrder = (order: CustomerOrder) =>
    customers.find((customer) => customer.customer_id === order.customer_id);

  const renderOverview = () => (
    <div className="space-y-6">
      <SectionHeading title="Overview" description="Current sales, inventory, orders, and delivery activity." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Delivered sales", value: formatCurrency(deliveredSales) },
          { label: "Orders", value: String(orders.length) },
          { label: "Customers", value: String(customers.length) },
          { label: "Low-stock products", value: String(lowStockProducts.length) },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{item.value}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="space-y-3">
          <SectionHeading title="Recent orders" />
          {orders.slice(0, 5).length === 0 ? (
            <EmptyState>No orders have been placed.</EmptyState>
          ) : (
            <div className="space-y-2">
              {orders.slice(0, 5).map((order) => (
                <div key={order.order_id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      #{order.order_no} · {customerForOrder(order)?.customer_name ?? "Customer"}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDate(order.order_date)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={order.order_status} />
                    <span className="text-sm font-medium">{formatCurrency(order.total_amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <SectionHeading title="Low stock" />
          {lowStockProducts.length === 0 ? (
            <EmptyState>No products are currently at or below their reorder level.</EmptyState>
          ) : (
            <div className="space-y-2">
              {lowStockProducts.slice(0, 6).map((product) => (
                <div key={product.product_id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                  <span className="min-w-0 truncate text-sm font-medium">{product.product_name}</span>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {product.current_stock} in stock
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );

  const renderProducts = () => (
    <div className="space-y-5">
      <SectionHeading title="Products" description="Add and maintain the company product catalog." />

      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div>
          <h3 className="font-semibold">Product categories</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Add, rename, or deactivate categories. Deactivated categories stay linked to existing products and orders.
          </p>
        </div>
        <form onSubmit={addCategory} className="flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="text-sm font-medium">New category name</span>
            <input
              className={fieldClass}
              name="category_name"
              maxLength={80}
              required
              placeholder="e.g. Beverages"
            />
          </label>
          <button className={buttonClass + " sm:self-end"} type="submit" disabled={saving}>
            Add category
          </button>
        </form>

        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categories yet. Products can remain uncategorized.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {categories.map((category) =>
              editingCategoryId === category.category_id ? (
                <form
                  key={category.category_id}
                  onSubmit={(event) => void updateCategory(event, category.category_id)}
                  className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3"
                >
                  <label className="space-y-1">
                    <span className="text-xs font-medium">Category name</span>
                    <input
                      className={fieldClass}
                      name="category_name"
                      maxLength={80}
                      required
                      defaultValue={category.category_name}
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button className={buttonClass} type="submit" disabled={saving}>Save</button>
                    <button
                      className={secondaryButtonClass}
                      type="button"
                      onClick={() => setEditingCategoryId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div
                  key={category.category_id}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{category.category_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {category.is_active ? "Active" : "Inactive"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={saving}
                      onClick={() => setEditingCategoryId(category.category_id)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={saving}
                      onClick={() => void toggleCategory(category)}
                    >
                      {category.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                </div>
              ),
            )}
          </div>
        )}
      </section>

      <form onSubmit={saveProduct} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Product name</span>
          <input className={fieldClass} name="product_name" maxLength={120} required placeholder="Product name" />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Unit price (₱)</span>
          <input className={fieldClass} name="unit_price" type="number" min="0" step="0.01" required placeholder="0.00" />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Initial stock</span>
          <input className={fieldClass} name="initial_stock" type="number" min="0" max="1000000" step="1" defaultValue="0" required />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Reorder level</span>
          <input className={fieldClass} name="reorder_level" type="number" min="0" step="1" defaultValue="5" required />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Description</span>
          <input className={fieldClass} name="description" maxLength={1000} placeholder="Optional" />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Category</span>
          <select className={fieldClass} name="category_id" defaultValue="">
            <option value="">Uncategorized</option>
            {categories.filter((category) => category.is_active).map((category) => (
              <option key={category.category_id} value={category.category_id}>
                {category.category_name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Product image (optional)</span>
          <input className={fieldClass} name="image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" />
          <span className="text-xs text-muted-foreground">JPG, PNG, WEBP, or AVIF · Max 5 MB</span>
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button className={buttonClass} type="submit" disabled={saving}>
            {saving ? "Saving..." : "Add product"}
          </button>
        </div>
      </form>

      {products.length === 0 ? (
        <EmptyState>No products have been added.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Stock</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) =>
                editingProductId === product.product_id ? (
                  <tr key={product.product_id} className="border-t border-border">
                    <td colSpan={6} className="p-3 sm:p-4">
                      <form
                        onSubmit={(event) => void updateProduct(event, product.product_id)}
                        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                      >
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Product name</span>
                          <input className={fieldClass} name="product_name" required maxLength={120} defaultValue={product.product_name} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Unit price (₱)</span>
                          <input className={fieldClass} name="unit_price" type="number" min="0" step="0.01" required defaultValue={product.unit_price} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Reorder level</span>
                          <input className={fieldClass} name="reorder_level" type="number" min="0" step="1" required defaultValue={product.reorder_level} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Description</span>
                          <input className={fieldClass} name="description" maxLength={1000} defaultValue={product.description} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Category</span>
                          <select
                            className={fieldClass}
                            name="category_id"
                            defaultValue={product.category_id ?? ""}
                          >
                            <option value="">Uncategorized</option>
                            {categories.map((category) => (
                              <option key={category.category_id} value={category.category_id}>
                                {category.category_name}{category.is_active ? "" : " (inactive)"}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="space-y-2">
                          <p className="text-sm text-muted-foreground">
                            Current stock: <strong className="text-foreground tabular-nums">{product.current_stock}</strong>
                          </p>
                          <label className="block space-y-1.5">
                            <span className="text-sm font-medium">Add stock quantity</span>
                            <input
                              className={fieldClass}
                              name="additional_stock"
                              type="number"
                              min="0"
                              max="1000000"
                              step="1"
                              defaultValue="0"
                              required
                            />
                            <span className="text-xs text-muted-foreground">
                              Enter the quantity to add. Use 0 to keep the current stock unchanged.
                            </span>
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
                          <button className={buttonClass} type="submit" disabled={saving}>
                            {saving ? "Saving..." : "Save changes"}
                          </button>
                          <button className={secondaryButtonClass} type="button" onClick={() => setEditingProductId(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={product.product_id} className="border-t border-border">
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <ProductImageView
                          imageUrl={getProductImageUrl(supabase, product.image_path)}
                          alt={product.product_name}
                          className="size-12"
                        />
                        <div className="min-w-0">
                          <p className="break-words font-medium">{product.product_name}</p>
                          <p className="text-xs text-muted-foreground">Reorder at {product.reorder_level}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {categories.find((category) => category.category_id === product.category_id)?.category_name ?? "Uncategorized"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{formatCurrency(product.unit_price)}</td>
                    <td className="px-4 py-3 tabular-nums">{product.current_stock}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={product.status ? "active" : "inactive"} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          className={secondaryButtonClass}
                          onClick={() => setEditingProductId(product.product_id)}
                        >
                          Edit
                        </button>
                        <button type="button" className={secondaryButtonClass} onClick={() => void toggleProduct(product)}>
                          {product.status ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderInventory = () => (
    <div className="space-y-5">
      <SectionHeading title="Inventory" description="Record stock-in and stock-out transactions." />
      <form onSubmit={recordStock} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Product</span>
          <select className={fieldClass} name="product_id" required defaultValue="">
            <option value="" disabled>Select product</option>
            {products.map((product) => (
              <option key={product.product_id} value={product.product_id}>{product.product_name}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Transaction</span>
          <select className={fieldClass} name="transaction_type" defaultValue="stock_in">
            <option value="stock_in">Stock in</option>
            <option value="stock_out">Stock out</option>
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Quantity</span>
          <input className={fieldClass} name="quantity" type="number" min="1" step="1" required />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Remarks</span>
          <input className={fieldClass} name="remarks" maxLength={250} placeholder="Optional" />
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button className={buttonClass} type="submit" disabled={saving || products.length === 0}>
            {saving ? "Saving..." : "Record transaction"}
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead className="bg-muted/70 text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Current stock</th>
              <th className="px-4 py-3 font-medium">Reorder level</th>
              <th className="px-4 py-3 font-medium">Last updated</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.product_id} className="border-t border-border">
                <td className="px-4 py-3 font-medium">{product.product_name}</td>
                <td className="px-4 py-3 tabular-nums">{product.current_stock}</td>
                <td className="px-4 py-3 tabular-nums">{product.reorder_level}</td>
                <td className="px-4 py-3 text-muted-foreground">{formatDate(product.updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SectionHeading title="Recent stock transactions" />
      {transactions.length === 0 ? (
        <EmptyState>No stock transactions have been recorded.</EmptyState>
      ) : (
        <div className="space-y-2">
          {transactions.slice(0, 10).map((transaction) => (
            <div key={transaction.stock_transaction_id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{products.find((product) => product.product_id === transaction.product_id)?.product_name ?? "Product"}</p>
                <p className="text-xs text-muted-foreground">{formatDate(transaction.transaction_date)}{transaction.remarks ? ` · ${transaction.remarks}` : ""}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <StatusBadge status={transaction.transaction_type} />
                <strong className="tabular-nums">{transaction.quantity}</strong>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderOrders = () => (
    <div className="space-y-4">
      <SectionHeading title="Orders" description="Review orders and update processing status." />
      {orders.length === 0 ? (
        <EmptyState>No customer orders have been placed.</EmptyState>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const customer = customerForOrder(order);
            const lines = orderDetails.filter((detail) => detail.order_id === order.order_id);
            const closed = ["delivered", "cancelled"].includes(order.order_status);
            return (
              <article key={order.order_id} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">Order #{order.order_no}</p>
                    <p className="mt-1 text-sm">{customer?.customer_name ?? "Customer"}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(order.order_date)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={order.order_status} />
                    <strong>{formatCurrency(order.total_amount)}</strong>
                  </div>
                </div>
                {lines.length > 0 ? (
                  <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
                    {lines.map((line) => (
                      <li key={line.order_detail_id} className="flex justify-between gap-3">
                        <span>{line.quantity} × {products.find((product) => product.product_id === line.product_id)?.product_name ?? "Product"}</span>
                        <span className="shrink-0">{formatCurrency(line.subtotal ?? 0)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!closed ? (
                  <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">Update order status</p>
                    <select
                      aria-label={`Update status for order ${order.order_no}`}
                      className={`${fieldClass} sm:max-w-56`}
                      value=""
                      onChange={(event) => {
                        if (event.target.value) void changeOrderStatus(order.order_id, event.target.value);
                      }}
                    >
                      <option value="" disabled>Choose action</option>
                      {order.order_status === "pending" ? <option value="confirmed">Confirm order</option> : null}
                      {["pending", "confirmed", "processing"].includes(order.order_status) ? <option value="processing">Mark processing</option> : null}
                      <option value="cancelled">Cancel order</option>
                    </select>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderDeliveries = () => (
    <div className="space-y-4">
      <SectionHeading title="Deliveries" description="Assign delivery personnel and monitor recorded delivery status." />
      {deliveries.length === 0 ? (
        <EmptyState>There are no delivery records yet.</EmptyState>
      ) : (
        <div className="space-y-3">
          {deliveries.map((delivery) => {
            const order = orders.find((item) => item.order_id === delivery.order_id);
            const customer = order ? customerForOrder(order) : undefined;
            const assignee = profiles.find((profile) => profile.id === delivery.user_id);
            return (
              <article key={delivery.delivery_id} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">Order #{order?.order_no ?? "—"} · {customer?.customer_name ?? "Customer"}</p>
                    <p className="mt-1 break-words text-sm text-muted-foreground">{delivery.delivery_address}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{delivery.tracking_number}</p>
                  </div>
                  <StatusBadge status={delivery.delivery_status} />
                </div>
                <div className="mt-4 grid gap-3 border-t border-border pt-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <label className="space-y-1.5">
                    <span className="text-sm font-medium">Delivery personnel</span>
                    <select
                      className={fieldClass}
                      value={delivery.user_id ?? ""}
                      onChange={(event) => void assignDelivery(delivery.delivery_id, event.target.value)}
                      disabled={["delivered", "cancelled"].includes(delivery.delivery_status)}
                    >
                      <option value="">Not assigned</option>
                      {deliveryProfiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>{profile.username}</option>
                      ))}
                    </select>
                    <span className="text-xs text-muted-foreground">
                      {assignee ? `Assigned to ${assignee.username}` : "Choose an active delivery account."}
                    </span>
                  </label>
                  <p className="text-sm text-muted-foreground sm:text-right">
                    {formatDate(delivery.delivery_date)}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderDeliveryHistory = () => (
    <div className="space-y-4">
      <SectionHeading
        title="Delivery history"
        description="Auditable delivery status changes from the database."
      />
      {deliveryHistory.length === 0 ? (
        <EmptyState>No delivery status updates have been recorded.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Tracking number</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Status change</th>
                <th className="px-4 py-3 font-medium">Updated by</th>
                <th className="px-4 py-3 font-medium">Date and time</th>
                <th className="px-4 py-3 font-medium">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {deliveryHistory.map((record) => {
                const delivery = deliveries.find((item) => item.delivery_id === record.delivery_id);
                const order = delivery
                  ? orders.find((item) => item.order_id === delivery.order_id)
                  : undefined;
                const actor = profiles.find((profile) => profile.id === record.updated_by);
                return (
                  <tr key={record.delivery_status_history_id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-3 font-medium">
                      {delivery?.tracking_number ?? "Delivery"}
                    </td>
                    <td className="px-4 py-3">{order ? `#${order.order_no}` : "—"}</td>
                    <td className="px-4 py-3">
                      <span className="capitalize">
                        {record.previous_status
                          ? `${record.previous_status.replaceAll("_", " ")} → `
                          : "Created as "}
                        {record.new_status.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3">{actor?.username ?? "System"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {formatDate(record.created_at)}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-muted-foreground">
                      {record.remarks || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderGpsRecords = () => (
    <div className="space-y-4">
      <SectionHeading
        title="GPS location records"
        description="Optional coordinates captured by drivers when they confirm a delivery update. No continuous tracking."
      />
      {locationRecords.length === 0 ? (
        <EmptyState>No device locations have been submitted by delivery personnel.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Tracking number</th>
                <th className="px-4 py-3 font-medium">Driver</th>
                <th className="px-4 py-3 font-medium">Coordinates</th>
                <th className="px-4 py-3 font-medium">Accuracy</th>
                <th className="px-4 py-3 font-medium">Captured at</th>
                <th className="px-4 py-3 font-medium">Map</th>
              </tr>
            </thead>
            <tbody>
              {locationRecords.map((record) => {
                const delivery = deliveries.find((item) => item.delivery_id === record.delivery_id);
                const driver = profiles.find((profile) => profile.id === record.driver_user_id);
                const mapUrl = `https://www.google.com/maps?q=${record.latitude},${record.longitude}`;
                return (
                  <tr key={record.delivery_location_record_id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-3 font-medium">
                      {delivery?.tracking_number ?? "Delivery"}
                    </td>
                    <td className="px-4 py-3">{driver?.username ?? "Delivery personnel"}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                      {record.latitude.toFixed(6)}, {record.longitude.toFixed(6)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {record.accuracy_m === null ? "Not provided" : `±${Math.round(record.accuracy_m)} m`}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {formatDate(record.captured_at)}
                    </td>
                    <td className="px-4 py-3">
                      <a
                        href={mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-primary underline underline-offset-2"
                      >
                        Open map
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderCustomers = () => (
    <div className="space-y-4">
      <SectionHeading title="Customers" description="Customer accounts and contact information." />
      {customers.length === 0 ? (
        <EmptyState>No customers have registered.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[650px] border-collapse text-left text-sm">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Address</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) =>
                editingCustomerId === customer.customer_id ? (
                  <tr key={customer.customer_id} className="border-t border-border">
                    <td colSpan={4} className="p-3 sm:p-4">
                      <form
                        onSubmit={(event) => void updateCustomer(event, customer.customer_id)}
                        className="grid gap-3 sm:grid-cols-2"
                      >
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Customer name</span>
                          <input className={fieldClass} name="customer_name" required maxLength={120} defaultValue={customer.customer_name} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Contact number</span>
                          <input className={fieldClass} name="contact_number" maxLength={30} defaultValue={customer.contact_number ?? ""} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Address</span>
                          <input className={fieldClass} name="address" required maxLength={500} defaultValue={customer.address} />
                        </label>
                        <div className="flex flex-wrap gap-2 sm:col-span-2">
                          <button className={buttonClass} type="submit" disabled={saving}>
                            {saving ? "Saving..." : "Save changes"}
                          </button>
                          <button className={secondaryButtonClass} type="button" onClick={() => setEditingCustomerId(null)}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={customer.customer_id} className="border-t border-border">
                    <td className="px-4 py-3">
                      <p className="font-medium">{customer.customer_name}</p>
                      <button
                        type="button"
                        className="mt-1 text-xs font-medium text-primary underline underline-offset-2"
                        onClick={() => setEditingCustomerId(customer.customer_id)}
                      >
                        Edit details
                      </button>
                    </td>
                    <td className="px-4 py-3">{customer.contact_number ?? "—"}</td>
                    <td className="px-4 py-3">{customer.email ?? "—"}</td>
                    <td className="max-w-xs px-4 py-3 text-muted-foreground">{customer.address || "—"}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const inviteUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const fullName = String(form.get("full_name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const contactNumber = String(form.get("contact_number") ?? "").trim();
    const invitedRole = String(form.get("role") ?? "staff");

    if (fullName.length < 2 || fullName.length > 120) {
      setError("Enter a full name between 2 and 120 characters.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      setError("Enter a valid email address.");
      return;
    }

    if (contactNumber.length > 30) {
      setError("Contact number must be 30 characters or fewer.");
      return;
    }

    if (invitedRole !== "staff" && invitedRole !== "delivery") {
      setError("Choose a staff or delivery account.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const { data, error: inviteError } = await supabase.functions.invoke(
      "admin-create-user",
      {
        body: {
          fullName,
          email,
          contactNumber,
          role: invitedRole,
        },
      },
    );

    if (inviteError || data?.error) {
      let message = data?.error ?? inviteError?.message ?? "Unable to send the invitation.";
      const context = (inviteError as { context?: unknown } | null)?.context;
      if (context instanceof Response) {
        try {
          const payload = await context.clone().json() as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // Keep the original function error when the response is not JSON.
        }
      }
      setError(message);
      setSaving(false);
      return;
    }

    formElement.reset();
    setNotice(`Invitation sent to ${email}. They can set their password from the email link.`);
    await loadData();
    setSaving(false);
  };

  const renderUsers = () => (
    <div className="space-y-5">
      <SectionHeading title="User accounts" description="Invite staff and delivery personnel and manage account access." />

      <form
        onSubmit={inviteUser}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="sm:col-span-2 lg:col-span-4">
          <h3 className="font-semibold">Invite a staff or delivery account</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Supabase sends an email invitation. The recipient sets their own password.
          </p>
        </div>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Full name</span>
          <input
            className={fieldClass}
            name="full_name"
            maxLength={120}
            required
            minLength={2}
            placeholder="Full name"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Email address</span>
          <input
            className={fieldClass}
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            placeholder="name@example.com"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Contact number</span>
          <input
            className={fieldClass}
            name="contact_number"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            placeholder="Optional"
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Account role</span>
          <select className={fieldClass} name="role" defaultValue="staff">
            <option value="staff">Staff</option>
            <option value="delivery">Delivery personnel</option>
          </select>
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button className={buttonClass} type="submit" disabled={saving}>
            {saving ? "Sending invitation..." : "Send invitation"}
          </button>
        </div>
      </form>

      {profiles.length === 0 ? (
        <EmptyState>No user accounts have registered.</EmptyState>
      ) : (
        <div className="space-y-2">
          {profiles.map((profile) => (
            <article key={profile.id} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-words font-medium">{profile.username}</p>
                <p className="text-xs text-muted-foreground">{profile.id}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-[9rem_9rem]">
                <select
                  className={fieldClass}
                  value={profile.role}
                  aria-label={`Role for ${profile.username}`}
                  onChange={(event) => void updateProfile(profile.id, { role: event.target.value as AppRole })}
                  disabled={profile.id === userId}
                >
                  <option value="customer">Customer</option>
                  <option value="staff">Staff</option>
                  <option value="delivery">Delivery</option>
                  <option value="admin">Administrator</option>
                </select>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={profile.id === userId}
                  onClick={() => void updateProfile(profile.id, { status: !profile.status })}
                >
                  {profile.status ? "Deactivate account" : "Activate account"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );

  const renderReports = () => (
    <div className="space-y-6">
      <SectionHeading title="Reports" description="Recorded sales, orders, inventory, and delivery activity." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Delivered sales", value: formatCurrency(deliveredSales) },
          { label: "Total orders", value: String(orders.length) },
          { label: "Active deliveries", value: String(activeDeliveries.length) },
          { label: "Products at reorder level", value: String(lowStockProducts.length) },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-xl font-semibold tabular-nums">{item.value}</p>
          </article>
        ))}
      </div>

      <section className="space-y-3">
        <SectionHeading title="Sales and order records" />
        {orders.length === 0 ? (
          <EmptyState>No order data is available for reporting.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead className="bg-muted/70 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.order_id} className="border-t border-border">
                    <td className="px-4 py-3 font-medium">#{order.order_no}</td>
                    <td className="px-4 py-3">{customerForOrder(order)?.customer_name ?? "Customer"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(order.order_date)}</td>
                    <td className="px-4 py-3"><StatusBadge status={order.order_status} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">{formatCurrency(order.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionHeading title="Inventory report" />
        {products.length === 0 ? (
          <EmptyState>No inventory records are available.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead className="bg-muted/70 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Current stock</th>
                  <th className="px-4 py-3 font-medium">Reorder level</th>
                  <th className="px-4 py-3 font-medium">Stock status</th>
                  <th className="px-4 py-3 font-medium">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.product_id} className="border-t border-border">
                    <td className="px-4 py-3 font-medium">{product.product_name}</td>
                    <td className="px-4 py-3 tabular-nums">{product.current_stock}</td>
                    <td className="px-4 py-3 tabular-nums">{product.reorder_level}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={product.current_stock <= product.reorder_level ? "low_stock" : "in_stock"} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(product.last_stock_updated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionHeading title="Delivery report" />
        {deliveries.length === 0 ? (
          <EmptyState>No delivery records are available.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[620px] border-collapse text-left text-sm">
              <thead className="bg-muted/70 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Tracking number</th>
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Scheduled date</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((delivery) => {
                  const order = orders.find((item) => item.order_id === delivery.order_id);
                  return (
                    <tr key={delivery.delivery_id} className="border-t border-border">
                      <td className="px-4 py-3 font-medium">{delivery.tracking_number}</td>
                      <td className="px-4 py-3">#{order?.order_no ?? "—"}</td>
                      <td className="px-4 py-3">{order ? customerForOrder(order)?.customer_name ?? "Customer" : "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(delivery.delivery_date)}</td>
                      <td className="px-4 py-3"><StatusBadge status={delivery.delivery_status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );

  const activeView = {
    overview: renderOverview,
    products: renderProducts,
    orders: renderOrders,
    inventory: renderInventory,
    deliveries: renderDeliveries,
    deliveryHistory: renderDeliveryHistory,
    gps: renderGpsRecords,
    customers: renderCustomers,
    users: renderUsers,
    reports: renderReports,
  }[section]();

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{role === "admin" ? "Administrator" : "Staff"} workspace</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Welcome, {displayName}
        </h1>
      </header>

      {error ? <Notice message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <nav aria-label="Management sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {visibleSections.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={section === item.id ? "page" : undefined}
            className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium transition ${section === item.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {loading ? <EmptyState>Loading records...</EmptyState> : activeView}
    </div>
  );
}

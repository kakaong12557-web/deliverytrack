"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  getProductImageUrl,
  ProductImageView,
  removeProductImage,
  uploadProductImage,
  validateProductImage,
} from "./product-images";
import { ProductImageUpload } from "./product-image-upload";
import { BusinessIntelligenceDashboard } from "./business-intelligence-dashboard";
import { SupplierProcurement } from "./supplier-procurement";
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
  OrderPayment,
  DeliveryProof,
} from "./types";
import { WorkspaceShell } from "./workspace-shell";
import { DeliveryProofPhotoLink } from "./delivery-proof-photo";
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
  | "reports"
  | "procurement";

type ReportStatusBreakdown = {
  status: string;
  count: number;
  order_value?: number;
};

type AdminDeliveryPerformanceSummary = {
  total_count: number;
  unassigned_count: number;
  overdue_active_count: number;
  scheduled_count: number;
  delivered_count: number;
  failed_count: number;
  delivered_with_schedule_count: number;
  on_time_delivered_count: number;
  late_delivered_count: number;
  on_time_rate: number;
  average_hours_to_completion: number | null;
  status_breakdown: Array<{ status: string; count: number }>;
};

type AdminPaymentReportingSummary = {
  total_count: number;
  payment_count: number;
  refund_count: number;
  total_collected: number;
  total_refunded: number;
  net_collected: number;
  outstanding_balance: number;
  outstanding_order_count: number;
  by_method: Array<{
    method: string;
    entry_type: "payment" | "refund";
    transaction_count: number;
    amount: number;
  }>;
  daily_collections: Array<{
    date: string;
    payment_count: number;
    amount_collected: number;
  }>;
  daily_refunds: Array<{
    date: string;
    refund_count: number;
    amount_refunded: number;
  }>;
};

type AdminReportingSummary = {
  customers: number;
  period: {
    start_date: string;
    end_date: string;
  };
  orders: {
    total_count: number;
    non_cancelled_count: number;
    cancelled_count: number;
    order_value: number;
    all_status_order_value: number;
    average_order_value: number;
    delivered_count: number;
    delivered_order_value: number;
    status_breakdown: ReportStatusBreakdown[];
  };
  daily_order_values: Array<{
    date: string;
    order_count: number;
    order_value: number;
  }>;
  daily_delivered_sales: Array<{
    date: string;
    transaction_count: number;
    sales_value: number;
  }>;
  category_sales: Array<{
    category_id: string;
    category_name: string;
    quantity_sold: number;
    transaction_count: number;
    sales_value: number;
  }>;
  top_products: Array<{
    product_id: string;
    product_name: string;
    quantity_sold: number;
    order_value: number;
  }>;
  deliveries: {
    total_count: number;
    delivered_count: number;
    failed_count: number;
    active_count: number;
    cancelled_count: number;
    completion_rate: number;
    average_hours_to_completion: number | null;
    status_breakdown: Array<{ status: string; count: number }>;
  };
  inventory: {
    active_product_count: number;
    total_stock_units: number;
    low_stock_count: number;
    out_of_stock_count: number;
  };
  stock_movements: {
    stock_in_transactions: number;
    stock_in_quantity: number;
    stock_out_transactions: number;
    stock_out_quantity: number;
  };
};

function toLocalDateTimeInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 16);
}

function getManilaDate(offsetDays = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "0";
  const date = new Date(
    Date.UTC(Number(value("year")), Number(value("month")) - 1, Number(value("day"))),
  );
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function shiftCalendarDate(value: string, offsetDays: number): string {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function getReportPresetRange(preset: "today" | "yesterday" | "thisWeek" | "lastWeek" | "last30Days" | "thisMonth" | "lastMonth" | "thisYear") {
  const endDate = getManilaDate();
  const weekday = new Date(endDate + "T00:00:00Z").getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;

  switch (preset) {
    case "today":
      return { startDate: endDate, endDate };
    case "yesterday": {
      const yesterday = shiftCalendarDate(endDate, -1);
      return { startDate: yesterday, endDate: yesterday };
    }
    case "thisWeek":
      return { startDate: shiftCalendarDate(endDate, mondayOffset), endDate };
    case "lastWeek": {
      const previousSunday = shiftCalendarDate(endDate, mondayOffset - 1);
      return { startDate: shiftCalendarDate(previousSunday, -6), endDate: previousSunday };
    }
    case "last30Days":
      return { startDate: shiftCalendarDate(endDate, -29), endDate };
    case "thisMonth":
      return { startDate: endDate.slice(0, 7) + "-01", endDate };
    case "lastMonth": {
      const lastMonthEnd = shiftCalendarDate(endDate.slice(0, 7) + "-01", -1);
      return { startDate: lastMonthEnd.slice(0, 7) + "-01", endDate: lastMonthEnd };
    }
    case "thisYear":
      return { startDate: endDate.slice(0, 4) + "-01-01", endDate };
  }
}

const sections: { id: Section; label: string }[] = [
  { id: "overview", label: "Dashboard" },
  { id: "products", label: "Products" },
  { id: "customers", label: "Customers" },
  { id: "users", label: "User management" },
  { id: "orders", label: "Orders" },
  { id: "inventory", label: "Inventory" },
  { id: "procurement", label: "Supplier & procurement" },
  { id: "deliveries", label: "Delivery tracking" },
  { id: "deliveryHistory", label: "Delivery history" },
  { id: "gps", label: "GPS location records" },
  { id: "reports", label: "Reports" },
];

export function AdminDashboard({
  userId,
  role,
  displayName,
}: {
  userId: string;
  role: "admin";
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
  const [deliveryProofs, setDeliveryProofs] = useState<DeliveryProof[]>([]);
  const [deliveryScheduleDrafts, setDeliveryScheduleDrafts] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [payments, setPayments] = useState<OrderPayment[]>([]);
  const [stockTransactionTypeFilter, setStockTransactionTypeFilter] = useState("all");
  const [stockTransactionProductFilter, setStockTransactionProductFilter] = useState("all");
  const [stockTransactionSearch, setStockTransactionSearch] = useState("");
  const [stockTransactionVisible, setStockTransactionVisible] = useState(20);
  const [stockTransactionOffset, setStockTransactionOffset] = useState(0);
  const [hasMoreStockTransactions, setHasMoreStockTransactions] = useState(false);
  const [loadingMoreStockTransactions, setLoadingMoreStockTransactions] = useState(false);
  const [savingPaymentOrderId, setSavingPaymentOrderId] = useState<string | null>(null);
  const [paymentReportData, setPaymentReportData] = useState<AdminPaymentReportingSummary | null>(null);
  const [deliveryPerformance, setDeliveryPerformance] = useState<AdminDeliveryPerformanceSummary | null>(null);
  const [deliveryHistory, setDeliveryHistory] = useState<DeliveryStatusHistory[]>([]);
  const [locationRecords, setLocationRecords] = useState<DeliveryLocationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reportStartDate, setReportStartDate] = useState(() => getManilaDate(-29));
  const [reportEndDate, setReportEndDate] = useState(() => getManilaDate());
  const [appliedReportRange, setAppliedReportRange] = useState(() => ({
    startDate: getManilaDate(-29),
    endDate: getManilaDate(),
  }));
  const [reportData, setReportData] = useState<AdminReportingSummary | null>(null);
  const [previousReportData, setPreviousReportData] = useState<AdminReportingSummary | null>(null);
  const [previousPaymentReportData, setPreviousPaymentReportData] = useState<AdminPaymentReportingSummary | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const reportRequestIdRef = useRef(0);
  const reportDataRangeRef = useRef<string | null>(null);

  const loadReportData = useCallback(async (
    startDate: string,
    endDate: string,
    options?: { silent?: boolean },
  ): Promise<boolean> => {
    const requestId = ++reportRequestIdRef.current;
    const requestRangeKey = `${startDate}|${endDate}`;
    // Silent updates are safe only after this exact range has loaded successfully.
    const silent = options?.silent === true && reportDataRangeRef.current === requestRangeKey;

    if (!silent) {
      setReportLoading(true);
      setReportError(null);
    }

    const periodDays =
      (Date.parse(endDate + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / 86400000 + 1;
    const previousEndDate = shiftCalendarDate(startDate, -1);
    const previousStartDate = shiftCalendarDate(previousEndDate, -(periodDays - 1));

    try {
      const [
        orderReportResult,
        paymentReportResult,
        deliveryPerformanceResult,
        previousOrderReportResult,
        previousPaymentReportResult,
      ] = await Promise.all([
        supabase.rpc("get_admin_reporting_summary", {
          p_start_date: startDate,
          p_end_date: endDate,
        }),
        supabase.rpc("get_admin_payment_reporting_summary", {
          p_start_date: startDate,
          p_end_date: endDate,
        }),
        supabase.rpc("get_admin_delivery_performance_summary", {
          p_start_date: startDate,
          p_end_date: endDate,
        }),
        supabase.rpc("get_admin_reporting_summary", {
          p_start_date: previousStartDate,
          p_end_date: previousEndDate,
        }),
        supabase.rpc("get_admin_payment_reporting_summary", {
          p_start_date: previousStartDate,
          p_end_date: previousEndDate,
        }),
      ]);

      // Ignore responses from an older date range or refresh request.
      if (requestId !== reportRequestIdRef.current) return true;

      const reportErrorMessage =
        orderReportResult.error?.message ??
        paymentReportResult.error?.message ??
        deliveryPerformanceResult.error?.message ??
        null;

      if (reportErrorMessage || !orderReportResult.data || !paymentReportResult.data) {
        const message =
          reportErrorMessage ?? "The reporting service returned incomplete data. Please refresh.";

        // During a background refresh, keep the last successful dashboard visible.
        if (!silent) {
          setReportData(null);
          setPaymentReportData(null);
          setDeliveryPerformance(null);
          setPreviousReportData(null);
          setPreviousPaymentReportData(null);
          setReportError(message);
        }
        return false;
      }

      setReportData(orderReportResult.data as unknown as AdminReportingSummary);
      setPaymentReportData(paymentReportResult.data as unknown as AdminPaymentReportingSummary);
      setDeliveryPerformance(
        deliveryPerformanceResult.data as unknown as AdminDeliveryPerformanceSummary,
      );
      setPreviousReportData(
        previousOrderReportResult.error
          ? null
          : previousOrderReportResult.data as unknown as AdminReportingSummary,
      );
      setPreviousPaymentReportData(
        previousPaymentReportResult.error
          ? null
          : previousPaymentReportResult.data as unknown as AdminPaymentReportingSummary,
      );
      reportDataRangeRef.current = requestRangeKey;
      setReportError(null);
      return true;
    } catch (caughtError) {
      if (requestId !== reportRequestIdRef.current) return true;
      if (!silent) {
        setReportData(null);
        setPaymentReportData(null);
        setDeliveryPerformance(null);
        setPreviousReportData(null);
        setPreviousPaymentReportData(null);
        reportDataRangeRef.current = null;
        setReportError(
          caughtError instanceof Error
            ? caughtError.message
            : "Unable to load dashboard reports. Please try again.",
        );
      }
      return false;
    } finally {
      if (requestId === reportRequestIdRef.current && !silent) {
        setReportLoading(false);
      }
    }
  }, [supabase]);

  useEffect(() => {
    if (section === "overview" || section === "reports") {
      void loadReportData(appliedReportRange.startDate, appliedReportRange.endDate);
    }
  }, [
    section,
    appliedReportRange.startDate,
    appliedReportRange.endDate,
    loadReportData,
  ]);

  const refreshReportRange = useCallback(
    async (options?: { silent?: boolean }) =>
      loadReportData(
        appliedReportRange.startDate,
        appliedReportRange.endDate,
        options,
      ),
    [loadReportData, appliedReportRange.startDate, appliedReportRange.endDate],
  );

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
      deliveryProofResult,
      profileResult,
      transactionResult,
      paymentResult,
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
      supabase.from("delivery_proofs").select("*").order("received_at", { ascending: false }).limit(300),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
      supabase.from("stock_transactions").select("*").order("transaction_date", { ascending: false }).range(0, 49),
      supabase.from("order_payments").select("*").order("payment_date", { ascending: false }).limit(500),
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
      deliveryProofResult.error ??
      profileResult.error ??
      transactionResult.error ??
      paymentResult.error ??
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
    setDeliveryProofs(deliveryProofResult.data ?? []);
    setProfiles(profileResult.data ?? []);
    setTransactions(transactionResult.data ?? []);
    setPayments(paymentResult.data ?? []);
    setStockTransactionOffset((transactionResult.data ?? []).length);
    setHasMoreStockTransactions((transactionResult.data ?? []).length === 50);
    setStockTransactionVisible(20);
    setDeliveryHistory(historyResult.data ?? []);
    setLocationRecords(locationResult.data ?? []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Re-read stock figures whenever the administrator opens Inventory.
  // Procurement receipts are saved by the procurement child view, so this
  // keeps the parent dashboard from showing the older in-memory stock snapshot.
  const refreshInventoryData = useCallback(async () => {
    const [productResult, inventoryResult, transactionResult] = await Promise.all([
      supabase.from("products").select("*").order("product_name").limit(200),
      supabase.from("inventory").select("*").limit(500),
      supabase.from("stock_transactions").select("*")
        .order("transaction_date", { ascending: false })
        .range(0, 49),
    ]);

    const refreshError =
      productResult.error ?? inventoryResult.error ?? transactionResult.error;
    if (refreshError) {
      setError(refreshError.message);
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
    setTransactions(transactionResult.data ?? []);
    setStockTransactionOffset((transactionResult.data ?? []).length);
    setHasMoreStockTransactions((transactionResult.data ?? []).length === 50);
  }, [supabase]);

  useEffect(() => {
    if (section === "inventory") {
      void refreshInventoryData();
    }
  }, [section, refreshInventoryData]);

  const activeProducts = products.filter((product) => product.status);
  const lowStockProducts = activeProducts.filter(
    (product) => product.current_stock <= product.reorder_level,
  );
  const outOfStockProducts = activeProducts.filter((product) => product.current_stock === 0);
  const totalStockUnits = activeProducts.reduce(
    (total, product) => total + product.current_stock,
    0,
  );
  const filteredStockTransactions = transactions.filter((transaction) => {
    const matchesType =
      stockTransactionTypeFilter === "all" ||
      transaction.transaction_type === stockTransactionTypeFilter;
    const matchesProduct =
      stockTransactionProductFilter === "all" ||
      transaction.product_id === stockTransactionProductFilter;
    const productName =
      products.find((product) => product.product_id === transaction.product_id)?.product_name ?? "";
    const query = stockTransactionSearch.trim().toLowerCase();
    const matchesSearch =
      !query ||
      productName.toLowerCase().includes(query) ||
      (transaction.remarks ?? "").toLowerCase().includes(query);
    return matchesType && matchesProduct && matchesSearch;
  });
  const visibleStockTransactions = filteredStockTransactions.slice(0, stockTransactionVisible);
  const deliveredSales = orders
    .filter((order) => order.order_status === "delivered")
    .reduce((total, order) => total + order.total_amount, 0);
  const deliveryProfiles = profiles.filter(
    (profile) => profile.role === "delivery" && profile.status,
  );
  // Customer rows are retained for order history, but only active profiles whose
  // current role is "customer" should appear in the customer directory.
  const customerDirectory = customers.filter((customer) => {
    if (!customer.user_id) return false;
    const profile = profiles.find((item) => item.id === customer.user_id);
    return profile?.role === "customer" && profile.status;
  });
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
    const unitsPerBox = Number(form.get("units_per_box"));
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
      !Number.isInteger(unitsPerBox) ||
      unitsPerBox < 1 ||
      unitsPerBox > 1000000 ||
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

      const { data: createdProductId, error: createError } = await supabase.rpc("create_product_with_stock_and_category", {
        p_product_name: name,
        p_description: description,
        p_unit_price: unitPrice,
        p_reorder_level: reorderLevel,
        p_initial_stock: initialStock,
        p_image_path: uploadedImagePath ?? undefined,
        p_category_id: selectedCategoryId ?? undefined,
      });

      if (createError) throw createError;
      if (!createdProductId) throw new Error("The product was created without a returned product ID.");

      const { error: packagingError } = await supabase.rpc("set_product_units_per_box", {
        p_product_id: createdProductId,
        p_units_per_box: unitsPerBox,
      });
      if (packagingError) {
        setError(`Product was created, but its box size could not be saved: ${packagingError.message}`);
        await loadData();
        setSaving(false);
        return;
      }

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
    const unitsPerBox = Number(form.get("units_per_box"));
    const reorderLevel = Number(form.get("reorder_level"));
    const additionalStock = Number(form.get("additional_stock"));
    const selectedCategoryId = String(form.get("category_id") ?? "") || null;
    const selectedImage = form.get("image");
    const imageFile =
      selectedImage instanceof File && selectedImage.size > 0
        ? selectedImage
        : null;
    const currentProduct = products.find((product) => product.product_id === productId);

    if (
      !productName ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !Number.isInteger(unitsPerBox) ||
      unitsPerBox < 1 ||
      unitsPerBox > 1000000 ||
      !Number.isInteger(reorderLevel) ||
      reorderLevel < 0 ||
      !Number.isInteger(additionalStock) ||
      additionalStock < 0 ||
      additionalStock > 1000000
    ) {
      setError("Enter a valid product name, price, reorder level, and stock quantity.");
      return;
    }

    const imageValidationError = validateProductImage(imageFile);
    if (imageValidationError) {
      setError(imageValidationError);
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

    let uploadedImagePath: string | null = null;
    try {
      if (imageFile) {
        uploadedImagePath = await uploadProductImage(supabase, imageFile);
      }

      const { error: updateError } = await supabase.rpc("update_product_and_add_stock_with_category", {
        p_product_id: productId,
        p_product_name: productName,
        p_description: description,
        p_unit_price: unitPrice,
        p_reorder_level: reorderLevel,
        p_additional_stock: additionalStock,
        p_category_id: selectedCategoryId ?? undefined,
      });

      if (updateError) throw updateError;
    } catch (caughtError: unknown) {
      if (uploadedImagePath) {
        try {
          await removeProductImage(supabase, uploadedImagePath);
        } catch {
          setError("Product update failed and the uploaded image could not be cleaned up.");
          setSaving(false);
          return;
        }
      }

      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to update the product.",
      );
      setSaving(false);
      return;
    }

    if (uploadedImagePath) {
      const { error: imageUpdateError } = await supabase
        .from("products")
        .update({ image_path: uploadedImagePath })
        .eq("product_id", productId);

      if (imageUpdateError) {
        try {
          await removeProductImage(supabase, uploadedImagePath);
          setError(`Product details were saved, but the image could not be updated: ${imageUpdateError.message}`);
        } catch {
          setError("Product details were saved, but the image could not be updated or cleaned up.");
        }
        setSaving(false);
        await loadData();
        return;
      }

      if (currentProduct?.image_path) {
        try {
          await removeProductImage(supabase, currentProduct.image_path);
        } catch {
          // The new image is already saved. A failed cleanup only leaves an unused old file.
        }
      }
    }

    const { error: packagingError } = await supabase.rpc("set_product_units_per_box", {
      p_product_id: productId,
      p_units_per_box: unitsPerBox,
    });

    setEditingProductId(null);
    if (packagingError) {
      setError(`Product details were saved, but the box size was not updated: ${packagingError.message}`);
    } else {
      setNotice(
        additionalStock > 0
          ? `Product updated and ${additionalStock} unit(s) added to stock.`
          : "Product updated.",
      );
    }
    await loadData();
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

    const selectedProduct = products.find((product) => product.product_id === productId);
    if (
      !selectedProduct ||
      !["stock_in", "stock_out"].includes(transactionType) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 1_000_000
    ) {
      setError("Select a product and enter a whole-number quantity from 1 to 1,000,000.");
      setSaving(false);
      return;
    }

    if (transactionType === "stock_out" && quantity > selectedProduct.current_stock) {
      setError(
        `Only ${selectedProduct.current_stock} unit(s) of ${selectedProduct.product_name} are currently available.`,
      );
      setSaving(false);
      return;
    }

    if (remarks.length > 250) {
      setError("Remarks must be 250 characters or fewer.");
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

  const loadMoreStockTransactions = async () => {
    if (loadingMoreStockTransactions || !hasMoreStockTransactions) return;

    setLoadingMoreStockTransactions(true);
    const from = stockTransactionOffset;
    const to = from + 49;
    const { data, error: queryError } = await supabase
      .from("stock_transactions")
      .select("*")
      .order("transaction_date", { ascending: false })
      .range(from, to);

    if (queryError) {
      setError(queryError.message);
    } else {
      const nextRows = data ?? [];
      setTransactions((current) => [...current, ...nextRows]);
      setStockTransactionOffset(from + nextRows.length);
      setHasMoreStockTransactions(nextRows.length === 50);
    }

    setLoadingMoreStockTransactions(false);
  };

  const recordOrderPayment = async (
    orderId: string,
    entryType: "payment" | "refund",
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const amount = Number(form.get("amount"));
    const paymentMethod = String(form.get("payment_method") ?? "").trim();
    const referenceNumber = String(form.get("reference_number") ?? "").trim();
    const remarks = String(form.get("remarks") ?? "").trim();
    const order = orders.find((item) => item.order_id === orderId);

    if (!order) {
      setError("The selected order is no longer available.");
      return;
    }

    const orderEntries = payments.filter((payment) => payment.order_id === orderId);
    const alreadyPaid = orderEntries
      .filter((payment) => payment.entry_type === "payment")
      .reduce((total, payment) => total + Number(payment.amount), 0);
    const alreadyRefunded = orderEntries
      .filter((payment) => payment.entry_type === "refund")
      .reduce((total, payment) => total + Number(payment.amount), 0);
    const netReceived = Math.max(0, alreadyPaid - alreadyRefunded);
    const allowedAmount =
      entryType === "payment"
        ? Math.max(0, Number(order.total_amount) - netReceived)
        : netReceived;

    if (entryType === "payment" && order.order_status === "cancelled") {
      setError("Payments cannot be recorded for a cancelled order.");
      return;
    }
    if (entryType === "refund" && order.order_status !== "cancelled") {
      setError("A refund can only be recorded after the order has been cancelled.");
      return;
    }
    if (!Number.isFinite(amount) || amount < 0.01 || amount > allowedAmount) {
      setError(
        entryType === "payment"
          ? `Enter an amount from ₱0.01 up to the outstanding balance of ${formatCurrency(allowedAmount)}.`
          : `Enter an amount from ₱0.01 up to the unrefunded amount of ${formatCurrency(allowedAmount)}.`,
      );
      return;
    }
    if (!paymentMethod || paymentMethod.length < 2 || paymentMethod.length > 40) {
      setError("Choose a valid payment method.");
      return;
    }
    if (referenceNumber.length > 100 || remarks.length > 250) {
      setError("Reference must be 100 characters or fewer and remarks 250 characters or fewer.");
      return;
    }

    setSavingPaymentOrderId(orderId);
    setError(null);
    setNotice(null);

    const { error: paymentError } = await supabase.from("order_payments").insert({
      order_id: orderId,
      entry_type: entryType,
      amount: Number(amount.toFixed(2)),
      payment_method: paymentMethod,
      reference_number: referenceNumber || null,
      remarks: remarks || null,
      recorded_by: userId,
    });

    if (paymentError) {
      setError(paymentError.message);
    } else {
      formElement.reset();
      setNotice(entryType === "payment" ? "Payment receipt recorded." : "Refund recorded.");
      await loadData();
    }

    setSavingPaymentOrderId(null);
  };

  const renderPaymentEntryForm = (
    orderId: string,
    entryType: "payment" | "refund",
    maximumAmount: number,
  ) => (
    <form
      onSubmit={(event) => void recordOrderPayment(orderId, entryType, event)}
      className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      <label className="min-w-0 space-y-1.5">
        <span className="text-sm font-medium">
          {entryType === "payment" ? "Amount received (₱)" : "Amount refunded (₱)"}
        </span>
        <input
          className={fieldClass}
          name="amount"
          type="number"
          min="0.01"
          max={maximumAmount.toFixed(2)}
          step="0.01"
          inputMode="decimal"
          required
        />
        <span className="block text-xs text-muted-foreground">
          Maximum {formatCurrency(maximumAmount)}
        </span>
      </label>
      <label className="min-w-0 space-y-1.5">
        <span className="text-sm font-medium">{entryType === "payment" ? "Payment method" : "Refund method"}</span>
        <select className={fieldClass} name="payment_method" defaultValue="cash" required>
          <option value="cash">Cash</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="gcash">GCash</option>
          <option value="maya">Maya</option>
          <option value="check">Check</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className="min-w-0 space-y-1.5">
        <span className="text-sm font-medium">Reference number</span>
        <input className={fieldClass} name="reference_number" maxLength={100} placeholder="Optional" />
      </label>
      <label className="min-w-0 space-y-1.5">
        <span className="text-sm font-medium">Remarks</span>
        <input className={fieldClass} name="remarks" maxLength={250} placeholder="Optional" />
      </label>
      <div className="sm:col-span-2 xl:col-span-4">
        <button
          type="submit"
          className={buttonClass}
          disabled={savingPaymentOrderId === orderId || maximumAmount <= 0}
        >
          {savingPaymentOrderId === orderId
            ? "Recording..."
            : entryType === "payment"
              ? "Record payment"
              : "Record refund"}
        </button>
      </div>
    </form>
  );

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

  const updateDeliverySchedule = async (deliveryId: string) => {
    const localDateTime = deliveryScheduleDrafts[deliveryId];
    const scheduledAt = localDateTime ? new Date(localDateTime) : null;

    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      setError("Choose a valid delivery date and time.");
      return;
    }
    if (scheduledAt.getTime() < Date.now()) {
      setError("A delivery cannot be scheduled in the past.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const { error: scheduleError } = await supabase.rpc("update_delivery_schedule", {
      p_delivery_id: deliveryId,
      p_delivery_date: scheduledAt.toISOString(),
    });

    if (scheduleError) {
      setError(scheduleError.message);
    } else {
      setDeliveryScheduleDrafts((current) => {
        const next = { ...current };
        delete next[deliveryId];
        return next;
      });
      setNotice("Delivery schedule updated.");
      await loadData();
    }

    setSaving(false);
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

  const renderOverview = () => {
    const recentOrders = orders.slice(0, 3);
    const stockAttention = [...lowStockProducts]
      .sort((a, b) => a.current_stock - b.current_stock)
      .slice(0, 3);

    return (
      <div className="space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">Operations overview</h1>
            <p className="mt-1 text-sm text-muted-foreground">Hawaiian-Philippine Company <span className="px-1.5">•</span> Talisay City, Negros Occidental</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setSection("reports")} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-card-foreground hover:bg-accent">
              Detailed reports <span className="ml-2 text-muted-foreground">↗</span>
            </button>
            <button type="button" onClick={() => setSection("orders")} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90">
              Create order
            </button>
          </div>
        </div>

        {error ? <Notice message={error} /> : null}
        {notice ? <Notice message={notice} tone="success" /> : null}

        <BusinessIntelligenceDashboard
          supabase={supabase}
          range={appliedReportRange}
          onRangeChange={(nextRange) => {
            setReportStartDate(nextRange.startDate);
            setReportEndDate(nextRange.endDate);
            setAppliedReportRange(nextRange);
          }}
          report={reportData}
          paymentReport={paymentReportData}
          previousReport={previousReportData}
          previousPaymentReport={previousPaymentReportData}
          loading={reportLoading}
          onRefresh={refreshReportRange}
        />

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">Stock attention</h2>
              <p className="mt-1 text-xs text-muted-foreground">{lowStockProducts.length} product{lowStockProducts.length === 1 ? "" : "s"} need replenishment</p>
            </div>
            <button type="button" onClick={() => setSection("inventory")} className="shrink-0 text-xs font-semibold text-primary hover:underline">View inventory →</button>
          </div>
          {stockAttention.length ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {stockAttention.map((product) => {
                const out = product.current_stock === 0;
                return (
                  <div key={product.product_id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-card-foreground">{product.product_name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{product.current_stock} units remaining</p>
                    </div>
                    <span className={"shrink-0 rounded-md px-2.5 py-1.5 text-[10px] font-semibold " + (out ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200")}>{out ? "Out of stock" : "Low stock"}</span>
                  </div>
                );
              })}
            </div>
          ) : <div className="py-6 text-center text-sm text-muted-foreground">All active products are above their reorder levels.</div>}
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5">
            <h2 className="text-base font-semibold text-foreground">Recent transactions</h2>
            <button type="button" onClick={() => setSection("orders")} className="text-xs font-semibold text-primary hover:underline">View all transactions →</button>
          </div>
          {recentOrders.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead className="bg-muted/70 text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3 font-medium">Transaction ID</th><th className="px-4 py-3 font-medium">Customer</th><th className="px-4 py-3 font-medium">Date</th><th className="px-4 py-3 font-medium">Amount</th><th className="px-4 py-3 font-medium">Payment status</th><th className="px-4 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {recentOrders.map((order) => {
                    const payment = payments.find((item) => item.order_id === order.order_id && item.entry_type === "payment");
                    const paid = Boolean(payment);
                    return (
                      <tr key={order.order_id} className="text-card-foreground">
                        <td className="whitespace-nowrap px-5 py-4 font-medium text-foreground">#{order.order_no}</td>
                        <td className="px-4 py-4">{customerForOrder(order)?.customer_name ?? "Customer"}</td>
                        <td className="whitespace-nowrap px-4 py-4">{formatDate(order.order_date)}</td>
                        <td className="whitespace-nowrap px-4 py-4 tabular-nums">{formatCurrency(order.total_amount)}</td>
                        <td className="px-4 py-4"><span className={"rounded-md px-2.5 py-1.5 text-[10px] font-semibold " + (paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200")}>{paid ? "Recorded" : "Unpaid"}</span></td>
                        <td className="px-4 py-4"><button type="button" onClick={() => setSection("orders")} className="font-semibold text-primary hover:underline">View details →</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="px-5 pb-5"><EmptyState>No transactions have been recorded yet.</EmptyState></div>}
          <div className="flex flex-wrap justify-between gap-2 border-t border-border px-5 py-3 text-[10px] text-muted-foreground">
            <span>{totalStockUnits.toLocaleString()} units on hand · {deliveries.filter((item) => !["delivered", "failed", "cancelled"].includes(item.delivery_status)).length} active deliveries</span>
            <span>Live system data · Philippine Standard Time (UTC+8)</span>
          </div>
        </section>
      </div>
    );
  };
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
          <span className="text-sm font-medium">Price per unit (₱)</span>
          <input className={fieldClass} name="unit_price" type="number" min="0" step="0.01" required placeholder="0.00" />
        </label>
        <label className="space-y-1.5">
          <span className="text-sm font-medium">Units per box</span>
          <input className={fieldClass} name="units_per_box" type="number" min="1" max="1000000" step="1" defaultValue="1" required />
          <span className="text-xs text-muted-foreground">Set the number of stock units in one box. Use 1 to sell by unit only.</span>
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
        <ProductImageUpload name="image" className="sm:col-span-2 lg:col-span-2" />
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
          <table className="w-full min-w-[940px] border-collapse text-left text-sm">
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
                          <span className="text-sm font-medium">Price per unit (₱)</span>
                          <input className={fieldClass} name="unit_price" type="number" min="0" step="0.01" required defaultValue={product.unit_price} />
                        </label>
                        <label className="space-y-1.5">
                          <span className="text-sm font-medium">Units per box</span>
                          <input className={fieldClass} name="units_per_box" type="number" min="1" max="1000000" step="1" defaultValue={product.units_per_box} required />
                          <span className="text-xs text-muted-foreground">1 = unit only; values above 1 enable box purchasing.</span>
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
                        <ProductImageUpload
                          name="image"
                          currentImageUrl={getProductImageUrl(supabase, product.image_path)}
                          currentImageAlt={product.product_name}
                          className="sm:col-span-2 lg:col-span-2"
                        />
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
      <SectionHeading
        title="Inventory"
        description="Record stock adjustments, monitor reorder levels, and review every recorded stock movement."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Active products", value: activeProducts.length },
          { label: "Units available", value: totalStockUnits },
          { label: "At or below reorder", value: lowStockProducts.length },
          { label: "Out of stock", value: outOfStockProducts.length },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{item.value.toLocaleString()}</p>
          </article>
        ))}
      </div>

      {lowStockProducts.length > 0 ? (
        <section className="rounded-xl border border-amber-300/60 bg-amber-50/60 p-4 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {lowStockProducts.length} product(s) need a stock review
            </p>
            <button
              type="button"
              className="text-sm font-medium underline underline-offset-4"
              onClick={() => setStockTransactionProductFilter("all")}
            >
              View stock list
            </button>
          </div>
          <p className="mt-1 text-sm">
            {outOfStockProducts.length} are out of stock. Products at or below their reorder level are included.
          </p>
        </section>
      ) : null}

      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div>
          <h3 className="font-semibold">Record stock movement</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Stock-out quantities are checked again by the database to prevent negative inventory.
          </p>
        </div>
        <form onSubmit={recordStock} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 space-y-1.5">
            <span className="text-sm font-medium">Product</span>
            <select className={fieldClass} name="product_id" required defaultValue="">
              <option value="" disabled>Select product</option>
              {products.map((product) => (
                <option key={product.product_id} value={product.product_id}>
                  {product.product_name}{product.status ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 space-y-1.5">
            <span className="text-sm font-medium">Movement</span>
            <select className={fieldClass} name="transaction_type" defaultValue="stock_in">
              <option value="stock_in">Stock in</option>
              <option value="stock_out">Stock out</option>
            </select>
          </label>
          <label className="min-w-0 space-y-1.5">
            <span className="text-sm font-medium">Quantity</span>
            <input
              className={fieldClass}
              name="quantity"
              type="number"
              min="1"
              max="1000000"
              step="1"
              inputMode="numeric"
              required
            />
            <span className="block text-xs text-muted-foreground">Whole numbers only · Maximum 1,000,000 per transaction</span>
          </label>
          <label className="min-w-0 space-y-1.5">
            <span className="text-sm font-medium">Remarks</span>
            <input className={fieldClass} name="remarks" maxLength={250} placeholder="Reason or reference (optional)" />
          </label>
          <div className="sm:col-span-2 xl:col-span-4">
            <button className={buttonClass} type="submit" disabled={saving || products.length === 0}>
              {saving ? "Saving..." : "Record stock movement"}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <SectionHeading
          title="Stock on hand"
          description="Current quantities are compared with each product's reorder level."
        />
        {products.length === 0 ? (
          <EmptyState>No products have been added yet.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead className="bg-muted/70 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 text-center font-medium">Current stock</th>
                  <th className="px-4 py-3 text-center font-medium">Reorder level</th>
                  <th className="px-4 py-3 font-medium">Stock status</th>
                  <th className="px-4 py-3 font-medium">Last stock movement</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const status = !product.status
                    ? "Inactive"
                    : product.current_stock === 0
                      ? "Out of stock"
                      : product.current_stock <= product.reorder_level
                        ? "Reorder"
                        : "In stock";
                  const statusClass = !product.status
                    ? "text-muted-foreground"
                    : product.current_stock === 0
                      ? "font-semibold text-destructive"
                      : product.current_stock <= product.reorder_level
                        ? "font-semibold text-amber-700 dark:text-amber-300"
                        : "font-medium text-emerald-700 dark:text-emerald-300";

                  return (
                    <tr key={product.product_id} className="border-t border-border">
                      <td className="px-4 py-3 font-medium">{product.product_name}</td>
                      <td className="px-4 py-3 text-center tabular-nums">{product.current_stock.toLocaleString()}</td>
                      <td className="px-4 py-3 text-center tabular-nums">{product.reorder_level.toLocaleString()}</td>
                      <td className={"px-4 py-3 " + statusClass}>{status}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {product.last_stock_updated ? formatDate(product.last_stock_updated) : "No movement recorded"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <SectionHeading
            title="Stock movement history"
            description="Includes manual adjustments, stock reserved for orders, and restocks from eligible cancellations."
          />
          <p className="mt-1 text-xs text-muted-foreground">
            The history loads newest first in pages of 50. Filters apply to the movements currently loaded.
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <label className="min-w-0">
            <span className="sr-only">Search stock movements</span>
            <input
              className={fieldClass}
              type="search"
              value={stockTransactionSearch}
              onChange={(event) => {
                setStockTransactionSearch(event.target.value);
                setStockTransactionVisible(20);
              }}
              placeholder="Search product or remarks"
            />
          </label>
          <label className="min-w-0">
            <span className="sr-only">Filter by movement type</span>
            <select
              className={fieldClass}
              value={stockTransactionTypeFilter}
              onChange={(event) => {
                setStockTransactionTypeFilter(event.target.value);
                setStockTransactionVisible(20);
              }}
            >
              <option value="all">All movement types</option>
              <option value="stock_in">Stock in</option>
              <option value="stock_out">Stock out</option>
            </select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Filter by product</span>
            <select
              className={fieldClass}
              value={stockTransactionProductFilter}
              onChange={(event) => {
                setStockTransactionProductFilter(event.target.value);
                setStockTransactionVisible(20);
              }}
            >
              <option value="all">All products</option>
              {products.map((product) => (
                <option key={product.product_id} value={product.product_id}>
                  {product.product_name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {transactions.length === 0 ? (
          <EmptyState>No stock movements have been recorded.</EmptyState>
        ) : filteredStockTransactions.length === 0 ? (
          <EmptyState>No stock movements match these filters.</EmptyState>
        ) : (
          <>
            <div className="space-y-2">
              {visibleStockTransactions.map((transaction) => {
                const product = products.find((item) => item.product_id === transaction.product_id);
                const stockIn = transaction.transaction_type === "stock_in";
                return (
                  <article
                    key={transaction.stock_transaction_id}
                    className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{product?.product_name ?? "Product"}</p>
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        {formatDate(transaction.transaction_date)}
                        {transaction.remarks ? " · " + transaction.remarks : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={transaction.transaction_type} />
                      <strong className={"tabular-nums " + (stockIn ? "text-emerald-700 dark:text-emerald-300" : "text-foreground")}>
                        {stockIn ? "+" : "−"}{transaction.quantity.toLocaleString()}
                      </strong>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                Showing {visibleStockTransactions.length} of {filteredStockTransactions.length} loaded movements
              </span>
              {visibleStockTransactions.length < filteredStockTransactions.length ? (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => setStockTransactionVisible((count) => count + 20)}
                >
                  Show more loaded movements
                </button>
              ) : hasMoreStockTransactions ? (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => void loadMoreStockTransactions()}
                  disabled={loadingMoreStockTransactions}
                >
                  {loadingMoreStockTransactions ? "Loading older movements..." : "Load older movements"}
                </button>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );

  const renderOrders = () => (
    <div className="space-y-4">
      <SectionHeading
        title="Orders"
        description="Review order processing, record payments received, record refunds, and see each balance."
      />
      {orders.length === 0 ? (
        <EmptyState>No customer orders have been placed.</EmptyState>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const customer = customerForOrder(order);
            const lines = orderDetails.filter((detail) => detail.order_id === order.order_id);
            const orderPayments = payments.filter((payment) => payment.order_id === order.order_id);
            const totalPaid = orderPayments
              .filter((payment) => payment.entry_type === "payment")
              .reduce((total, payment) => total + Number(payment.amount), 0);
            const totalRefunded = orderPayments
              .filter((payment) => payment.entry_type === "refund")
              .reduce((total, payment) => total + Number(payment.amount), 0);
            const netReceived = Math.max(0, totalPaid - totalRefunded);
            const balance = Math.max(0, Number(order.total_amount) - netReceived);
            const refundDue = Math.max(0, totalPaid - totalRefunded);
            const paymentStatus =
              order.order_status === "cancelled"
                ? refundDue > 0
                  ? "refund_due"
                  : totalRefunded > 0
                    ? "refunded"
                    : "cancelled"
                : balance <= 0
                  ? "paid"
                  : netReceived > 0
                    ? "partially_paid"
                    : "unpaid";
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
                    <strong className="tabular-nums">{formatCurrency(order.total_amount)}</strong>
                  </div>
                </div>

                {lines.length > 0 ? (
                  <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
                    {lines.map((line) => (
                      <li key={line.order_detail_id} className="flex justify-between gap-3">
                        <span>
                          {line.purchase_quantity} {line.purchase_unit === "box" ? `box(es) (${line.units_per_box_snapshot} units each)` : "unit(s)"} × {products.find((product) => product.product_id === line.product_id)?.product_name ?? "Product"}
                        </span>
                        <span className="shrink-0">{formatCurrency(line.subtotal ?? 0)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <section className="mt-4 space-y-3 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">Payment ledger</h3>
                    <StatusBadge status={paymentStatus} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      { label: "Order total", amount: Number(order.total_amount) },
                      { label: "Payments received", amount: totalPaid },
                      { label: "Refunds recorded", amount: totalRefunded },
                      {
                        label: order.order_status === "cancelled" ? "Refund still due" : "Outstanding balance",
                        amount: order.order_status === "cancelled" ? refundDue : balance,
                      },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-muted-foreground">{item.label}</p>
                        <p className="mt-1 font-semibold tabular-nums">{formatCurrency(item.amount)}</p>
                      </div>
                    ))}
                  </div>

                  {orderPayments.length > 0 ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Payment and refund history
                      </p>
                      {orderPayments.map((entry) => (
                        <div
                          key={entry.payment_id}
                          className="flex flex-col gap-1 text-sm sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="font-medium">
                              {entry.entry_type === "refund" ? "Refund" : "Payment"}
                              {" · "}{entry.payment_method.replaceAll("_", " ")}
                              {entry.reference_number ? " · " + entry.reference_number : ""}
                            </p>
                            <p className="break-words text-xs text-muted-foreground">
                              {formatDate(entry.payment_date)}
                              {entry.remarks ? " · " + entry.remarks : ""}
                            </p>
                          </div>
                          <strong className={"shrink-0 tabular-nums " + (entry.entry_type === "refund" ? "text-amber-700 dark:text-amber-300" : "")}>
                            {entry.entry_type === "refund" ? "−" : "+"}{formatCurrency(entry.amount)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No payment entries have been recorded for this order.
                    </p>
                  )}

                  {order.order_status === "cancelled" ? (
                    refundDue > 0 ? (
                      <>
                        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                          Record the amount actually returned to the customer. The original payment receipt remains in the ledger.
                        </p>
                        {renderPaymentEntryForm(order.order_id, "refund", refundDue)}
                      </>
                    ) : (
                      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                        This order is cancelled and has no remaining refund due.
                      </p>
                    )
                  ) : balance > 0 ? (
                    <>
                      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                        Record only amounts actually received by the company. Partial payments are supported.
                      </p>
                      {renderPaymentEntryForm(order.order_id, "payment", balance)}
                    </>
                  ) : (
                    <p className="border-t border-border pt-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Paid in full. The outstanding balance is zero.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    This ledger records receipts and refunds entered by the Administrator. It does not process online payments.
                  </p>
                </section>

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

  const activeDeliveryCount = deliveries.filter((delivery) =>
    ["pending", "assigned", "in_transit"].includes(delivery.delivery_status),
  ).length;
  const unassignedDeliveryCount = deliveries.filter((delivery) =>
    ["pending", "assigned", "in_transit"].includes(delivery.delivery_status) && !delivery.user_id,
  ).length;
  const overdueDeliveryCount = deliveries.filter((delivery) =>
    ["pending", "assigned", "in_transit"].includes(delivery.delivery_status) &&
    delivery.delivery_date !== null &&
    new Date(delivery.delivery_date).getTime() < Date.now(),
  ).length;
  const failedDeliveryCount = deliveries.filter((delivery) => delivery.delivery_status === "failed").length;

  const renderDeliveries = () => (
    <div className="space-y-4">
      <SectionHeading
        title="Deliveries"
        description="Assign delivery personnel, set schedules, and review proof of delivery."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Active deliveries", value: activeDeliveryCount },
          { label: "Unassigned", value: unassignedDeliveryCount },
          { label: "Overdue", value: overdueDeliveryCount },
          { label: "Failed attempts", value: failedDeliveryCount },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{item.value}</p>
          </article>
        ))}
      </div>

      {deliveries.length === 0 ? (
        <EmptyState>There are no delivery records yet.</EmptyState>
      ) : (
        <div className="space-y-3">
          {deliveries.map((delivery) => {
            const order = orders.find((item) => item.order_id === delivery.order_id);
            const customer = order ? customerForOrder(order) : undefined;
            const assignee = profiles.find((profile) => profile.id === delivery.user_id);
            const proof = deliveryProofs.find((item) => item.delivery_id === delivery.delivery_id);
            const closed = ["delivered", "failed", "cancelled"].includes(delivery.delivery_status);
            const started = delivery.delivery_status === "in_transit";
            const scheduleValue =
              deliveryScheduleDrafts[delivery.delivery_id] ??
              toLocalDateTimeInput(delivery.delivery_date);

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

                <div className="mt-4 grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium">Delivery personnel</span>
                      <select
                        className={fieldClass}
                        value={delivery.user_id ?? ""}
                        onChange={(event) => void assignDelivery(delivery.delivery_id, event.target.value)}
                        disabled={closed || started || saving}
                      >
                        <option value="">Not assigned</option>
                        {deliveryProfiles.map((profile) => (
                          <option key={profile.id} value={profile.id}>{profile.username}</option>
                        ))}
                      </select>
                      <span className="block text-xs text-muted-foreground">
                        {assignee ? `Assigned to ${assignee.username}` : "Choose an active delivery account."}
                        {started ? " Reassignment is locked after the driver starts the delivery." : ""}
                      </span>
                    </label>
                  </div>

                  <form
                    className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void updateDeliverySchedule(delivery.delivery_id);
                    }}
                  >
                    <label className="min-w-0 space-y-1.5">
                      <span className="text-sm font-medium">Scheduled date and time</span>
                      <input
                        className={fieldClass}
                        type="datetime-local"
                        value={scheduleValue}
                        min={toLocalDateTimeInput(new Date().toISOString())}
                        onChange={(event) => setDeliveryScheduleDrafts((current) => ({
                          ...current,
                          [delivery.delivery_id]: event.target.value,
                        }))}
                        disabled={closed || saving}
                        required
                      />
                      <span className="block text-xs text-muted-foreground">
                        Current schedule: {formatDate(delivery.delivery_date)}
                      </span>
                    </label>
                    <button
                      type="submit"
                      className={secondaryButtonClass}
                      disabled={closed || saving || !scheduleValue}
                    >
                      {saving ? "Saving..." : "Save schedule"}
                    </button>
                  </form>
                </div>

                {proof ? (
                  <section className="mt-4 space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-sm">Proof of delivery</p>
                      <span className="text-xs text-muted-foreground">{formatDate(proof.received_at)}</span>
                    </div>
                    <p className="text-sm">Received by: <strong>{proof.recipient_name}</strong></p>
                    {proof.proof_notes ? (
                      <p className="break-words text-sm text-muted-foreground">{proof.proof_notes}</p>
                    ) : null}
                    {proof.photo_path ? <DeliveryProofPhotoLink photoPath={proof.photo_path} /> : (
                      <p className="text-xs text-muted-foreground">No photo was attached.</p>
                    )}
                  </section>
                ) : null}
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
                <th className="px-4 py-3 font-medium">Proof of delivery</th>
              </tr>
            </thead>
            <tbody>
              {deliveryHistory.map((record) => {
                const delivery = deliveries.find((item) => item.delivery_id === record.delivery_id);
                const order = delivery
                  ? orders.find((item) => item.order_id === delivery.order_id)
                  : undefined;
                const actor = profiles.find((profile) => profile.id === record.updated_by);
                const proof =
                  record.new_status === "delivered"
                    ? deliveryProofs.find((item) => item.delivery_id === record.delivery_id)
                    : undefined;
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
                    <td className="px-4 py-3">
                      {proof ? (
                        <div className="space-y-1">
                          <p className="text-sm font-medium">{proof.recipient_name}</p>
                          {proof.photo_path ? <DeliveryProofPhotoLink photoPath={proof.photo_path} /> : (
                            <span className="text-xs text-muted-foreground">No photo</span>
                          )}
                        </div>
                      ) : "—"}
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
      <SectionHeading
        title="Customers"
        description="Active customer accounts only. Accounts assigned another role are managed under User Management."
      />
      {customerDirectory.length === 0 ? (
        <EmptyState>No active customer accounts have registered.</EmptyState>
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
              {customerDirectory.map((customer) =>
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
    const invitedRole = String(form.get("role") ?? "delivery");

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

    if (invitedRole !== "delivery") {
      setError("Only delivery personnel accounts can be invited here.");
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

  const removeAccountAccess = async (profile: Profile) => {
    const roleLabel = profile.role === "delivery" ? "delivery personnel" : "customer";
    const confirmed = window.confirm(
      `Remove login access for ${profile.username} (${roleLabel})? They will no longer be able to sign in. Historical orders, deliveries, payments, and audit records will be retained.`,
    );
    if (!confirmed) return;

    setSaving(true);
    setError(null);
    setNotice(null);
    const { data, error: functionError } = await supabase.functions.invoke("admin-remove-account", {
      body: { targetUserId: profile.id },
    });

    if (functionError || data?.error) {
      let message = data?.error ?? functionError?.message ?? "Unable to remove account access.";
      const context = (functionError as { context?: unknown } | null)?.context;
      if (context instanceof Response) {
        try {
          const payload = await context.clone().json() as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // Keep the original function error when the response is not JSON.
        }
      }
      setError(message);
    } else {
      setNotice(`Login access removed for ${profile.username}. Historical records were retained.`);
      await loadData();
    }
    setSaving(false);
  };

  const renderUsers = () => (
    <div className="space-y-5">
      <SectionHeading title="User accounts" description="Invite delivery personnel and manage customer and delivery account access." />

      <form
        onSubmit={inviteUser}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="sm:col-span-2 lg:col-span-4">
          <h3 className="font-semibold">Invite delivery personnel</h3>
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
          <select className={fieldClass} name="role" value="delivery" disabled>
            <option value="delivery">Delivery personnel</option>
          </select>
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button className={buttonClass} type="submit" disabled={saving}>
            {saving ? "Sending invitation..." : "Send invitation"}
          </button>
        </div>
      </form>

      {profiles.filter((profile) => profile.status).length === 0 ? (
        <EmptyState>No active user accounts are available. Removed accounts are kept as inactive history records.</EmptyState>
      ) : (
        <div className="space-y-2">
          {profiles.filter((profile) => profile.status).map((profile) => (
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
                  <option value="delivery">Delivery</option>
                  <option value="admin">Administrator</option>
                </select>
                {profile.role !== "admin" ? (
                  <button
                    type="button"
                    className={secondaryButtonClass + " border-rose-300 text-rose-700 hover:bg-rose-50"}
                    disabled={profile.id === userId || saving || !profile.status}
                    onClick={() => void removeAccountAccess(profile)}
                  >
                    {saving ? "Please wait..." : profile.status ? "Delete account" : "Access removed"}
                  </button>
                ) : (
                  <span className="self-center text-xs text-muted-foreground">Protected administrator</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );

  const applyReportPreset = (
    preset: "today" | "yesterday" | "thisWeek" | "lastWeek" | "last30Days" | "thisMonth" | "lastMonth" | "thisYear",
  ) => {
    const nextRange = getReportPresetRange(preset);
    setReportStartDate(nextRange.startDate);
    setReportEndDate(nextRange.endDate);
    setAppliedReportRange(nextRange);
  };

  const applyCustomReportRange = () => {
    if (!reportStartDate || !reportEndDate) {
      setReportError("Choose both a start date and an end date.");
      return;
    }
    if (reportEndDate < reportStartDate) {
      setReportError("The report end date must be on or after the start date.");
      return;
    }
    const days =
      (Date.parse(`${reportEndDate}T00:00:00Z`) -
        Date.parse(`${reportStartDate}T00:00:00Z`)) /
      86400000;
    if (days > 365) {
      setReportError("Choose a reporting period of 366 days or fewer.");
      return;
    }
    setAppliedReportRange({
      startDate: reportStartDate,
      endDate: reportEndDate,
    });
  };

  const renderReports = () => {
    const report = reportData;
    const maximumDailyOrderValue = Math.max(
      1,
      ...(report?.daily_order_values ?? []).map((item) => item.order_value),
    );
    const maximumDailyCollection = Math.max(
      1,
      ...(paymentReportData?.daily_collections ?? []).map((item) => Number(item.amount_collected)),
    );

    return (
      <div className="space-y-6">
        <SectionHeading
          title="Reports"
          description="Sales value, orders, inventory movement, and delivery performance from recorded Supabase data."
        />

        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div>
            <h3 className="font-semibold">Reporting period</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Dates use Philippine time. Choose a period of up to 366 days.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">From</span>
              <input
                className={fieldClass}
                type="date"
                value={reportStartDate}
                max={reportEndDate || undefined}
                onChange={(event) => setReportStartDate(event.target.value)}
              />
            </label>
            <label className="min-w-0 space-y-1.5">
              <span className="text-sm font-medium">To</span>
              <input
                className={fieldClass}
                type="date"
                value={reportEndDate}
                min={reportStartDate || undefined}
                max={getManilaDate()}
                onChange={(event) => setReportEndDate(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={buttonClass + " sm:col-span-2 xl:col-span-1 xl:self-end"}
              disabled={reportLoading}
              onClick={applyCustomReportRange}
            >
              {reportLoading ? "Loading report..." : "Apply period"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ["today", "Today"],
              ["yesterday", "Yesterday"],
              ["thisWeek", "This Week"],
              ["lastWeek", "Last Week"],
              ["last30Days", "Last 30 days"],
              ["thisMonth", "This Month"],
              ["lastMonth", "Last Month"],
              ["thisYear", "This Year"],
            ].map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                className={secondaryButtonClass}
                disabled={reportLoading}
                onClick={() => applyReportPreset(preset as "today" | "yesterday" | "thisWeek" | "lastWeek" | "last30Days" | "thisMonth" | "lastMonth" | "thisYear")}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={reportLoading}
              onClick={() => {
                const nextRange = { startDate: getManilaDate(-29), endDate: getManilaDate() };
                setReportStartDate(nextRange.startDate);
                setReportEndDate(nextRange.endDate);
                setAppliedReportRange(nextRange);
              }}
            >
              Clear filters
            </button>
          </div>
        </section>

        {reportError ? <Notice message={reportError} /> : null}

        {reportLoading ? (
          <EmptyState>Calculating report from recorded orders, inventory, and deliveries...</EmptyState>
        ) : report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {[
                {
                  label: "Order value · excluding cancelled",
                  value: formatCurrency(report.orders.order_value),
                },
                {
                  label: "Delivered order value",
                  value: formatCurrency(report.orders.delivered_order_value),
                },
                {
                  label: "Net collected",
                  value: formatCurrency(paymentReportData?.net_collected ?? 0),
                },
                {
                  label: "Orders placed",
                  value: String(report.orders.total_count),
                },
                {
                  label: "Delivery completion",
                  value: `${Number(report.deliveries.completion_rate).toFixed(1)}%`,
                },
              ].map((item) => (
                <article key={item.label} className="rounded-xl border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">{item.label}</p>
                  <p className="mt-2 text-xl font-semibold tabular-nums sm:text-2xl">{item.value}</p>
                </article>
              ))}
            </div>

            <p className="text-xs leading-5 text-muted-foreground">
              Report period: {report.period.start_date} to {report.period.end_date}. Order value is based on submitted order totals. Net collections equal manually recorded receipts less manually recorded refunds during the period; no online payment gateway is connected. Cancelled orders are excluded from the primary order value and product ranking.
            </p>

            <section className="space-y-3 rounded-xl border border-border bg-card p-4">
              <SectionHeading
                title="Daily order value"
                description="Non-cancelled order value by order date."
              />
              {report.daily_order_values.length === 0 ? (
                <EmptyState>No order activity is recorded for this period.</EmptyState>
              ) : (
                <div className="overflow-x-auto pb-2">
                  <div className="flex h-56 min-w-max items-end gap-2">
                    {report.daily_order_values.map((day) => {
                      const barHeight =
                        day.order_value > 0
                          ? Math.max(4, (day.order_value / maximumDailyOrderValue) * 100)
                          : 0;
                      return (
                        <div
                          key={day.date}
                          className="flex h-full w-12 flex-col items-center justify-end gap-2"
                          title={`${day.date}: ${formatCurrency(day.order_value)} · ${day.order_count} orders`}
                        >
                          <span className="text-[10px] tabular-nums text-muted-foreground">
                            {day.order_value > 0 ? formatCurrency(day.order_value) : ""}
                          </span>
                          <div className="flex h-36 w-full items-end rounded-t bg-muted">
                            <div
                              className="w-full rounded-t bg-primary"
                              style={{ height: `${barHeight}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {day.date.slice(8, 10)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-4 rounded-xl border border-border bg-card p-4">
              <SectionHeading
                title="Payment collections and refunds"
                description="Receipts and refunds manually entered by the Administrator during the selected period, separate from order value."
              />
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {[
                  { label: "Receipts", value: paymentReportData?.payment_count ?? 0 },
                  { label: "Refunds", value: paymentReportData?.refund_count ?? 0 },
                  {
                    label: "Total collected",
                    value: formatCurrency(paymentReportData?.total_collected ?? 0),
                  },
                  {
                    label: "Total refunded",
                    value: formatCurrency(paymentReportData?.total_refunded ?? 0),
                  },
                  {
                    label: "Net collected",
                    value: formatCurrency(paymentReportData?.net_collected ?? 0),
                  },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">{item.label}</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{item.value}</p>
                  </div>
                ))}
              </div>

              {paymentReportData && paymentReportData.by_method.length > 0 ? (
                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">By payment method</h3>
                    {paymentReportData.by_method.map((item) => (
                      <div key={item.method + "-" + item.entry_type} className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-0">
                        <span className="min-w-0">
                          <span className="capitalize">{item.method.replaceAll("_", " ")}</span>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {item.entry_type === "refund" ? "Refund" : "Payment"}
                          </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          <strong>{formatCurrency(item.amount)}</strong>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {item.transaction_count} entry/entries
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Daily collections</h3>
                    {paymentReportData.daily_collections.length === 0 ? (
                      <EmptyState>No payment receipts were recorded during this period.</EmptyState>
                    ) : (
                      <div className="overflow-x-auto pb-2">
                        <div className="flex h-40 min-w-max items-end gap-2">
                          {paymentReportData.daily_collections.map((day) => {
                            const amount = Number(day.amount_collected);
                            const barHeight =
                              amount > 0 ? Math.max(4, (amount / maximumDailyCollection) * 100) : 0;
                            return (
                              <div
                                key={day.date}
                                className="flex h-full w-12 flex-col items-center justify-end gap-2"
                                title={`${day.date}: ${formatCurrency(amount)} · ${day.payment_count} receipts`}
                              >
                                <span className="text-[10px] tabular-nums text-muted-foreground">
                                  {amount > 0 ? formatCurrency(amount) : ""}
                                </span>
                                <div className="flex h-24 w-full items-end rounded-t bg-muted">
                                  <div
                                    className="w-full rounded-t bg-primary"
                                    style={{ height: `${barHeight}%` }}
                                  />
                                </div>
                                <span className="text-[10px] text-muted-foreground">
                                  {day.date.slice(8, 10)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <EmptyState>No payment receipts have been recorded during this period.</EmptyState>
              )}
            </section>

            <div className="grid gap-4 xl:grid-cols-2">
              <section className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
                <SectionHeading
                  title="Order status summary"
                  description={`${report.orders.non_cancelled_count} non-cancelled orders · average ${formatCurrency(report.orders.average_order_value)}`}
                />
                {report.orders.status_breakdown.length === 0 ? (
                  <EmptyState>No orders in this period.</EmptyState>
                ) : (
                  <div className="space-y-3">
                    {report.orders.status_breakdown.map((item) => {
                      const share =
                        report.orders.total_count > 0
                          ? (item.count / report.orders.total_count) * 100
                          : 0;
                      return (
                        <div key={item.status} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <span className="capitalize">{item.status.replaceAll("_", " ")}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {item.count} · {formatCurrency(item.order_value ?? 0)}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${share}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
                <SectionHeading
                  title="Delivery performance"
                  description="Assignment, overdue schedules, and on-time completion for deliveries created in the selected period."
                />
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "Total deliveries", value: report.deliveries.total_count },
                    { label: "Delivered", value: report.deliveries.delivered_count },
                    { label: "Failed", value: report.deliveries.failed_count },
                    { label: "Active", value: report.deliveries.active_count },
                    { label: "Unassigned", value: deliveryPerformance?.unassigned_count ?? 0 },
                    { label: "Overdue active", value: deliveryPerformance?.overdue_active_count ?? 0 },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg bg-muted/50 p-3">
                      <p className="text-xs text-muted-foreground">{item.label}</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">{item.value}</p>
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Delivery completion rate</p>
                    <p className="text-xl font-semibold tabular-nums">
                      {Number(report.deliveries.completion_rate).toFixed(1)}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">On-time rate</p>
                    <p className="text-xl font-semibold tabular-nums">
                      {deliveryPerformance && deliveryPerformance.delivered_with_schedule_count > 0
                        ? `${Number(deliveryPerformance.on_time_rate).toFixed(1)}%`
                        : "Not available"}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">On-time deliveries</p>
                    <p className="text-sm font-semibold tabular-nums">
                      {deliveryPerformance?.on_time_delivered_count ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Late deliveries</p>
                    <p className="text-sm font-semibold tabular-nums">
                      {deliveryPerformance?.late_delivered_count ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Scheduled deliveries</p>
                    <p className="text-sm font-semibold tabular-nums">
                      {deliveryPerformance?.scheduled_count ?? 0}
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-xs text-muted-foreground">Average time to completion</p>
                    <p className="text-sm font-semibold tabular-nums">
                      {report.deliveries.average_hours_to_completion === null
                        ? "Not available"
                        : `${Number(report.deliveries.average_hours_to_completion).toFixed(1)} hours`}
                    </p>
                  </div>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  On-time rate is calculated only from delivered records with a scheduled date and a recorded completion timestamp. Deliveries without a schedule are not included in that rate.
                </p>
                {report.deliveries.total_count === 0 ? (
                  <p className="text-xs text-muted-foreground">No delivery records were created during this period.</p>
                ) : null}
              </section>
            </div>

            <section className="space-y-3">
              <SectionHeading
                title="Top products"
                description="Ranked by quantity on non-cancelled orders in this period."
              />
              {report.top_products.length === 0 ? (
                <EmptyState>No product sales are recorded for this period.</EmptyState>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                    <thead className="bg-muted/70 text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Product</th>
                        <th className="px-4 py-3 text-right font-medium">Quantity ordered</th>
                        <th className="px-4 py-3 text-right font-medium">Order value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.top_products.map((item) => (
                        <tr key={item.product_id} className="border-t border-border">
                          <td className="px-4 py-3 font-medium">{item.product_name}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{item.quantity_sold}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(item.order_value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="grid gap-4 xl:grid-cols-2">
              <section className="space-y-3 rounded-xl border border-border bg-card p-4">
                <SectionHeading
                  title="Current inventory summary"
                  description="Snapshot of active products at the time the report is generated."
                />
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "Active products", value: report.inventory.active_product_count },
                    { label: "Units in stock", value: report.inventory.total_stock_units },
                    { label: "At or below reorder", value: report.inventory.low_stock_count },
                    { label: "Out of stock", value: report.inventory.out_of_stock_count },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg bg-muted/50 p-3">
                      <p className="text-xs text-muted-foreground">{item.label}</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">{item.value}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-3 rounded-xl border border-border bg-card p-4">
                <SectionHeading
                  title="Stock movement"
                  description="Stock transactions recorded within the selected period."
                />
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">Stock in</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">
                      +{report.stock_movements.stock_in_quantity}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {report.stock_movements.stock_in_transactions} transaction(s)
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">Stock out</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">
                      −{report.stock_movements.stock_out_quantity}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {report.stock_movements.stock_out_transactions} transaction(s)
                    </p>
                  </div>
                </div>
              </section>
            </div>

            <section className="space-y-3">
              <SectionHeading
                title="Recent order records"
                description="Latest order records currently loaded in the management workspace."
              />
              {orders.length === 0 ? (
                <EmptyState>No order records are available.</EmptyState>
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
                      {orders.slice(0, 20).map((order) => (
                        <tr key={order.order_id} className="border-t border-border">
                          <td className="px-4 py-3 font-medium">#{order.order_no}</td>
                          <td className="px-4 py-3">
                            {customerForOrder(order)?.customer_name ?? "Customer"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                            {formatDate(order.order_date)}
                          </td>
                          <td className="px-4 py-3"><StatusBadge status={order.order_status} /></td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {formatCurrency(order.total_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : (
          <EmptyState>Report data is not available for the selected period.</EmptyState>
        )}
      </div>
    );
  };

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
    procurement: () => <SupplierProcurement />,
  }[section]();

  return (
    <WorkspaceShell
      role={role}
      displayName={displayName}
      activeItem={section}
      items={visibleSections}
      onNavigate={(nextSection) => setSection(nextSection as Section)}
    >
      <div className="space-y-5">
        {error ? <Notice message={error} /> : null}
        {notice ? <Notice message={notice} tone="success" /> : null}
        {loading ? <EmptyState>Loading records...</EmptyState> : activeView}
      </div>
    </WorkspaceShell>
  );
}

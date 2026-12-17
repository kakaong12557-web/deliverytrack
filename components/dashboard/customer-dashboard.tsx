"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { Package } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/format";
import { getProductImageUrl, ProductImageView } from "./product-images";
import {
  CustomerProfilePictureField,
  uploadCustomerProfilePicture,
  validateCustomerProfilePicture,
} from "./customer-profile-picture";
import { WorkspaceShell } from "./workspace-shell";
import { DeliveryProofPhotoLink } from "./delivery-proof-photo";
import { CustomerDeliveryProgress } from "./customer-delivery-progress";
import type {
  Customer,
  CustomerOrder,
  SavedDeliveryAddress,
  Delivery,
  OrderDetail,
  ProductCategory,
  ProductWithStock,
  DeliveryStatusHistory,
  DeliveryLocationRecord,
  DeliveryProof,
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

type CustomerView = "products" | "cart" | "checkout" | "confirmation" | "orders" | "orderDetail" | "deliveryStatus" | "account";
type PurchaseUnit = "unit" | "box";

type CartLine = {
  productId: string;
  product: ProductWithStock | null;
  quantity: number;
  purchaseUnit: PurchaseUnit;
  purchaseQuantity: number;
  unitsPerBox: number;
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
  const [deliveryHistory, setDeliveryHistory] = useState<DeliveryStatusHistory[]>([]);
  const [deliveryLocations, setDeliveryLocations] = useState<DeliveryLocationRecord[]>([]);
  const [deliveryProofs, setDeliveryProofs] = useState<DeliveryProof[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileAddress, setProfileAddress] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [profilePictureFile, setProfilePictureFile] = useState<File | null>(null);
  const [profilePictureError, setProfilePictureError] = useState<string | null>(null);
  const [removeProfilePicture, setRemoveProfilePicture] = useState(false);
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedDeliveryAddress[]>([]);
  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressLabel, setAddressLabel] = useState("Home");
  const [addressRecipientName, setAddressRecipientName] = useState("");
  const [addressContactNumber, setAddressContactNumber] = useState("");
  const [addressStreet, setAddressStreet] = useState("");
  const [addressCity, setAddressCity] = useState("");
  const [addressProvince, setAddressProvince] = useState("");
  const [addressIsDefault, setAddressIsDefault] = useState(false);
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);
  const [orderCounts, setOrderCounts] = useState({ pending: 0, completed: 0, cancelled: 0 });
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartPackaging, setCartPackaging] = useState<Record<string, {
    purchaseUnit: PurchaseUnit;
    purchaseQuantity: number;
    unitsPerBox: number;
  }>>({});
  const [catalogPurchaseUnit, setCatalogPurchaseUnit] = useState<Record<string, PurchaseUnit>>({});
  const [catalogPurchaseQuantity, setCatalogPurchaseQuantity] = useState<Record<string, number>>({});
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
      setDeliveryHistory([]);
      setDeliveryLocations([]);
      setDeliveryProofs([]);
      setCart({});
      setCartPackaging({});
      setError("Your customer profile is not available. Contact the administrator.");
      setLoading(false);
      setCartLoading(false);
      return;
    }

    setProfileName(customerRecord.customer_name ?? "");
    setProfileEmail(customerRecord.email ?? "");
    setProfilePhone(customerRecord.contact_number ?? "");
    setProfileAddress(customerRecord.address ?? "");
    setRecipientName(customerRecord.customer_name ?? "");
    setContactNumber(customerRecord.contact_number ?? "");
    const savedAddress = splitSavedAddress(customerRecord.address);
    setAddressLine(savedAddress.addressLine);
    setCity(savedAddress.city);
    setProvince(savedAddress.province);

    const [
      cartIdResult,
      ordersResult,
      addressesResult,
      pendingCountResult,
      completedCountResult,
      cancelledCountResult,
    ] = await Promise.all([
      supabase.rpc("get_or_create_customer_cart"),
      supabase
        .from("customer_orders")
        .select("*")
        .eq("customer_id", customerRecord.customer_id)
        .order("order_date", { ascending: false })
        .limit(50),
      supabase
        .from("customer_saved_addresses")
        .select("*")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("customer_orders")
        .select("order_id", { count: "exact", head: true })
        .eq("customer_id", customerRecord.customer_id)
        .in("order_status", ["pending", "confirmed", "processing", "out_for_delivery"]),
      supabase
        .from("customer_orders")
        .select("order_id", { count: "exact", head: true })
        .eq("customer_id", customerRecord.customer_id)
        .eq("order_status", "delivered"),
      supabase
        .from("customer_orders")
        .select("order_id", { count: "exact", head: true })
        .eq("customer_id", customerRecord.customer_id)
        .eq("order_status", "cancelled"),
    ]);

    if (addressesResult.error) {
      setSavedAddresses([]);
      setError(addressesResult.error.message);
    } else {
      setSavedAddresses(addressesResult.data ?? []);
    }
    const orderCountError =
      pendingCountResult.error ??
      completedCountResult.error ??
      cancelledCountResult.error;
    if (orderCountError) {
      setError(orderCountError.message);
      setOrderCounts({ pending: 0, completed: 0, cancelled: 0 });
    } else {
      setOrderCounts({
        pending: pendingCountResult.count ?? 0,
        completed: completedCountResult.count ?? 0,
        cancelled: cancelledCountResult.count ?? 0,
      });
    }

    if (cartIdResult.error) {
      setError(cartIdResult.error.message);
      setCart({});
      setCartPackaging({});
      setCartLoading(false);
    } else if (!cartIdResult.data) {
      setError("Your saved cart could not be opened. Please refresh the page.");
      setCart({});
      setCartLoading(false);
    } else {
      const cartItemsResult = await supabase
        .from("customer_cart_items")
        .select("product_id,quantity,purchase_unit,purchase_quantity,units_per_box_snapshot")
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
        setCartPackaging(
          Object.fromEntries(
            (cartItemsResult.data ?? []).map((item) => [
              item.product_id,
              {
                purchaseUnit: item.purchase_unit as PurchaseUnit,
                purchaseQuantity: item.purchase_quantity,
                unitsPerBox: item.units_per_box_snapshot,
              },
            ]),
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
        setOrderDetails([]);
        setDeliveries([]);
        setDeliveryHistory([]);
        setDeliveryLocations([]);
      } else {
        const detailRows = detailsResult.data ?? [];
        const deliveryRows = deliveriesResult.data ?? [];
        setOrderDetails(detailRows);
        setDeliveries(deliveryRows);

        const deliveryIds = deliveryRows.map((delivery) => delivery.delivery_id);
        if (deliveryIds.length > 0) {
          const [historyResult, locationResult, proofResult] = await Promise.all([
            supabase
              .from("delivery_status_history")
              .select("*")
              .in("delivery_id", deliveryIds)
              .order("created_at", { ascending: true })
              .limit(500),
            supabase
              .from("delivery_location_records")
              .select("*")
              .in("delivery_id", deliveryIds)
              .order("captured_at", { ascending: false })
              .limit(100),
            supabase
              .from("delivery_proofs")
              .select("*")
              .in("delivery_id", deliveryIds)
              .order("received_at", { ascending: false }),
          ]);

          if (historyResult.error || locationResult.error || proofResult.error) {
            setError(
              historyResult.error?.message ??
                locationResult.error?.message ??
                proofResult.error?.message ??
                "Unable to load delivery tracking history.",
            );
            setDeliveryHistory([]);
            setDeliveryLocations([]);
            setDeliveryProofs([]);
          } else {
            setDeliveryHistory(historyResult.data ?? []);
            setDeliveryLocations(locationResult.data ?? []);
            setDeliveryProofs(proofResult.data ?? []);
          }
        } else {
          setDeliveryHistory([]);
          setDeliveryLocations([]);
          setDeliveryProofs([]);
        }
      }
    } else {
      setOrderDetails([]);
      setDeliveries([]);
      setDeliveryHistory([]);
      setDeliveryLocations([]);
      setDeliveryProofs([]);
    }

    setLoading(false);
  }, [supabase, userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    let active = true;
    const path = customer?.profile_picture_path ?? null;
    if (!path) {
      setProfilePictureUrl(null);
      return;
    }

    void supabase.storage
      .from("customer-profile-pictures")
      .createSignedUrl(path, 60 * 60)
      .then(({ data, error: signedUrlError }) => {
        if (!active) return;
        setProfilePictureUrl(signedUrlError ? null : data?.signedUrl ?? null);
      });

    return () => {
      active = false;
    };
  }, [customer?.profile_picture_path, supabase]);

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
    .map(([productId, quantity]) => {
      const packaging = cartPackaging[productId];
      return {
        productId,
        product: products.find((item) => item.product_id === productId) ?? null,
        quantity,
        purchaseUnit: packaging?.purchaseUnit ?? "unit",
        purchaseQuantity: packaging?.purchaseQuantity ?? quantity,
        unitsPerBox: packaging?.unitsPerBox ?? 1,
      };
    });

  const cartItemCount = cartItems.reduce((total, item) => total + item.purchaseQuantity, 0);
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

  const setCartPurchase = async (
    productId: string,
    purchaseQuantity: number,
    purchaseUnit: PurchaseUnit,
  ) => {
    if (cartUpdatingProductId !== null || cartLoading) return;

    const product = products.find((item) => item.product_id === productId);
    if (purchaseQuantity > 0 && !product) {
      setError("This product is no longer available. Remove it from your cart.");
      return;
    }

    const unitsPerBox = purchaseUnit === "box" ? product?.units_per_box ?? 1 : 1;
    if (purchaseUnit === "box" && unitsPerBox <= 1) {
      setError("Box purchasing is not configured for this product yet.");
      return;
    }

    const baseQuantity = purchaseUnit === "box"
      ? purchaseQuantity * unitsPerBox
      : purchaseQuantity;

    if (purchaseQuantity > 0 && product && baseQuantity > product.current_stock) {
      const available = purchaseUnit === "box"
        ? Math.floor(product.current_stock / unitsPerBox)
        : product.current_stock;
      setError(`Only ${available} ${purchaseUnit === "box" ? "box(es)" : "unit(s)"} of ${product.product_name} are currently available.`);
      return;
    }

    setCartUpdatingProductId(productId);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase.rpc("set_customer_cart_item_packaging", {
      p_product_id: productId,
      p_purchase_quantity: Math.max(0, purchaseQuantity),
      p_purchase_unit: purchaseUnit,
    });

    if (updateError) {
      setError(updateError.message);
      setCartUpdatingProductId(null);
      return;
    }

    setCart((current) => {
      const next = { ...current };
      if (purchaseQuantity <= 0) {
        delete next[productId];
      } else {
        next[productId] = baseQuantity;
      }
      return next;
    });
    setCartPackaging((current) => {
      const next = { ...current };
      if (purchaseQuantity <= 0) {
        delete next[productId];
      } else {
        next[productId] = { purchaseUnit, purchaseQuantity, unitsPerBox };
      }
      return next;
    });
    setCartUpdatingProductId(null);
  };

  const changeQuantity = (product: ProductWithStock, change: number) => {
    const current = cartPackaging[product.product_id] ?? {
      purchaseUnit: "unit" as PurchaseUnit,
      purchaseQuantity: cart[product.product_id] ?? 0,
      unitsPerBox: 1,
    };
    void setCartPurchase(
      product.product_id,
      current.purchaseQuantity + change,
      current.purchaseUnit,
    );
  };

  const addCatalogSelectionToCart = (product: ProductWithStock) => {
    const purchaseUnit = catalogPurchaseUnit[product.product_id] ?? "unit";
    const selectedQuantity = catalogPurchaseQuantity[product.product_id] ?? 1;
    const existing = cartPackaging[product.product_id];
    const nextQuantity = existing?.purchaseUnit === purchaseUnit
      ? existing.purchaseQuantity + selectedQuantity
      : selectedQuantity;
    void setCartPurchase(product.product_id, nextQuantity, purchaseUnit);
  };

  const removeCartItem = (productId: string) => {
    const current = cartPackaging[productId];
    void setCartPurchase(productId, 0, current?.purchaseUnit ?? "unit");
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
    setCartPackaging({});
    setConfirmedDetails(false);
    setDeliveryNotes("");
    setView("confirmation");
    setSubmitting(false);
    await loadData();
  };

  const saveCustomerProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileError(null);
    setProfileNotice(null);

    if (!customer) {
      setProfileError("Your customer profile is not available.");
      return;
    }
    if (profileName.trim().length < 2) {
      setProfileError("Enter your full name.");
      return;
    }
    if (profilePhone.replace(/\D/g, "").length < 7) {
      setProfileError("Enter a valid contact number.");
      return;
    }

    const addressParts = profileAddress
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (
      addressParts.length < 3 ||
      addressParts[0].length < 5 ||
      addressParts[addressParts.length - 2].length < 2 ||
      addressParts[addressParts.length - 1].length < 2
    ) {
      setProfileError(
        "Enter the street or barangay, city or municipality, and province, separated by commas.",
      );
      return;
    }

    const imageError = validateCustomerProfilePicture(profilePictureFile);
    if (imageError || profilePictureError) {
      setProfileError(imageError ?? profilePictureError ?? "Choose a valid profile picture.");
      return;
    }

    setProfileSaving(true);
    let uploadedPicturePath: string | null = null;
    const oldPicturePath = customer.profile_picture_path ?? null;

    try {
      if (profilePictureFile) {
        uploadedPicturePath = await uploadCustomerProfilePicture(supabase, userId, profilePictureFile);
      }

      const updates: {
        customer_name: string;
        contact_number: string;
        address: string;
        profile_picture_path?: string | null;
      } = {
        customer_name: profileName.trim(),
        contact_number: profilePhone.trim(),
        address: profileAddress.trim(),
      };
      if (uploadedPicturePath) updates.profile_picture_path = uploadedPicturePath;
      else if (removeProfilePicture) updates.profile_picture_path = null;

      const { data, error: updateError } = await supabase
        .from("customers")
        .update(updates)
        .eq("customer_id", customer.customer_id)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

      if (updateError || !data) {
        throw new Error(updateError?.message ?? "Your profile could not be updated. Please try again.");
      }

      const defaultSavedAddress = savedAddresses.find((address) => address.is_default);
      const parsedAddress = splitSavedAddress(profileAddress.trim());
      const syncedAddress = {
        recipient_name: profileName.trim(),
        contact_number: profilePhone.trim(),
        address_line: parsedAddress.addressLine,
        city: parsedAddress.city,
        province: parsedAddress.province,
        updated_at: new Date().toISOString(),
      };

      let addressSyncError: string | null = null;
      if (defaultSavedAddress) {
        const { error: syncError } = await supabase
          .from("customer_saved_addresses")
          .update(syncedAddress)
          .eq("address_id", defaultSavedAddress.address_id)
          .eq("user_id", userId);
        addressSyncError = syncError?.message ?? null;
      } else {
        const { data: insertedAddress, error: insertAddressError } = await supabase
          .from("customer_saved_addresses")
          .insert({ user_id: userId, label: "Home", ...syncedAddress, is_default: false })
          .select("address_id")
          .maybeSingle();
        if (insertAddressError || !insertedAddress) {
          addressSyncError = insertAddressError?.message ?? "The default saved address could not be created.";
        } else {
          const { error: defaultError } = await supabase.rpc("set_default_customer_address", {
            p_address_id: insertedAddress.address_id,
          });
          addressSyncError = defaultError?.message ?? null;
        }
      }

      let pictureCleanupWarning: string | null = null;
      if ((uploadedPicturePath || removeProfilePicture) && oldPicturePath) {
        const { error: removalError } = await supabase.storage
          .from("customer-profile-pictures")
          .remove([oldPicturePath]);
        if (removalError) {
          pictureCleanupWarning = "Your profile was saved, but the previous profile picture could not be removed.";
        }
      }

      setCustomer(data);
      setProfileName(data.customer_name);
      setProfilePhone(data.contact_number ?? "");
      setProfileAddress(data.address);
      setRecipientName(data.customer_name);
      setContactNumber(data.contact_number ?? "");
      const savedAddress = splitSavedAddress(data.address);
      setAddressLine(savedAddress.addressLine);
      setCity(savedAddress.city);
      setProvince(savedAddress.province);
      setProfilePictureFile(null);
      setProfilePictureError(null);
      setRemoveProfilePicture(false);
      setIsEditingProfile(false);

      if (addressSyncError) {
        setProfileError(`Your profile was saved, but your default saved address could not be synchronized: ${addressSyncError}`);
      } else {
        setProfileNotice(pictureCleanupWarning ?? "Your profile and default delivery information have been saved.");
      }
      await loadData();
    } catch (caughtError: unknown) {
      if (uploadedPicturePath) {
        await supabase.storage.from("customer-profile-pictures").remove([uploadedPicturePath]);
      }
      setProfileError(caughtError instanceof Error ? caughtError.message : "Your profile could not be updated. Please try again.");
    } finally {
      setProfileSaving(false);
    }
  };

  const cancelProfileEdit = () => {
    setProfileName(customer?.customer_name ?? "");
    setProfilePhone(customer?.contact_number ?? "");
    setProfileAddress(customer?.address ?? "");
    setProfilePictureFile(null);
    setProfilePictureError(null);
    setRemoveProfilePicture(false);
    setProfileError(null);
    setIsEditingProfile(false);
  };

  const openAddressForm = (address?: SavedDeliveryAddress) => {
    setAddressError(null);
    setAddressNotice(null);
    setEditingAddressId(address?.address_id ?? null);
    setAddressLabel(address?.label ?? "Home");
    setAddressRecipientName(address?.recipient_name ?? customer?.customer_name ?? "");
    setAddressContactNumber(address?.contact_number ?? customer?.contact_number ?? "");
    setAddressStreet(address?.address_line ?? "");
    setAddressCity(address?.city ?? "");
    setAddressProvince(address?.province ?? "");
    setAddressIsDefault(address?.is_default ?? savedAddresses.length === 0);
    setAddressFormOpen(true);
  };

  const saveSavedAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddressError(null);
    setAddressNotice(null);

    if (!addressLabel.trim() || addressLabel.trim().length > 40) {
      setAddressError("Enter an address label between 1 and 40 characters.");
      return;
    }
    if (addressRecipientName.trim().length < 2) {
      setAddressError("Enter the recipient's full name.");
      return;
    }
    if (addressContactNumber.replace(/\D/g, "").length < 7) {
      setAddressError("Enter a valid contact number.");
      return;
    }
    if (addressStreet.trim().length < 5 || addressCity.trim().length < 2 || addressProvince.trim().length < 2) {
      setAddressError("Complete the street or barangay, city or municipality, and province.");
      return;
    }

    setAddressSaving(true);
    const addressValues = {
      label: addressLabel.trim(),
      recipient_name: addressRecipientName.trim(),
      contact_number: addressContactNumber.trim(),
      address_line: addressStreet.trim(),
      city: addressCity.trim(),
      province: addressProvince.trim(),
      updated_at: new Date().toISOString(),
    };

    let addressId: string | null = null;
    if (editingAddressId) {
      const { data, error: updateError } = await supabase
        .from("customer_saved_addresses")
        .update(addressValues)
        .eq("address_id", editingAddressId)
        .eq("user_id", userId)
        .select("address_id")
        .maybeSingle();
      if (updateError || !data) {
        setAddressError(updateError?.message ?? "The address could not be updated.");
        setAddressSaving(false);
        return;
      }
      addressId = data.address_id;
    } else {
      const { data, error: insertError } = await supabase
        .from("customer_saved_addresses")
        .insert({ user_id: userId, ...addressValues, is_default: false })
        .select("address_id")
        .maybeSingle();
      if (insertError || !data) {
        setAddressError(insertError?.message ?? "The address could not be saved.");
        setAddressSaving(false);
        return;
      }
      addressId = data.address_id;
    }

    if (addressId && (addressIsDefault || savedAddresses.length === 0)) {
      const { error: defaultError } = await supabase.rpc("set_default_customer_address", {
        p_address_id: addressId,
      });
      if (defaultError) {
        setAddressError(`The address was saved, but could not be set as default: ${defaultError.message}`);
        setAddressSaving(false);
        await loadData();
        return;
      }
    }

    setAddressFormOpen(false);
    setEditingAddressId(null);
    setAddressNotice(editingAddressId ? "Saved address updated." : "Saved address added.");
    await loadData();
    setAddressSaving(false);
  };

  const setDefaultAddress = async (addressId: string) => {
    setAddressSaving(true);
    setAddressError(null);
    setAddressNotice(null);
    const { error: defaultError } = await supabase.rpc("set_default_customer_address", {
      p_address_id: addressId,
    });
    if (defaultError) setAddressError(defaultError.message);
    else {
      setAddressNotice("Default delivery address updated.");
      await loadData();
    }
    setAddressSaving(false);
  };

  const deleteSavedAddress = async (address: SavedDeliveryAddress) => {
    if (!window.confirm(`Delete the saved address labeled "${address.label}"?`)) return;
    setAddressSaving(true);
    setAddressError(null);
    setAddressNotice(null);

    const { error: deleteError } = await supabase
      .from("customer_saved_addresses")
      .delete()
      .eq("address_id", address.address_id)
      .eq("user_id", userId);

    if (deleteError) {
      setAddressError(deleteError.message);
      setAddressSaving(false);
      return;
    }

    if (address.is_default) {
      const nextAddress = savedAddresses.find((item) => item.address_id !== address.address_id);
      if (nextAddress) {
        const { error: defaultError } = await supabase.rpc("set_default_customer_address", {
          p_address_id: nextAddress.address_id,
        });
        if (defaultError) setAddressError(defaultError.message);
      } else {
        await supabase.from("customers").update({ address: "" }).eq("user_id", userId);
      }
    }

    setAddressNotice("Saved address deleted.");
    await loadData();
    setAddressSaving(false);
  };
  const selectedOrder =
    orders.find((order) => order.order_id === selectedOrderId) ??
    orders.find((order) => deliveries.some((delivery) => delivery.order_id === order.order_id)) ??
    orders[0] ??
    null;
  const selectedDelivery = selectedOrder
    ? deliveries.find((delivery) => delivery.order_id === selectedOrder.order_id) ?? null
    : null;
  const selectedOrderLines = selectedOrder
    ? orderDetails.filter((line) => line.order_id === selectedOrder.order_id)
    : [];
  const selectedDeliveryHistory = selectedDelivery
    ? deliveryHistory.filter((record) => record.delivery_id === selectedDelivery.delivery_id)
    : [];
  const selectedDeliveryLocations = selectedDelivery
    ? deliveryLocations.filter((record) => record.delivery_id === selectedDelivery.delivery_id)
    : [];
  const latestRecordedLocation = selectedDeliveryLocations[0] ?? null;
  const selectedDeliveryProof = selectedDelivery
    ? deliveryProofs.find((proof) => proof.delivery_id === selectedDelivery.delivery_id) ?? null
    : null;

  const orderStatuses = Array.from(new Set(orders.map((order) => order.order_status)));
  const filteredOrders =
    orderStatusFilter === "all"
      ? orders
      : orders.filter((order) => order.order_status === orderStatusFilter);

  const navigationItems = [
    { id: "products", label: "Products" },
    { id: "cart", label: "My Cart (" + cartItemCount + ")" },
    { id: "orders", label: "My Orders" },
    { id: "deliveryStatus", label: "Delivery Status" },
    { id: "account", label: "My Account" },
  ];
  const activeNavigationItem =
    view === "orders" || view === "orderDetail" || view === "confirmation"
      ? "orders"
      : view === "deliveryStatus"
        ? "deliveryStatus"
        : view === "account"
          ? "account"
          : view === "cart" || view === "checkout"
            ? "cart"
            : "products";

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
            const selectedUnit = catalogPurchaseUnit[product.product_id] ?? "unit";
            const selectedQuantity = catalogPurchaseQuantity[product.product_id] ?? 1;
            const unitsPerSelected = selectedUnit === "box" ? product.units_per_box : 1;
            const baseQuantity = selectedQuantity * unitsPerSelected;
            const maxAvailable = Math.floor(product.current_stock / unitsPerSelected);
            const existingPackaging = cartPackaging[product.product_id];
            const canAddSelection = product.current_stock > 0 && selectedQuantity > 0 &&
              baseQuantity <= product.current_stock && maxAvailable > 0;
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
                    {formatCurrency(product.unit_price)} <span className="text-xs font-normal text-muted-foreground">per unit</span>
                  </p>
                  {product.units_per_box > 1 ? (
                    <p className="mt-1 text-sm font-medium text-primary">
                      {formatCurrency(product.unit_price * product.units_per_box)} per box
                      <span className="ml-1 text-xs font-normal text-muted-foreground">({product.units_per_box} units)</span>
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {product.current_stock > 0
                      ? `${product.current_stock} stock unit(s) available`
                      : "Out of stock"}
                    {product.units_per_box > 1
                      ? ` · ${Math.floor(product.current_stock / product.units_per_box)} box(es)`
                      : ""}
                  </p>
                </div>
                <div className="mt-4 grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <label className="min-w-0 space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Buy by</span>
                    <select
                      className={fieldClass}
                      value={selectedUnit}
                      onChange={(event) => setCatalogPurchaseUnit((current) => ({
                        ...current,
                        [product.product_id]: event.target.value as PurchaseUnit,
                      }))}
                    >
                      <option value="unit">Unit</option>
                      {product.units_per_box > 1 ? (
                        <option value="box">Box ({product.units_per_box} units)</option>
                      ) : null}
                    </select>
                  </label>
                  <label className="min-w-0 space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Quantity</span>
                    <input
                      className={fieldClass}
                      type="number"
                      min="1"
                      max={Math.max(1, maxAvailable)}
                      step="1"
                      inputMode="numeric"
                      value={selectedQuantity}
                      onChange={(event) => setCatalogPurchaseQuantity((current) => ({
                        ...current,
                        [product.product_id]: Math.max(1, Number(event.target.value) || 1),
                      }))}
                    />
                  </label>
                </div>
                {existingPackaging ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    In cart: {existingPackaging.purchaseQuantity} {existingPackaging.purchaseUnit === "box" ? "box(es)" : "unit(s)"}
                  </p>
                ) : null}
                <button
                  type="button"
                  className={secondaryButtonClass + " mt-3 w-full"}
                  disabled={!canAddSelection || cartLoading || cartUpdatingProductId !== null}
                  onClick={() => addCatalogSelectionToCart(product)}
                >
                  {product.current_stock === 0
                    ? "Out of stock"
                    : existingPackaging
                      ? "Update cart quantity"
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
                        <p className="mt-2 text-sm">
                          {formatCurrency(product.unit_price * (item.purchaseUnit === "box" ? item.unitsPerBox : 1))}
                          {item.purchaseUnit === "box" ? " per box" : " per unit"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {product.current_stock} stock unit(s) available
                          {item.purchaseUnit === "box" ? ` · ${Math.floor(product.current_stock / item.unitsPerBox)} box(es)` : ""}
                        </p>
                        {item.purchaseUnit === "box" ? (
                          <p className="mt-1 text-xs text-muted-foreground">Each box contains {item.unitsPerBox} units.</p>
                        ) : null}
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
                        onClick={() => product && changeQuantity(product, -1)}
                      >
                        −
                      </button>
                      <span className="min-w-12 text-center text-sm tabular-nums">
                        {item.purchaseQuantity} {item.purchaseUnit === "box" ? "box(es)" : "unit(s)"}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        className="grid size-8 place-items-center rounded hover:bg-muted disabled:opacity-50"
                        disabled={
                          cartUpdatingProductId !== null ||
                          !product ||
                          item.purchaseQuantity >= (item.purchaseUnit === "box"
                            ? Math.floor(product.current_stock / item.unitsPerBox)
                            : product.current_stock)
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
                    {item.product?.product_name ?? "Unavailable product"} × {item.purchaseQuantity} {item.purchaseUnit === "box" ? "box(es)" : "unit(s)"}
                  </span>
                  <span className="shrink-0 font-medium">
                    {item.product ? formatCurrency(item.product.unit_price * item.quantity) : "—"}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-sm font-medium">Total · {cartItemCount} selected package(s)</span>
              <strong className="text-lg tabular-nums">{formatCurrency(cartTotal)}</strong>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              Orders are reviewed by the Administrator, who confirms product availability and delivery arrangements.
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
          description="Confirm your delivery information before submitting the order."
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
                  {item.product?.product_name ?? "Unavailable product"} × {item.purchaseQuantity} {item.purchaseUnit === "box" ? "box(es)" : "unit(s)"}
                </span>
                <span className="shrink-0 font-medium">
                  {item.product ? formatCurrency(item.product.unit_price * item.quantity) : "—"}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-border pt-3">
            <span className="text-sm font-medium">Total · {cartItemCount} selected package(s)</span>
            <strong className="text-lg tabular-nums">{formatCurrency(cartTotal)}</strong>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            The Administrator will confirm product availability and your requested delivery schedule.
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
      <SectionHeading
        title="My orders"
        description="Review your orders, item details, and latest recorded delivery updates."
      />

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <label className="block min-w-0">
          <span className="sr-only">Filter orders by status</span>
          <select
            className={fieldClass}
            value={orderStatusFilter}
            onChange={(event) => setOrderStatusFilter(event.target.value)}
          >
            <option value="all">All statuses</option>
            {orderStatuses.map((status) => (
              <option key={status} value={status}>
                {status.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <div className="flex min-h-10 items-center text-sm text-muted-foreground sm:justify-end">
          Showing {filteredOrders.length} of {orders.length} orders
        </div>
      </div>

      {loading ? (
        <EmptyState>Loading orders...</EmptyState>
      ) : filteredOrders.length === 0 ? (
        <EmptyState>
          {orders.length === 0
            ? "You have not placed an order yet."
            : "No orders match the selected status."}
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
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
                      Placed {formatDate(order.order_date)}
                    </p>
                    {delivery?.delivery_date ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Scheduled delivery: {formatDate(delivery.delivery_date)}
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
                    {lines.length} item line{lines.length === 1 ? "" : "s"}
                    {delivery?.tracking_number ? " · " + delivery.tracking_number : ""}
                  </p>
                  <strong className="tabular-nums">{formatCurrency(order.total_amount)}</strong>
                </div>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:justify-end">
                  {delivery ? (
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        setSelectedOrderId(order.order_id);
                        setView("deliveryStatus");
                      }}
                    >
                      Track delivery
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => {
                      setSelectedOrderId(order.order_id);
                      setView("orderDetail");
                    }}
                  >
                    View details
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderOrderDetail = (deliveryView = false) => {
    if (!selectedOrder) {
      return (
        <section className="space-y-4">
          <SectionHeading
            title={deliveryView ? "Delivery status" : "Order details"}
            description="Your order and delivery information will appear here."
          />
          <EmptyState>You do not have an order to display yet.</EmptyState>
          <button type="button" className={secondaryButtonClass} onClick={() => setView("orders")}>
            Back to My Orders
          </button>
        </section>
      );
    }

    return (
      <section className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <button
              type="button"
              className="mb-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => setView("orders")}
            >
              ← Back to My Orders
            </button>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Customer portal
            </p>
            <h2 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              Order #{selectedOrder.order_no}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Placed {formatDate(selectedOrder.order_date)} · {selectedOrderLines.length} item line(s)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={selectedOrder.order_status} />
            {selectedDelivery ? <StatusBadge status={selectedDelivery.delivery_status} /> : null}
          </div>
        </div>

        {selectedDelivery ? (
          <CustomerDeliveryProgress
            key={selectedDelivery.delivery_id}
            orderDate={selectedOrder.order_date}
            delivery={selectedDelivery}
            history={selectedDeliveryHistory}
          />
        ) : (
          <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Package size={19} />
            </span>
            <div>
              <p className="font-semibold">Delivery has not been assigned yet.</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Your order is still being processed. Tracking information will appear after the Administrator creates a delivery record.
              </p>
            </div>
          </div>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
          <section className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
            <SectionHeading title="Order items" description="Products, quantities, and prices recorded for this order." />
            {selectedOrderLines.length === 0 ? (
              <EmptyState>No item details are available for this order.</EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[440px] text-left text-sm">
                  <thead className="border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Product</th>
                      <th className="py-2 px-3 text-right font-medium">Package qty</th>
                      <th className="py-2 px-3 text-right font-medium">Price / package</th>
                      <th className="py-2 pl-3 text-right font-medium">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrderLines.map((line) => {
                      const product = products.find((item) => item.product_id === line.product_id);
                      return (
                        <tr key={line.order_detail_id} className="border-b border-border last:border-0">
                          <td className="py-3 pr-3 font-medium">
                            {product?.product_name ?? "Product no longer available"}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {line.purchase_quantity} {line.purchase_unit === "box" ? "box(es)" : "unit(s)"}
                            {line.purchase_unit === "box" ? (
                              <span className="block text-xs text-muted-foreground">{line.units_per_box_snapshot} units per box</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {formatCurrency(line.unit_price * (line.purchase_unit === "box" ? line.units_per_box_snapshot : 1))}
                          </td>
                          <td className="py-3 pl-3 text-right tabular-nums">
                            {formatCurrency(line.subtotal ?? line.unit_price * line.quantity)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="font-medium">Order total</span>
              <strong className="text-lg tabular-nums">{formatCurrency(selectedOrder.total_amount)}</strong>
            </div>
            <p className="text-xs text-muted-foreground">
              This is the total value of the products included in your order.
            </p>
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
            <SectionHeading title="Delivery information" />
            {selectedDelivery ? (
              <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Reference</dt>
                <dd className="break-all font-medium">{selectedDelivery.tracking_number}</dd>
                <dt className="text-muted-foreground">Status</dt>
                <dd className="capitalize">{selectedDelivery.delivery_status.replaceAll("_", " ")}</dd>
                <dt className="text-muted-foreground">Scheduled</dt>
                <dd>{selectedDelivery.delivery_date ? formatDate(selectedDelivery.delivery_date) : "Not scheduled"}</dd>
                <dt className="text-muted-foreground">Address</dt>
                <dd className="break-words">{selectedDelivery.delivery_address}</dd>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                Delivery information will appear when the Administrator creates a delivery record for this order.
              </p>
            )}
            {selectedDelivery?.remarks ? (
              <div className="rounded-lg bg-muted/60 p-3">
                <p className="text-xs font-semibold text-muted-foreground">Delivery note</p>
                <p className="mt-1 break-words text-sm">{selectedDelivery.remarks}</p>
              </div>
            ) : null}
          </section>
        </div>

        {selectedDelivery?.delivery_status === "delivered" ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
            <SectionHeading
              title="Proof of delivery"
              description="Completion details recorded by the assigned delivery personnel."
            />
            {selectedDeliveryProof ? (
              <div className="space-y-2">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Received by</p>
                    <p className="mt-1 font-semibold">{selectedDeliveryProof.recipient_name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Confirmed at</p>
                    <p className="mt-1 font-semibold">{formatDate(selectedDeliveryProof.received_at)}</p>
                  </div>
                </div>
                {selectedDeliveryProof.proof_notes ? (
                  <p className="break-words rounded-lg bg-muted/50 p-3 text-sm">
                    {selectedDeliveryProof.proof_notes}
                  </p>
                ) : null}
                {selectedDeliveryProof.photo_path ? (
                  <DeliveryProofPhotoLink photoPath={selectedDeliveryProof.photo_path} />
                ) : (
                  <p className="text-xs text-muted-foreground">No proof photo was attached.</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                This delivery was completed before proof-of-delivery records were introduced. No recipient details or photo were recorded.
              </p>
            )}
          </section>
        ) : null}

        <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
          <SectionHeading
            title="Latest recorded delivery location"
            description="A saved location from a delivery update. This is not live vehicle tracking."
          />
          {!selectedDelivery ? (
            <EmptyState>No delivery has been assigned yet.</EmptyState>
          ) : !latestRecordedLocation ? (
            <EmptyState>No GPS location has been recorded for this delivery yet.</EmptyState>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium tabular-nums">
                  {Number(latestRecordedLocation.latitude).toFixed(6)}, {Number(latestRecordedLocation.longitude).toFixed(6)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Recorded {formatDate(latestRecordedLocation.captured_at)}
                  {latestRecordedLocation.accuracy_m !== null
                    ? " · Accuracy ±" + Math.round(Number(latestRecordedLocation.accuracy_m)) + " m"
                    : ""}
                </p>
              </div>
              <a
                className={secondaryButtonClass}
                href={"https://www.google.com/maps?q=" + latestRecordedLocation.latitude + "," + latestRecordedLocation.longitude}
                target="_blank"
                rel="noreferrer"
              >
                View recorded point
              </a>
            </div>
          )}
        </section>
      </section>
    );
  };

  const renderAccount = () => {
    const recentOrders = orders.slice(0, 5);

    return (
      <section className="space-y-5">
        <SectionHeading title="My account" description="Manage your profile, saved delivery addresses, and recent orders." />

        {profileError ? <Notice message={profileError} /> : null}
        {profileNotice ? <Notice message={profileNotice} tone="success" /> : null}

        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { label: "Pending orders", count: orderCounts.pending, detail: "Awaiting completion" },
            { label: "Completed orders", count: orderCounts.completed, detail: "Successfully delivered" },
            { label: "Cancelled orders", count: orderCounts.cancelled, detail: "Cancelled orders" },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-border bg-card p-4">
              <p className="text-sm text-muted-foreground">{item.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{item.count}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
            </div>
          ))}
        </div>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-6">
          {!isEditingProfile ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <CustomerProfilePictureField
                imageUrl={profilePictureUrl}
                selectedFile={null}
                validationError={null}
                editing={false}
                removeCurrent={false}
                onFileChange={() => undefined}
                onValidationError={() => undefined}
                onRemoveCurrent={() => undefined}
                className="sm:w-64"
              />
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <h3 className="text-lg font-semibold">Profile information</h3>
                  <p className="mt-1 text-sm text-muted-foreground">Your account details and default delivery information.</p>
                </div>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Full name</dt>
                    <dd className="mt-1 break-words text-sm font-medium">{customer?.customer_name || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Email address</dt>
                    <dd className="mt-1 break-all text-sm font-medium">{profileEmail || "Not available"}</dd>
                    <p className="mt-1 text-xs text-muted-foreground">Managed by account security.</p>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Phone number</dt>
                    <dd className="mt-1 text-sm font-medium">{customer?.contact_number || "Not provided"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Default delivery information</dt>
                    <dd className="mt-1 break-words text-sm font-medium">{customer?.address || "No default delivery address saved."}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button type="button" className={buttonClass} onClick={() => {
                    setProfileError(null);
                    setProfileNotice(null);
                    setIsEditingProfile(true);
                  }}>
                    Edit Profile
                  </button>
                  <Link href="/auth/forgot-password" className={secondaryButtonClass}>Change password</Link>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={saveCustomerProfile} className="space-y-5">
              <div>
                <h3 className="text-lg font-semibold">Edit profile</h3>
                <p className="mt-1 text-sm text-muted-foreground">Update your contact information and default delivery details.</p>
              </div>
              <CustomerProfilePictureField
                imageUrl={profilePictureUrl}
                selectedFile={profilePictureFile}
                validationError={profilePictureError}
                editing
                removeCurrent={removeProfilePicture}
                onFileChange={(file) => {
                  setProfilePictureFile(file);
                  if (file) setRemoveProfilePicture(false);
                }}
                onValidationError={setProfilePictureError}
                onRemoveCurrent={() => setRemoveProfilePicture((value) => !value)}
                className="max-w-2xl"
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block min-w-0 space-y-1.5">
                  <span className="text-sm font-medium">Full name <span className="text-destructive">*</span></span>
                  <input className={fieldClass} value={profileName} onChange={(event) => setProfileName(event.target.value)} autoComplete="name" maxLength={120} required />
                </label>
                <label className="block min-w-0 space-y-1.5">
                  <span className="text-sm font-medium">Email address</span>
                  <input className={fieldClass + " bg-muted/50 text-muted-foreground"} type="email" value={profileEmail} readOnly aria-describedby="profile-email-help" />
                  <span id="profile-email-help" className="block text-xs text-muted-foreground">Your sign-in email is managed by account security.</span>
                </label>
                <label className="block min-w-0 space-y-1.5">
                  <span className="text-sm font-medium">Phone number <span className="text-destructive">*</span></span>
                  <input className={fieldClass} type="tel" value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} autoComplete="tel" maxLength={30} required />
                </label>
                <label className="block min-w-0 space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium">Default delivery information <span className="text-destructive">*</span></span>
                  <textarea className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Street or barangay, city or municipality, province" value={profileAddress} onChange={(event) => setProfileAddress(event.target.value)} autoComplete="street-address" maxLength={500} required />
                  <span className="block text-xs text-muted-foreground">Include the street or barangay, city or municipality, and province, separated by commas.</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={buttonClass} disabled={profileSaving}>{profileSaving ? "Saving changes..." : "Save Profile"}</button>
                <button type="button" className={secondaryButtonClass} disabled={profileSaving} onClick={cancelProfileEdit}>Cancel</button>
              </div>
            </form>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-lg font-semibold">Saved delivery addresses</h3>
              <p className="mt-1 text-sm text-muted-foreground">Keep several delivery locations and choose one as your default.</p>
            </div>
            <button type="button" className={buttonClass} onClick={() => openAddressForm()} disabled={addressSaving}>Add address</button>
          </div>

          {addressError ? <Notice message={addressError} /> : null}
          {addressNotice ? <Notice message={addressNotice} tone="success" /> : null}

          {addressFormOpen ? (
            <form onSubmit={saveSavedAddress} className="space-y-4 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
              <h4 className="font-semibold">{editingAddressId ? "Edit saved address" : "Add saved address"}</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="text-sm font-medium">Address label</span>
                  <select className={fieldClass} value={addressLabel} onChange={(event) => setAddressLabel(event.target.value)}>
                    <option>Home</option><option>School</option><option>Office</option><option>Other</option>
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm font-medium">Recipient name</span>
                  <input className={fieldClass} value={addressRecipientName} onChange={(event) => setAddressRecipientName(event.target.value)} maxLength={120} required />
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm font-medium">Contact number</span>
                  <input className={fieldClass} type="tel" value={addressContactNumber} onChange={(event) => setAddressContactNumber(event.target.value)} maxLength={30} required />
                </label>
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm font-medium">Street / Barangay</span>
                  <input className={fieldClass} value={addressStreet} onChange={(event) => setAddressStreet(event.target.value)} maxLength={250} required />
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm font-medium">City / Municipality</span>
                  <input className={fieldClass} value={addressCity} onChange={(event) => setAddressCity(event.target.value)} maxLength={100} required />
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm font-medium">Province</span>
                  <input className={fieldClass} value={addressProvince} onChange={(event) => setAddressProvince(event.target.value)} maxLength={100} required />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={addressIsDefault} onChange={(event) => setAddressIsDefault(event.target.checked)} className="size-4 rounded border-input" />
                Set as my default delivery address
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={buttonClass} disabled={addressSaving}>{addressSaving ? "Saving address..." : "Save address"}</button>
                <button type="button" className={secondaryButtonClass} disabled={addressSaving} onClick={() => setAddressFormOpen(false)}>Cancel</button>
              </div>
            </form>
          ) : null}

          {savedAddresses.length === 0 ? (
            <EmptyState>No saved delivery addresses yet. Add one to make future checkouts easier.</EmptyState>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {savedAddresses.map((address) => (
                <article key={address.address_id} className="min-w-0 rounded-lg border border-border p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold">{address.label}</h4>
                    {address.is_default ? <StatusBadge status="default" /> : null}
                  </div>
                  <p className="mt-2 break-words text-sm font-medium">{address.recipient_name}</p>
                  <p className="text-sm text-muted-foreground">{address.contact_number}</p>
                  <p className="mt-2 break-words text-sm text-muted-foreground">{address.address_line}, {address.city}, {address.province}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!address.is_default ? <button type="button" className={secondaryButtonClass} disabled={addressSaving} onClick={() => void setDefaultAddress(address.address_id)}>Set as default</button> : null}
                    <button type="button" className={secondaryButtonClass} disabled={addressSaving} onClick={() => openAddressForm(address)}>Edit</button>
                    <button type="button" className={secondaryButtonClass + " text-destructive"} disabled={addressSaving} onClick={() => void deleteSavedAddress(address)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-lg font-semibold">Recent orders</h3>
              <p className="mt-1 text-sm text-muted-foreground">Your five most recent orders and their latest status.</p>
            </div>
            <button type="button" className={secondaryButtonClass} onClick={() => setView("orders")}>View all orders</button>
          </div>
          {loading ? <EmptyState>Loading recent orders...</EmptyState> : recentOrders.length === 0 ? (
            <EmptyState>You have not placed an order yet.</EmptyState>
          ) : (
            <div className="divide-y divide-border">
              {recentOrders.map((order) => (
                <div key={order.order_id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">Order #{order.order_no}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Placed {formatDate(order.order_date)}</p>
                    <div className="mt-2"><StatusBadge status={order.order_status} /></div>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <strong className="tabular-nums">{formatCurrency(order.total_amount)}</strong>
                    <button type="button" className={secondaryButtonClass} onClick={() => {
                      setSelectedOrderId(order.order_id);
                      setView("orderDetail");
                    }}>View details</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="rounded-xl border border-border bg-card p-4 sm:p-6">
          <h3 className="text-lg font-semibold">Account security</h3>
          <div className="mt-2 space-y-1 text-sm text-muted-foreground">
            <p>Role: Customer</p>
            <p>Your account can access only your own profile, saved addresses, and orders.</p>
          </div>
          <Link href="/auth/forgot-password" className={secondaryButtonClass + " mt-4"}>Change password</Link>
        </aside>
      </section>
    );
  };


  return (
    <WorkspaceShell
      role="customer"
      displayName={customer?.customer_name ?? displayName}
      profileImageUrl={profilePictureUrl}
      activeItem={activeNavigationItem}
      items={navigationItems}
      onNavigate={(nextView) => {
        if (nextView === "deliveryStatus") {
          const latestOrder =
            orders.find((order) => deliveries.some((delivery) => delivery.order_id === order.order_id)) ??
            orders[0] ??
            null;
          setSelectedOrderId(latestOrder?.order_id ?? null);
        }
        setView(nextView as CustomerView);
      }}
    >
      <div className="space-y-6">
        {view === "products" ? (
          <header className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Customer portal
            </p>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Welcome, {customer?.customer_name ?? displayName}
            </h1>
            <p className="text-sm text-muted-foreground">
              Browse products, review your cart, and manage your orders.
            </p>
          </header>
        ) : null}

        {error ? <Notice message={error} /> : null}
        {notice ? <Notice message={notice} tone="success" /> : null}

        {view === "products" ? renderProductCatalog() : null}
        {view === "cart" ? renderCart() : null}
        {view === "checkout" ? renderCheckout() : null}
        {view === "orders" ? renderOrders() : null}
        {view === "orderDetail" ? renderOrderDetail(false) : null}
        {view === "deliveryStatus" ? renderOrderDetail(true) : null}
        {view === "account" ? renderAccount() : null}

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
              Your cart has been cleared. The Administrator will confirm product availability and your requested delivery schedule.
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
    </WorkspaceShell>
  );
}

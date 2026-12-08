import type { Tables } from "@/lib/database.types";

export type AppRole = "customer" | "admin" | "delivery";
export type Product = Tables<"products">;
export type ProductCategory = Tables<"product_categories">;
export type Inventory = Tables<"inventory">;
export type Customer = Tables<"customers">;
export type SavedDeliveryAddress = Tables<"customer_saved_addresses">;
export type Profile = Tables<"profiles">;
export type CustomerOrder = Tables<"customer_orders">;
export type OrderDetail = Tables<"order_details">;
export type Delivery = Tables<"deliveries">;
export type StockTransaction = Tables<"stock_transactions">;
export type OrderPayment = Tables<"order_payments">;
export type DeliveryStatusHistory = Tables<"delivery_status_history">;
export type DeliveryLocationRecord = Tables<"delivery_location_records">;
export type DeliveryProof = Tables<"delivery_proofs">;

export type ProductWithStock = Product & {
  current_stock: number;
  last_stock_updated: string | null;
};

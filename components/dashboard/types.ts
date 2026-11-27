import type { Tables } from "@/lib/database.types";

export type AppRole = "customer" | "admin" | "staff" | "delivery";
export type Product = Tables<"products">;
export type Inventory = Tables<"inventory">;
export type Customer = Tables<"customers">;
export type Profile = Tables<"profiles">;
export type CustomerOrder = Tables<"customer_orders">;
export type OrderDetail = Tables<"order_details">;
export type Delivery = Tables<"deliveries">;
export type StockTransaction = Tables<"stock_transactions">;

export type ProductWithStock = Product & { current_stock: number; last_stock_updated: string | null };

export type DashboardOrder = CustomerOrder & {
  customer?: Customer;
  items: Array<OrderDetail & { product_name: string }>;
  delivery?: Delivery;
};

export type DashboardDelivery = Delivery & {
  order?: CustomerOrder;
  customer?: Customer;
  assignee?: Profile;
};

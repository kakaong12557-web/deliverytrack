export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      customer_cart_items: {
        Row: {
          cart_id: string
          cart_item_id: string
          created_at: string
          product_id: string
          quantity: number
          purchase_unit: string
          purchase_quantity: number
          units_per_box_snapshot: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          cart_item_id?: string
          created_at?: string
          product_id: string
          quantity: number
          purchase_unit?: string
          purchase_quantity?: number
          units_per_box_snapshot?: number
          updated_at?: string
        }
        Update: {
          cart_id?: string
          cart_item_id?: string
          created_at?: string
          product_id?: string
          quantity?: number
          purchase_unit?: string
          purchase_quantity?: number
          units_per_box_snapshot?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_cart_items_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "customer_carts"
            referencedColumns: ["cart_id"]
          },
          {
            foreignKeyName: "customer_cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      customer_carts: {
        Row: {
          cart_id: string
          created_at: string
          customer_id: string
        }
        ComputedFields: never
        Insert: {
          cart_id?: string
          created_at?: string
          customer_id: string
        }
        Update: {
          cart_id?: string
          created_at?: string
          customer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_carts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
        ]
      }
      customer_orders: {
        Row: {
          created_at: string
          customer_id: string
          order_date: string
          order_id: string
          order_no: number
          order_status: string
          total_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          order_date?: string
          order_id?: string
          order_no?: never
          order_status?: string
          total_amount?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          order_date?: string
          order_id?: string
          order_no?: never
          order_status?: string
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
        ]
      }
      customer_saved_addresses: {
        Row: {
          address_id: string
          address_line: string
          city: string
          contact_number: string
          created_at: string
          is_default: boolean
          label: string
          province: string
          recipient_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address_id?: string
          address_line: string
          city: string
          contact_number: string
          created_at?: string
          is_default?: boolean
          label: string
          province: string
          recipient_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          address_id?: string
          address_line?: string
          city?: string
          contact_number?: string
          created_at?: string
          is_default?: boolean
          label?: string
          province?: string
          recipient_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_saved_addresses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string
          contact_number: string | null
          created_at: string
          customer_id: string
          customer_name: string
          email: string | null
          profile_picture_path: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          contact_number?: string | null
          created_at?: string
          customer_id?: string
          customer_name: string
          email?: string | null
          profile_picture_path?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string
          contact_number?: string | null
          created_at?: string
          customer_id?: string
          customer_name?: string
          email?: string | null
          profile_picture_path?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deliveries: {
        Row: {
          created_at: string
          delivery_address: string
          delivery_date: string | null
          delivery_id: string
          delivery_status: string
          order_id: string
          remarks: string | null
          tracking_number: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_address: string
          delivery_date?: string | null
          delivery_id?: string
          delivery_status?: string
          order_id: string
          remarks?: string | null
          tracking_number?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          delivery_address?: string
          delivery_date?: string | null
          delivery_id?: string
          delivery_status?: string
          order_id?: string
          remarks?: string | null
          tracking_number?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "customer_orders"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "deliveries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_location_records: {
        Row: {
          accuracy_m: number | null
          captured_at: string
          delivery_id: string
          delivery_location_record_id: string
          delivery_status_history_id: string | null
          driver_user_id: string
          latitude: number
          longitude: number
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          captured_at: string
          delivery_id: string
          delivery_location_record_id?: string
          delivery_status_history_id?: string | null
          driver_user_id: string
          latitude: number
          longitude: number
          recorded_at?: string
        }
        Update: {
          accuracy_m?: number | null
          captured_at?: string
          delivery_id?: string
          delivery_location_record_id?: string
          delivery_status_history_id?: string | null
          driver_user_id?: string
          latitude?: number
          longitude?: number
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_location_records_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "deliveries"
            referencedColumns: ["delivery_id"]
          },
          {
            foreignKeyName: "delivery_location_records_delivery_status_history_id_fkey"
            columns: ["delivery_status_history_id"]
            isOneToOne: false
            referencedRelation: "delivery_status_history"
            referencedColumns: ["delivery_status_history_id"]
          },
          {
            foreignKeyName: "delivery_location_records_driver_user_id_fkey"
            columns: ["driver_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_proofs: {
        Row: {
          created_at: string
          delivery_id: string
          delivery_proof_id: string
          photo_path: string | null
          proof_notes: string | null
          received_at: string
          recipient_name: string
          recorded_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_id: string
          delivery_proof_id?: string
          photo_path?: string | null
          proof_notes?: string | null
          received_at?: string
          recipient_name: string
          recorded_by: string
        }
        Update: {
          created_at?: string
          delivery_id?: string
          delivery_proof_id?: string
          photo_path?: string | null
          proof_notes?: string | null
          received_at?: string
          recipient_name?: string
          recorded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_proofs_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: true
            referencedRelation: "deliveries"
            referencedColumns: ["delivery_id"]
          },
          {
            foreignKeyName: "delivery_proofs_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_status_history: {
        Row: {
          created_at: string
          delivery_id: string
          delivery_status_history_id: string
          new_status: string
          previous_status: string | null
          remarks: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_id: string
          delivery_status_history_id?: string
          new_status: string
          previous_status?: string | null
          remarks?: string | null
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          delivery_id?: string
          delivery_status_history_id?: string
          new_status?: string
          previous_status?: string | null
          remarks?: string | null
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_status_history_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "deliveries"
            referencedColumns: ["delivery_id"]
          },
          {
            foreignKeyName: "delivery_status_history_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          current_stock: number
          inventory_id: string
          last_updated: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          current_stock?: number
          inventory_id?: string
          last_updated?: string
          product_id: string
        }
        Update: {
          current_stock?: number
          inventory_id?: string
          last_updated?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      order_details: {
        Row: {
          created_at: string
          order_detail_id: string
          order_id: string
          product_id: string
          quantity: number
          purchase_unit: string
          purchase_quantity: number
          units_per_box_snapshot: number
          subtotal: number | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          order_detail_id?: string
          order_id: string
          product_id: string
          quantity: number
          purchase_unit?: string
          purchase_quantity?: number
          units_per_box_snapshot?: number
          subtotal?: never
          unit_price: number
        }
        Update: {
          created_at?: string
          order_detail_id?: string
          order_id?: string
          product_id?: string
          quantity?: number
          purchase_unit?: string
          purchase_quantity?: number
          units_per_box_snapshot?: number
          subtotal?: never
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "customer_orders"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_details_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      order_payments: {
        Row: {
          amount: number
          created_at: string
          entry_type: string
          order_id: string
          payment_date: string
          payment_id: string
          payment_method: string
          recorded_by: string
          reference_number: string | null
          remarks: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          entry_type?: string
          order_id: string
          payment_date?: string
          payment_id?: string
          payment_method: string
          recorded_by: string
          reference_number?: string | null
          remarks?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          entry_type?: string
          order_id?: string
          payment_date?: string
          payment_id?: string
          payment_method?: string
          recorded_by?: string
          reference_number?: string | null
          remarks?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "customer_orders"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          category_id: string
          category_name: string
          created_at: string
          is_active: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string
          category_name: string
          created_at?: string
          is_active?: boolean
          updated_at?: string
        }
        Update: {
          category_id?: string
          category_name?: string
          created_at?: string
          is_active?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          category_id: string | null
          created_at: string
          description: string
          image_path: string | null
          product_id: string
          product_name: string
          reorder_level: number
          status: boolean
          unit_price: number
          units_per_box: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          description?: string
          image_path?: string | null
          product_id?: string
          product_name: string
          reorder_level?: number
          status?: boolean
          unit_price: number
          units_per_box?: number
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          description?: string
          image_path?: string | null
          product_id?: string
          product_name?: string
          reorder_level?: number
          status?: boolean
          unit_price?: number
          units_per_box?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["category_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          id: string
          role: string
          status: boolean
          updated_at: string
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          role?: string
          status?: boolean
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: string
          status?: boolean
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      stock_transactions: {
        Row: {
          product_id: string
          quantity: number
          remarks: string | null
          stock_transaction_id: string
          transaction_date: string
          transaction_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          product_id: string
          quantity: number
          remarks?: string | null
          stock_transaction_id?: string
          transaction_date?: string
          transaction_type: string
          user_id: string
        }
        Update: {
          product_id?: string
          quantity?: number
          remarks?: string | null
          stock_transaction_id?: string
          transaction_date?: string
          transaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transactions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      procurement_orders: {
        Row: { created_at: string; created_by: string; expected_date: string | null; order_date: string; po_number: number; procurement_order_id: string; received_at: string | null; remarks: string | null; status: string; supplier_id: string; updated_at: string }
        Insert: { created_at?: string; created_by: string; expected_date?: string | null; order_date?: string; po_number?: number; procurement_order_id?: string; received_at?: string | null; remarks?: string | null; status?: string; supplier_id: string; updated_at?: string }
        Update: { created_at?: string; created_by?: string; expected_date?: string | null; order_date?: string; po_number?: number; procurement_order_id?: string; received_at?: string | null; remarks?: string | null; status?: string; supplier_id?: string; updated_at?: string }
        Relationships: [
          { foreignKeyName: "procurement_orders_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
          { foreignKeyName: "procurement_orders_supplier_id_fkey"; columns: ["supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["supplier_id"] },
        ]
      }
      procurement_order_items: {
        Row: { created_at: string; procurement_order_id: string; procurement_order_item_id: string; product_id: string; quantity_ordered: number; quantity_received: number; unit_cost: number; updated_at: string }
        Insert: { created_at?: string; procurement_order_id: string; procurement_order_item_id?: string; product_id: string; quantity_ordered: number; quantity_received?: number; unit_cost?: number; updated_at?: string }
        Update: { created_at?: string; procurement_order_id?: string; procurement_order_item_id?: string; product_id?: string; quantity_ordered?: number; quantity_received?: number; unit_cost?: number; updated_at?: string }
        Relationships: [
          { foreignKeyName: "procurement_order_items_procurement_order_id_fkey"; columns: ["procurement_order_id"]; isOneToOne: false; referencedRelation: "procurement_orders"; referencedColumns: ["procurement_order_id"] },
          { foreignKeyName: "procurement_order_items_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["product_id"] },
        ]
      }
      procurement_receipts: {
        Row: { created_at: string; procurement_order_id: string; procurement_receipt_id: string; received_at: string; received_by: string; remarks: string | null }
        Insert: { created_at?: string; procurement_order_id: string; procurement_receipt_id?: string; received_at?: string; received_by: string; remarks?: string | null }
        Update: { created_at?: string; procurement_order_id?: string; procurement_receipt_id?: string; received_at?: string; received_by?: string; remarks?: string | null }
        Relationships: [
          { foreignKeyName: "procurement_receipts_procurement_order_id_fkey"; columns: ["procurement_order_id"]; isOneToOne: false; referencedRelation: "procurement_orders"; referencedColumns: ["procurement_order_id"] },
          { foreignKeyName: "procurement_receipts_received_by_fkey"; columns: ["received_by"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      procurement_receipt_items: {
        Row: { created_at: string; procurement_order_item_id: string; procurement_receipt_id: string; procurement_receipt_item_id: string; quantity_received: number; unit_cost: number }
        Insert: { created_at?: string; procurement_order_item_id: string; procurement_receipt_id: string; procurement_receipt_item_id?: string; quantity_received: number; unit_cost: number }
        Update: { created_at?: string; procurement_order_item_id?: string; procurement_receipt_id?: string; procurement_receipt_item_id?: string; quantity_received?: number; unit_cost?: number }
        Relationships: [
          { foreignKeyName: "procurement_receipt_items_procurement_order_item_id_fkey"; columns: ["procurement_order_item_id"]; isOneToOne: false; referencedRelation: "procurement_order_items"; referencedColumns: ["procurement_order_item_id"] },
          { foreignKeyName: "procurement_receipt_items_procurement_receipt_id_fkey"; columns: ["procurement_receipt_id"]; isOneToOne: false; referencedRelation: "procurement_receipts"; referencedColumns: ["procurement_receipt_id"] },
        ]
      }
      suppliers: {
        Row: { address: string | null; contact_number: string | null; contact_person: string | null; created_at: string; email: string | null; notes: string | null; supplier_code: string; supplier_id: string; supplier_name: string; supplier_slot: boolean; updated_at: string }
        Insert: { address?: string | null; contact_number?: string | null; contact_person?: string | null; created_at?: string; email?: string | null; notes?: string | null; supplier_code?: string; supplier_id?: string; supplier_name: string; supplier_slot?: boolean; updated_at?: string }
        Update: { address?: string | null; contact_number?: string | null; contact_person?: string | null; created_at?: string; email?: string | null; notes?: string | null; supplier_code?: string; supplier_id?: string; supplier_name?: string; supplier_slot?: boolean; updated_at?: string }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assign_delivery: {
        Args: {
          p_delivery_date?: string
          p_delivery_id: string
          p_delivery_user_id: string
        }
        Returns: undefined
      }
      checkout_customer_cart: {
        Args: {
          p_address_line: string
          p_city: string
          p_confirmed?: boolean
          p_contact_number: string
          p_delivery_notes?: string
          p_province: string
          p_recipient_name: string
          p_requested_delivery_date: string
        }
        Returns: string
      }
      complete_delivery_with_proof: {
        Args: {
          p_accuracy_m?: number
          p_captured_at?: string
          p_delivery_id: string
          p_latitude?: number
          p_longitude?: number
          p_photo_path?: string
          p_proof_notes?: string
          p_recipient_name: string
        }
        Returns: string
      }
      cancel_procurement_order: { Args: { p_procurement_order_id: string }; Returns: undefined }
      create_procurement_order: { Args: { p_expected_date?: string | null; p_items?: Json; p_remarks?: string | null }; Returns: string }
      receive_procurement_order: { Args: { p_items: Json; p_procurement_order_id: string; p_remarks?: string | null }; Returns: string }
      create_customer_order: {
        Args: {
          p_delivery_address: string
          p_delivery_date?: string
          p_delivery_notes?: string
          p_items: Json
        }
        Returns: string
      }
      create_product_with_stock: {
        Args: {
          p_description: string
          p_image_path?: string
          p_initial_stock: number
          p_product_name: string
          p_reorder_level: number
          p_unit_price: number
        }
        Returns: string
      }
      create_product_with_stock_and_category: {
        Args: {
          p_category_id?: string
          p_description: string
          p_image_path?: string
          p_initial_stock: number
          p_product_name: string
          p_reorder_level: number
          p_unit_price: number
        }
        Returns: string
      }
      get_admin_delivery_performance_summary: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_admin_payment_reporting_summary: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_admin_reporting_summary: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_or_create_customer_cart: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      record_delivery_location: {
        Args: {
          p_accuracy_m?: number
          p_captured_at?: string
          p_delivery_id: string
          p_latitude: number
          p_longitude: number
        }
        Returns: string
      }
      record_stock_transaction: {
        Args: {
          p_product_id: string
          p_quantity: number
          p_remarks?: string
          p_transaction_type: string
        }
        Returns: undefined
      }
      set_customer_cart_item: {
        Args: { p_product_id: string; p_quantity: number }
        Returns: undefined
      }
      set_customer_cart_item_packaging: {
        Args: { p_product_id: string; p_purchase_quantity: number; p_purchase_unit: string }
        Returns: undefined
      }
      set_product_units_per_box: {
        Args: { p_product_id: string; p_units_per_box: number }
        Returns: undefined
      }
      set_default_customer_address: {
        Args: { p_address_id: string }
        Returns: undefined
      }
      update_delivery_schedule: {
        Args: { p_delivery_date: string; p_delivery_id: string }
        Returns: undefined
      }
      update_delivery_status: {
        Args: {
          p_delivery_id: string
          p_new_status: string
          p_remarks?: string
        }
        Returns: undefined
      }
      update_delivery_status_with_location: {
        Args: {
          p_accuracy_m?: number
          p_captured_at?: string
          p_delivery_id: string
          p_latitude?: number
          p_longitude?: number
          p_new_status: string
          p_remarks?: string
        }
        Returns: string
      }
      update_order_status: {
        Args: { p_new_status: string; p_order_id: string }
        Returns: undefined
      }
      update_product_and_add_stock: {
        Args: {
          p_additional_stock?: number
          p_description: string
          p_product_id: string
          p_product_name: string
          p_reorder_level: number
          p_unit_price: number
        }
        Returns: undefined
      }
      update_product_and_add_stock_with_category: {
        Args: {
          p_additional_stock: number
          p_category_id?: string
          p_description: string
          p_product_id: string
          p_product_name: string
          p_reorder_level: number
          p_unit_price: number
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

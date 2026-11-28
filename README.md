# HPCoTrack

HPCoTrack is a web-based sales, inventory, and delivery tracking system for Hawaiian-Philippine Company.

## Stack

- Next.js App Router and TypeScript
- Supabase Auth and PostgreSQL
- Row Level Security (RLS)
- Tailwind CSS

## Implemented modules

### Customer
- Customer registration and profile creation
- Product catalog and availability
- Customer order creation
- Order history and delivery status

### Administrator and staff
- Dashboard overview
- Product management
- Customer records
- Order processing and cancellation
- Stock-in and stock-out recording
- Delivery assignment
- User role and account-status management (administrator only)
- Basic sales, order, inventory, and delivery summaries

### Delivery personnel
- View assigned deliveries
- View customer contact and delivery address
- Record in-transit, delivered, or failed status
- Add delivery remarks

Delivery tracking records assignments and status. Live vehicle GPS tracking and third-party logistics tracking are outside the project scope. Payment processing and payment-method management are not included.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. Start the app with `npm run dev`.
5. Open [http://localhost:3000](http://localhost:3000).

## Delivery GPS and status history

Delivery personnel can optionally capture a single device location when confirming a delivery status update. The browser requests geolocation permission only after the driver selects **Capture device location**. Coordinates, accuracy (when provided), and capture time are saved with the delivery update. Administrators and staff can review permitted location records and delivery status history. The system does not perform continuous or background tracking.

## Delivery assignment, scheduling, and proof of delivery

Administrators and staff can assign deliveries to active delivery personnel and set a future schedule. Reassignment is locked after a driver starts a delivery or records a failed, delivered, or cancelled outcome. Failed delivery attempts require a reason and can only be recorded after the delivery is in transit.

A delivery can be completed only after the assigned driver records the recipient's name. A note and proof photo are optional. Proof photos are stored in a private Supabase Storage bucket and are made available through short-lived signed URLs only to administrators, staff, the assigned driver, and the customer who owns the order. Proof records are append-only, with server-controlled receipt timestamps. Completion status, proof details, and optional GPS capture are saved together. Continuous or background GPS tracking is not used.

Delivery performance reporting includes unassigned and overdue active deliveries, on-time and late completions, and average time to completion. The on-time rate includes only delivered records with both a scheduled date and a recorded completion timestamp. Existing historical deliveries are not retroactively populated with proof records.

## Inventory movement and payment records

Inventory changes are recorded in the stock movement ledger. Customer order placement reserves stock through the order-detail insert trigger, and eligible cancelled orders create a restock movement. Stock changes are applied under a row lock so stock-out operations cannot reduce inventory below zero. The inventory screen displays reorder status and loads movement history in pages.

Active administrators and staff can record manual payment receipts, including partial payments, for an order. Cancelled orders can have manually recorded refunds. Payment and refund entries are append-only; the original receipt remains in the ledger, and refunds cannot exceed the amount previously received. Customers can view payment entries for their own orders. The ledger does not charge cards or connect to an online payment gateway.

## Customer profile and order tracking

Customers can update their own name, contact number, and default delivery address. The sign-in email is read-only in the profile form and password reset uses the existing Supabase Auth recovery flow. My Orders shows status filters and opens an order detail view with recorded line items, delivery history, and the latest saved GPS location when one exists. Customer GPS visibility is scoped to deliveries belonging to the signed-in customer's own orders; the saved point is not live vehicle tracking.

## Management reporting

The Reports page uses an administrator/staff-only database function to aggregate all records in the selected date period rather than relying on the dashboard's limited recent-record lists. Dates are interpreted in Philippine time, and the selected period can be up to 366 days. Reports include non-cancelled order value, delivered order value, order status distribution, daily order value, top products by quantity ordered, delivery completion metrics, stock movements during the period, and a current inventory snapshot. Order values are not payment collections; online payments are not processed or recorded by this system.

## Customer cart and checkout

Each signed-in customer has one persistent cart stored in Supabase. Cart line items are isolated by customer ownership policies, and cart changes are validated against active products and current stock. The saved cart remains available after page refreshes and future sign-ins.

Checkout collects the recipient name, contact number, delivery address, city/municipality, province, requested delivery date, optional delivery notes, and customer confirmation. No online payment is collected. The database creates the order and delivery record, reserves stock using the current product prices and inventory, and clears the cart only when the full transaction succeeds. If stock is no longer sufficient, checkout fails without a partial order and the cart remains available for correction.

## Product categories and catalog

Products can optionally belong to a product category. Active categories are available as customer catalog filters; administrators and staff can add, rename, and deactivate categories. Deactivation hides a category from customer filters but preserves its association with existing products and order records. Existing products remain uncategorized until an administrator or staff member assigns a category.

Product creation records the selected category and initial stock together. Editing product details can change the category and add stock in the same transaction. Category names are unique regardless of letter case.

## Product images and stock management

Products may have an optional JPG, PNG, WEBP, or AVIF image (up to 5 MB). Images are stored in the public `product-images` Supabase Storage bucket; only active administrator and staff accounts can upload or remove them. Product creation records the starting stock in the same database transaction as the product, including a stock-in audit entry when the starting quantity is greater than zero. Editing an existing product also allows staff to enter an additional stock quantity; the product update and stock-in transaction are committed atomically.

## Database

The Supabase project contains the HPCoTrack schema. The generated TypeScript definitions are in `lib/database.types.ts`. The exact SQL migration history is versioned in `supabase/migrations/` and matches the migrations applied to the connected production project. Apply future schema changes as new ordered migrations; do not edit already-applied migration files.

Core tables:

- `profiles` — application role and account status; credentials remain in Supabase Auth
- `customers` — customer contact and address details
- `products` — product catalog and prices
- `inventory` — current stock levels
- `customer_orders` — customer orders and processing status
- `order_details` — product line items and price snapshots
- `stock_transactions` — auditable stock-in and stock-out history
- `deliveries` — delivery assignment, tracking number, schedule, address, and status

All application tables in exposed `public` schema have RLS enabled. Order placement and stock changes are handled transactionally by PostgreSQL functions and triggers.

## Staff and delivery account invitations

Administrators can invite staff and delivery personnel from the Users section. Invitations are sent through Supabase Auth; recipients set their own password from the invitation email. The browser calls the `admin-create-user` Edge Function, which verifies the caller's active administrator role before using the server-side Auth Admin API. The service-role key remains in the Edge Function environment and is never included in client code. Public registration remains customer-only.

## Initial administrator setup

Public registration always creates a customer account. It never accepts a role from the sign-up form.

1. Register using the intended administrator email address.
2. Confirm the account through the email link.
3. In the Supabase SQL Editor, run this statement with the same email address:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (
     select id from auth.users
     where lower(email) = lower('admin@example.com')
   );
   ```

4. Sign out and sign in again so the application reloads the account role.

Administrators can assign `staff` and `delivery` roles to other registered accounts in the Users section. Roles are stored in `profiles.role`, not in user-editable metadata.

## Security

- Never put Supabase service-role or secret keys in a `NEXT_PUBLIC_*` variable.
- Enforce access using database RLS and server-side role checks; hiding a UI control is not access control.
- Use the publishable key in browser and server clients.
- Do not store user passwords in application tables.
- Do not add payment, live GPS, external logistics, payroll, accounting, or forecasting features to this project scope.

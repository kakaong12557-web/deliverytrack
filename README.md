# DeliveryTrack

DeliveryTrack is a web-based sales, inventory, and delivery tracking system. This repository contains the application foundation and Supabase authentication setup.

## Technology

- Next.js App Router and TypeScript
- Supabase Auth and PostgreSQL
- Tailwind CSS and reusable UI components

## Getting started

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Create a local environment file from the example:

   ```bash
   cp .env.example .env.local
   ```

3. Set the Supabase project URL and publishable key in `.env.local`:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   ```

   Get these values from the Supabase project's **Connect** panel. Never put a Supabase service-role or secret key in a browser-exposed variable.

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000).

## Available scripts

- `npm run dev` — start the local development server
- `npm run build` — create a production build
- `npm run start` — run the production build
- `npm run lint` — run ESLint

## Application foundation

The starter-kit demonstration content has been removed. The project keeps the Supabase browser/server clients, cookie-based session refresh, and authentication routes. The protected workspace is now a clean DeliveryTrack starting point.

Business tables and workflows will be introduced as the system requirements are implemented. Delivery records will store and monitor delivery information and status; real-time vehicle GPS tracking and external third-party logistics tracking are outside the project scope. Payment method features are not part of the system.

## Database changes

Use reviewed SQL migrations for application schema changes. Keep credentials out of source control and use the Supabase publishable key in the client application with appropriate Row Level Security policies.

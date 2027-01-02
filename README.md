# El Camino

A modern e-commerce platform built with Astro and Square integration, featuring dynamic product catalogs, cart management, and seamless checkout experiences.

![Astro](https://img.shields.io/badge/Astro-7.x-orange?logo=astro&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0.3-blue?logo=typescript&logoColor=white)
![Square](https://img.shields.io/badge/Square-44.1.0-success?logo=square&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3.0-blue?logo=tailwind-css&logoColor=white)
![Status](https://img.shields.io/badge/Status-Production_Ready-brightgreen)

## 🛍️ Features

### E-commerce Core

- **Dynamic Product Catalog** - Synced with Square inventory
- **Product Variations** - Size, color, and style options with individual inventory tracking
- **Real-time Inventory** - Live stock validation and out-of-stock indicators
- **Smart Cart Management** - Persistent cart state with navigation preservation
- **Secure Checkout** - Square-powered payment processing with Payment Links
- **Brand Management** - Custom attribute integration for product brands
- **Measurement Units** - Flexible unit display (each, lb, oz, etc.)
- **Sale Pricing** - Full sale price support with discount badges and dedicated pages
- **QuickView** - Instant product preview modal with add-to-cart functionality
- **Fulfillment Options** - Multiple fulfillment methods including shipping selector
- **Back-in-Stock Notifications** - Email capture for sold-out items with automated notifications
- **Email System** - Order confirmations, shipping notifications, pickup ready emails via Resend

### Technical Highlights

- **Server-Side Rendering** - Optimized for performance and SEO
- **Type-Safe Development** - TypeScript throughout, with `astro check` passing (zero compiler errors); remaining `any`/`unknown` escape hatches are mostly around Square SDK response shapes and are being narrowed incrementally
- **Resilient Architecture** - Circuit breaker patterns and error recovery
- **Netlify Blobs Caching** - Distributed caching with Netlify Blobs for serverless optimization
- **Mobile-First Design** - Responsive interface with Tailwind CSS v4
- **View Transitions** - SPA-like navigation with View Transitions API
- **Image Optimization** - Enhanced image loading with format detection (AVIF, WebP) and placeholders

## 🚀 Quick Start

### Prerequisites

- \*\*Node.js ≥20.0.0
- pnpm 10.33.0 (enforced)
- Square Developer Account

### Installation

```bash
# Clone repository
git clone https://github.com/travhall/el-camino.git
cd el-camino

# Install dependencies
pnpm install
```

### Environment Setup

Copy [`.env.example`](.env.example) to `.env` and fill in real values — it is
the single source of truth for required and optional configuration, with a
comment on each variable explaining its purpose and where it's read.
`PUBLIC_*` vars are exposed to the client; the rest are server-only.

A few credentials need to be obtained rather than invented:

- **Square**: `SQUARE_ACCESS_TOKEN` and `PUBLIC_SQUARE_LOCATION_ID` come from
  the [Square Developer Dashboard](https://developer.squareup.com/apps).
  `SQUARE_WEBHOOK_SIGNATURE_KEY` comes from the webhook subscription you
  create there (see the comment above the webhook route in
  `src/pages/api/webhooks/square.ts` for the exact steps).
- **Resend**: `RESEND_API_KEY` comes from your
  [Resend dashboard](https://resend.com/api-keys).

#### Revoking admin sessions

Every issued admin session token is bound to the `ADMIN_PASSWORD` in effect
when it was signed. To sign out every outstanding admin session (e.g. after a
suspected credential compromise):

1. Change `ADMIN_PASSWORD` to a new value.
2. Restart the server so the new value is picked up.

All previously issued session cookies stop verifying immediately; anyone
still holding one is redirected to `/admin/login` and must sign in again with
the new password. Deploying this change also logs out any current admin
session as a side effect — expected, not a bug.

If `ADMIN_PASSWORD` is ever unavailable as a revocation lever, rotating
`ADMIN_SECRET` is the fallback — it invalidates every session the same way,
at the cost of also requiring the secret to be redistributed to wherever it's
configured.

### Development

```bash
# Start development server
pnpm dev

# Run type checking
pnpm check

# Lint (ESLint)
pnpm lint

# Format / check formatting (Prettier)
pnpm format
pnpm format:check

# Build for production
pnpm build

# Preview production build locally
pnpm preview-local

# Run unit tests (exits after run)
pnpm test:run

# Run unit tests in watch mode (interactive dev)
pnpm test

# Run E2E tests
pnpm test:e2e
```

### Check performance

Lighthouse on a spread of staging pages (listings, categories, products, News,
The Shop, cart), three phone runs and one desktop each, warmed first:

```bash
pnpm lighthouse                # every page
pnpm lighthouse home decks     # only those
pnpm lighthouse --url http://localhost:4321 home
```

Reports and `summary.txt` go to `lighthouse/<date>-<time>/` (not committed). It
needs Chrome, and leave the machine otherwise idle: other work skews timings.
Judge performance by this, not by the score on a Netlify deploy, which is one
run of the home page before anyone has visited that deploy.

### Back up content

Copy the posts, photos and post settings (sections, the big card) kept in
Netlify Blobs into `backups/<date>/` (a
second run on the same day makes `<date>-2`). Run it before a bulk change.
Videos uploaded in posts live in Cloudinary and are not in the backup.

```bash
NETLIFY_SITE_ID=<site id> NETLIFY_AUTH_TOKEN=<token> node scripts/backup-content.mjs
```

- `NETLIFY_SITE_ID`: the site to copy. Staging and production are separate
  sites. The ID is under Project configuration > General > Project
  information, labelled "Project ID". `manifest.json` records it.
- `NETLIFY_AUTH_TOKEN`: a Netlify personal access token (User settings →
  Applications).

Exit code 0 means every key was copied. Anything else says what failed; do not
rely on a folder from that run (its `manifest.json`, if there is one, says
`"complete": false`).

### Put content back, or on another site

`scripts/restore-content.mjs` writes a backup to the site named in
`NETLIFY_SITE_ID`. It never replaces what that site already has. Without
`--write` it only lists what it would copy.

```bash
NETLIFY_SITE_ID=<site id> NETLIFY_AUTH_TOKEN=<token> node scripts/restore-content.mjs backups/<date>
```

- `--published`: only what is on the site. Drafts, the Trash and earlier
  versions stay behind.
- `--skip=<slug>,<slug>`: leave these posts out.
- `--write`: copy.

Exit code 0 means everything asked for is on the site. After a failure it is
safe to run it again. Products in a post are named by their Square id, so a post
copied between a Sandbox site and the real one needs its Products picked again;
the list says which posts.

## 📁 Project Structure

```text
src/
├── components/          # Reusable UI components
│   ├── ProductCard.astro       # Product display cards
│   ├── QuickView.astro         # Quick view modal
│   ├── ProductFilters.astro    # Filtering interface
│   ├── ProductGrid.astro       # Product grid layout
│   ├── MiniCart.astro          # Shopping cart dropdown
│   ├── Nav.astro               # Main navigation
│   ├── BackInStock.astro       # Back-in-stock notification form
│   ├── posts/                  # News posts and legal pages
│   └── admin/                  # Admin dashboard components
│       └── AdminNav.astro      # Admin navigation
├── layouts/            # Page layouts
│   ├── Layout.astro            # Main layout with SEO, fonts, device detection
│   └── AdminLayout.astro       # Admin dashboard layout
├── lib/               # Business logic
│   ├── cart/          # Cart management system
│   │   ├── index.ts           # CartManager singleton
│   │   └── types.ts           # Cart type definitions
│   ├── square/        # Square API integration
│   │   ├── client.ts          # Square client configuration
│   │   ├── categories.ts      # Category management
│   │   ├── variationParser.ts # Product variation parsing
│   │   ├── batchInventory.ts  # Bulk inventory checks
│   │   ├── inventory.ts       # Real-time stock validation
│   │   ├── apiUtils.ts        # Shared API error logging
│   │   ├── apiRetry.ts        # Retry logic & circuit breaker
│   │   ├── errorUtils.ts      # Error handling
│   │   ├── imageUtils.ts      # Image URL processing
│   │   └── types.ts           # Square type definitions
│   ├── product/       # Product logic & PDP controller
│   │   ├── pdpController.ts   # Product Detail Page controller
│   │   ├── pdpEvents.ts       # Event handling
│   │   ├── pdpUI.ts           # UI state management
│   │   └── relatedProducts.ts # Related product logic
│   ├── content/       # What the public pages read: posts and legal pages
│   ├── posts/         # The post store and editor rules (Netlify Blobs)
│   ├── cache/         # Netlify Blobs caching layer
│   │   └── blobCache.ts       # Distributed cache implementation
│   ├── email/         # Email system with Resend
│   │   ├── sender.ts          # Email sending functions
│   │   └── templates.ts       # Email HTML templates
│   ├── admin/         # Admin utilities
│   │   └── dismissedOrders.ts # Order dismissal tracking
│   ├── backInStock.ts # Back-in-stock subscription management
│   └── image/         # Enhanced image optimization
├── pages/             # Routes and API endpoints
│   ├── api/           # Server endpoints — see "API Endpoints" below for the full list
│   │   ├── admin/                  # Admin-only API endpoints
│   │   └── webhooks/               # Webhook handlers
│   ├── product/       # Dynamic product pages
│   │   └── [id].astro
│   ├── category/      # Dynamic category pages
│   │   └── [...slug].astro
│   ├── shop/          # Shop pages
│   ├── news/          # News posts
│   ├── admin/         # Admin dashboards
│   │   ├── index.astro           # Admin dashboard overview
│   │   ├── orders/               # Order management
│   │   │   ├── shipping.astro    # Shipping orders
│   │   │   ├── pickups.astro     # Pick up orders
│   │   │   └── archive.astro     # Order archive
│   │   ├── notifications/        # Notification management
│   │   │   └── back-in-stock.astro # BIS subscriber management
│   │   ├── content/              # Content tools
│   │   │   ├── posts/            # News posts and the editor
│   │   │   ├── sections.astro    # The list of post sections
│   │   │   └── styleguide.astro  # Design system reference
│   │   ├── settings/             # Store settings (Netlify Blobs-backed)
│   │   │   ├── contact.astro     # Contact info
│   │   │   ├── hours.astro       # Store hours
│   │   │   ├── navigation.astro  # Navigation links
│   │   │   └── social.astro      # Social links
│   │   ├── notifications/        # Notification management (expanded)
│   │   │   ├── back-in-stock.astro # BIS subscriber management
│   │   │   ├── banner.astro      # Announcement banner
│   │   │   └── shop-status.astro # Shop status message
│   │       ├── index.astro       # Performance overview
│   │       ├── core-vitals.astro # Core Web Vitals (field data)
│   │       ├── business-impact.astro # Business impact analysis
│   │       ├── competitive.astro # Competitive analysis
│   │       └── resources.astro   # Resource performance
│   ├── cart.astro     # Shopping cart page
│   └── order-confirmation.astro
├── scripts/           # Client-side scripts
├── styles/            # Global styles
└── utils/             # Utility functions
```

## 🔧 Key Integrations

### Square Commerce (v44.1.0)

- **Catalog Management** - Automatic product sync with Square POS
- **Inventory Tracking** - Real-time stock levels with bulk validation
- **Payment Processing** - Secure checkout with Square Payment Links
- **Order Management** - Complete order lifecycle integration
- **Custom Attributes** - Brand, measurement units, and sale pricing extraction
- **Product Variations** - Advanced variation parsing with type detection

### Advanced Features

- **Product Variations** - Complex SKU management with type detection and attributes
- **Cart Persistence** - Survives page navigation, browser sessions, and View Transitions
- **Inventory Validation** - Prevents overselling with real-time checks and bulk validation
- **Error Recovery** - Graceful API failure handling with circuit breakers
- **Request Deduplication** - Eliminates duplicate API calls
- **Netlify Blobs Caching** - Distributed caching for serverless functions with smart invalidation
- **QuickView Integration** - Instant product preview with full add-to-cart functionality
- **Sale Pricing System** - Complete sale price support with badges and filtering

### Email & Notifications (Resend)

- **Order Confirmations** - Automatic email receipts for customer orders
- **Shipping Notifications** - Tracking number delivery when orders ship
- **Pick Up Ready Email** - Staff send it from the admin once an order is bagged, and a reminder later if it has not been collected
- **Back-in-Stock Alerts** - Customer notifications when products restock
- **Admin Notifications** - Real-time alerts for new orders and subscriptions

### Back-in-Stock System

- **Email Capture** - Customer signup forms on sold-out product variants
- **Netlify Blobs Storage** - Persistent subscription management
- **Admin Dashboard** - View and manage subscribers by product
- **Bulk Notifications** - Send restock alerts to all subscribers
- **Deduplication** - Prevent duplicate subscriptions per product/email

### News and Policies

- **Post Editor** - Posts and legal pages are written in the admin and kept in Netlify Blobs
- **Blocks** - Photos, videos, Products and events in a post
- **SEO Optimization** - Structured data and meta tag management
- **Image Processing** - Optimized image delivery with format conversion (AVIF, WebP)

## 🛠️ API Endpoints

| Endpoint                              | Method | Purpose                       |
| -------------------------------------- | ------ | ------------------------------ |
| `/api/create-checkout`                 | POST   | Initialize Square checkout     |
| `/api/batch-inventory`                 | GET    | Bulk inventory validation      |
| `/api/cart-inventory`                  | POST   | Cart inventory validation      |
| `/api/check-inventory`                 | GET    | Single item stock check        |
| `/api/get-categories`                  | GET    | Product categories             |
| `/api/quick-view-product`              | GET    | Quick view product data        |
| `/api/calculate-cart`                  | POST   | Calculate cart totals          |
| `/api/sale-info`                       | GET    | Sale pricing information       |
| `/api/related-products`                | GET    | Related products                |
| `/api/resolve-product`                 | GET    | Product resolution             |
| `/api/warmup`                          | GET    | Cache warming endpoint         |
| `/api/back-in-stock`                   | POST   | Back-in-stock subscription     |
| `/api/hours`                           | GET    | Store hours                    |
| `/api/shop-status`                     | GET    | Shop open/closed status        |
| `/api/admin-auth`                      | POST   | Admin login                    |
| `/api/admin-logout`                    | POST   | Admin logout                   |
| `/api/webhooks/square`                 | POST   | Square webhook receiver        |
| `/api/admin/mark-shipped`              | POST   | Mark order as shipped          |
| `/api/admin/mark-pickedup`             | POST   | Mark order as picked up        |
| `/api/admin/send-back-in-stock`        | POST   | Send BIS notifications         |
| `/api/admin/send-pickup-reminder`      | POST   | Send pickup ready email   |
| `/api/admin/dismiss-order`             | POST   | Dismiss order notification     |
| `/api/admin/sale-visibility`           | POST   | Toggle sale visibility         |
| `/api/admin/banner`                    | POST   | Update announcement banner     |
| `/api/admin/shop-status`               | POST   | Update shop status message     |
| `/api/admin/contact`                   | POST   | Update contact info            |
| `/api/admin/hours`                     | POST   | Update store hours             |
| `/api/admin/social`                    | POST   | Update social links            |
| `/api/admin/retry-failed-emails`       | POST   | Retry failed transactional emails |
| `/api/admin/remove-back-in-stock`      | POST   | Remove BIS subscriber          |
| `/api/admin/restore-back-in-stock`     | POST   | Restore BIS subscriber         |

## 📱 Pages

- **`/`** - Product catalog homepage with filtering and QuickView
- **`/product/[id]`** - Dynamic product detail pages with variations and related products
- **`/category/[...slug]`** - Dynamic category pages with breadcrumbs
- **`/shop/all`** - Complete product catalog with advanced filtering
- **`/shop/sale`** - Sale items with discount badges
- **`/cart`** - Shopping cart management with quantity controls and fulfillment options
- **`/order-confirmation`** - Post-purchase confirmation with order details
- **`/news`** - News posts written in the admin
- **`/admin`** - Admin dashboard overview with needs attention summary
- **`/admin/orders/shipping`** - Shipping order management with tracking
- **`/admin/orders/pickups`** - Pick up order management
- **`/admin/orders/archive`** - Order history and archive
- **`/admin/notifications/back-in-stock`** - Back-in-stock subscriber management
- **`/admin/notifications/banner`** - Announcement banner management
- **`/admin/notifications/shop-status`** - Shop status message
- **`/admin/settings/contact`** - Contact info settings
- **`/admin/settings/hours`** - Store hours settings
- **`/admin/settings/navigation`** - Navigation link settings
- **`/admin/settings/social`** - Social media link settings
- **`/admin/content/posts`** - Write and publish news posts
- **`/admin/content/styleguide`** - Design system and component reference

## 🎨 Styling

Built with Tailwind CSS v4 featuring:

- Custom color palette optimized for e-commerce
- Responsive breakpoints for all device sizes
- Component-based utility classes
- Modern design system with consistent spacing
- Performance-optimized CSS generation

## 🧪 Testing

```bash
# Run unit tests with Vitest (exits after run)
pnpm test:run

# Run E2E tests with Playwright
pnpm test:e2e

# Run E2E tests with UI
pnpm test:e2e:ui

# Type checking (0 compiler errors)
pnpm check

# Build verification
pnpm build
```

## 🚀 Deployment

Staging (`elcaminoskateshop.netlify.app`) builds `master` of this repository.
The live site builds from Tyler's fork, `ElCaminoBoardShop/el-camino`, and
changes only when someone releases:

1. Check CI is green on `master`.
2. On the fork, press **Sync fork**.

Do not commit to the fork directly. A sync brings code only: posts, photos and
admin settings belong to each site.

Optimized for Netlify with automatic builds:

```bash
# Production build
pnpm build

# Preview locally
pnpm preview-local
```

### Netlify Configuration

- **Build Command**: `pnpm build`
- **Publish Directory**: `dist`
- **Node Version**: 22.x
- **Package Manager**: pnpm 10.33.0
- **Adapter**: @astrojs/netlify v8.x with SSR
- **Image CDN**: Enabled with AVIF/WebP conversion
- **Caching**: Netlify Blobs for distributed state management

## 🔒 Security

- Environment variable validation on startup
- Webhook signature verification for Square events
- Type-safe API interactions throughout
- Input sanitization and validation
- Comprehensive error boundary implementation
- CORS protection for Square API endpoints

## 📊 Performance

- **SSR Optimization** - Server-side rendering for dynamic content
- **Asset Optimization** - Automatic image and code optimization with Sharp
- **Netlify Blobs Caching** - Distributed caching for serverless functions with smart invalidation
- **Bundle Splitting** - Optimal JavaScript delivery with code splitting
- **Circuit Breakers** - API resilience and failure recovery
- **Request Deduplication** - Eliminates redundant API calls
- **Prefetching** - Viewport-based prefetching with Speculation Rules API
- **View Transitions** - SPA-like navigation for improved perceived performance
- **Lazy Loading** - Deferred Square script loading and conditional component loading
- **Image Optimization** - Format detection, responsive images, and loading placeholders

### Performance Optimizations ⚡

Recent comprehensive performance optimization strategy implementation:

- **Netlify Blobs Migration** - Solved serverless function memory isolation with distributed caching
- **Enhanced Image Loading** - Format detection (AVIF, WebP), shimmer placeholders, and responsive images
- **Mobile Optimizations** - Device-specific component loading and mobile-first design
- **Cache Warming** - Automated cache warming via GitHub Actions

### Performance Metrics

- **Build Time**: ~3 seconds
- **TypeScript Compilation**: 0 compiler errors (does not mean zero `any`/`unknown` usage)
- **Codebase Size**: ~64,515 lines of code across 282 files
- **Test Coverage**: threshold-gated with Vitest — see `vitest.config.ts`
- **API Response Times**: Optimized with Netlify Blobs caching
- **Bundle Size**: Optimized with code splitting and lazy loading
- **Lighthouse Scores**: Optimized for Core Web Vitals

## 🏗️ Architecture Highlights

### Enterprise Patterns

- **Singleton Pattern** - CartManager for centralized cart state
- **Circuit Breaker Pattern** - API resilience and failure recovery
- **Request Deduplication** - Prevents duplicate API calls
- **Observer Pattern** - Event-driven cart and performance monitoring
- **Netlify Blobs Caching** - Distributed caching strategy for serverless functions
- **Error Recovery** - Graceful degradation and user feedback
- **Type Safety** - End-to-end TypeScript implementation with strict mode

### Square SDK Integration

- **Migration Strategy**: Using `square/legacy` for ES module compatibility
- **Naming note**: the `square-legacy` entry in `package.json` is an npm alias pointing at the *current* Square SDK (`npm:square@^44.1.0`) — the name is a historical holdover from an earlier migration, not an indication of an outdated package. See `src/lib/square/client.ts` for the canonical client.
- **Separation of Concerns**: Backend API calls, frontend state management
- **Error Handling**: Comprehensive Square API error processing
- **Performance**: Batch operations for inventory and images
- **Custom Attributes**: Brand, measurement units, and sale pricing extraction
- **Variation Parsing**: Advanced type detection for product variations

## 🤝 Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Follow TypeScript strict mode
4. Ensure all tests pass (`pnpm check && pnpm test:run`)
5. Submit pull request

### Development Guidelines

- Maintain type safety across all modules
- Follow existing component patterns
- Update documentation for new features
- Test Square integration thoroughly
- Use circuit breaker patterns for external APIs

## 🔧 Dependencies

### Core Framework

- **Astro 7.2.0** - Modern web framework with SSR
- **TypeScript 6.0.3** - Type safety and developer experience
- **Tailwind CSS 4.3.0** - Utility-first CSS framework v4

### E-commerce Integration

- **Square SDK 44.1.0** (`square-legacy` alias) - Payment processing and inventory
- **@netlify/blobs** - Distributed caching layer

### Email & Notifications

- **Resend** - Email delivery service

### Performance & Optimization

- **@astrojs/netlify 8.x** - Deployment adapter with SSR
- **@astrojs/sitemap** - SEO sitemap generation with dynamic product/category/news pages
- **astro-icon** - Optimized icon system
- **sharp** - Image processing and optimization

### Development Tools

- **@astrojs/node** - Local development adapter (preview mode)
- **Vitest** - Unit testing framework with coverage thresholds (see `vitest.config.ts`)
- **Playwright** - E2E testing across browsers
- **ESLint** - Linting (`pnpm lint`)
- **Prettier** - Code formatting (`pnpm format` / `pnpm format:check`)
- **Husky** - Pre-commit hooks (runs `pnpm check` and `pnpm lint` on staged
  files, then `pnpm test:run`)
- **pnpm 10.33.0** - Fast, disk space efficient package manager

## 📈 Roadmap

### Completed ✅

- [x] Core e-commerce functionality
- [x] Square API integration
- [x] Cart and checkout system
- [x] Sale pricing and badges
- [x] QuickView modal
- [x] Product variations with type detection
- [x] Netlify Blobs caching
- [x] Performance monitoring dashboard
- [x] News posts written in the admin
- [x] E2E test suite with Playwright
- [x] Back-in-stock notification system
- [x] Email notifications (order confirmations, shipping, pickups)
- [x] Order management dashboard (shipping, pickups, archive)
- [x] Order history and tracking

### In Progress 🚧

- [ ] Enhanced search functionality (news search implemented, product search planned)
- [ ] Customer account system

### Future Enhancements 🔮

- [ ] Inventory management dashboard
- [ ] Customer analytics and insights
- [ ] Multi-currency support
- [ ] International shipping
- [ ] B2B wholesale features
- [ ] Advanced personalization engine

## 🆘 Support

For issues and questions:

- Check [existing issues](https://github.com/travhall/el-camino/issues)
- Review Square API documentation
- Contact Square developer support for payment issues
- Check `docs/` for historical implementation-plan notes — it is gitignored
  and not a maintained index; verify anything there against the actual code
  before trusting it

## 📊 Project Status

### Current State: Production Ready ✅

- **TypeScript**: 0 compiler errors (does not mean zero `any`/`unknown` usage)
- **Build Status**: Successful
- **Core Features**: Complete and functional
- **Payment Processing**: Operational
- **Inventory Management**: Real-time validation
- **Performance**: Optimized for production

### Recent Achievements

- ✅ Square SDK v44.1.0 integration via `square-legacy` npm alias
- ✅ Complete cart system implementation with View Transitions persistence
- ✅ Real-time inventory validation and stock management with bulk validation
- ✅ Product variations with advanced type detection and attribute parsing
- ✅ News posts and legal pages written in the admin
- ✅ Netlify Blobs caching migration for distributed state
- ✅ QuickView modal with full add-to-cart functionality
- ✅ Sale pricing system with discount badges and filtering
- ✅ Enhanced image optimization with format detection (AVIF, WebP)
- ✅ Back-in-stock notification system with Netlify Blobs storage
- ✅ Email notifications via Resend (orders, shipping, pickups, BIS)
- ✅ Order management dashboard (shipping, pickups, archive)
- ✅ Admin dashboard with needs attention summary

---

Built with ❤️ using Astro, TypeScript, and Square Commerce APIs

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ARTIST', 'CUSTOMER', 'ADMIN');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TaxonomyAxis" AS ENUM ('MOVEMENT', 'MEDIUM', 'SUBJECT');

-- CreateEnum
CREATE TYPE "PricingMode" AS ENUM ('FIXED', 'VARIABLE');

-- CreateEnum
CREATE TYPE "ArtworkStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'AVAILABLE', 'RESERVED', 'IN_AUCTION', 'SOLD', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ArtworkOrientation" AS ENUM ('LANDSCAPE', 'PORTRAIT', 'SQUARE', 'PANORAMIC');

-- CreateEnum
CREATE TYPE "BidOfferType" AS ENUM ('AUCTION', 'OFFER');

-- CreateEnum
CREATE TYPE "BidOfferStatus" AS ENUM ('ACTIVE', 'OUTBID', 'ACCEPTED', 'COUNTERED', 'DECLINED', 'WON', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GalleryVisibility" AS ENUM ('PRIVATE', 'SHARED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'REQUIRES_ACTION', 'PAID', 'ESCROW_HELD', 'RELEASED', 'REFUNDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ShippingStatus" AS ENUM ('PENDING_PACKING', 'LABEL_CREATED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_INVESTIGATION', 'RESOLVED_REFUND', 'RESOLVED_RELEASE', 'CLOSED');

-- CreateTable
CREATE TABLE "users" (
    "user_id" UUID NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "full_name" TEXT NOT NULL,
    "avatar_url" TEXT,
    "kyc_status" "KycStatus" NOT NULL DEFAULT 'PENDING',
    "payout_account_id" TEXT,
    "artist_bio" TEXT,
    "portfolio_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "oauth_provider" TEXT,
    "oauth_provider_id" TEXT,
    "refresh_token_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "addresses" (
    "address_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Primary',
    "recipient_name" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "postal_code" TEXT NOT NULL,
    "country_code" VARCHAR(2) NOT NULL DEFAULT 'US',
    "phone" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "addresses_pkey" PRIMARY KEY ("address_id")
);

-- CreateTable
CREATE TABLE "categories" (
    "category_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "taxonomy_axis" "TaxonomyAxis" NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "commission_rate_percent" DECIMAL(5,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("category_id")
);

-- CreateTable
CREATE TABLE "artworks" (
    "artwork_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "medium" TEXT NOT NULL,
    "substrate" TEXT NOT NULL,
    "dimensions_cm" TEXT NOT NULL,
    "width_cm" DECIMAL(8,2) NOT NULL,
    "height_cm" DECIMAL(8,2) NOT NULL,
    "depth_cm" DECIMAL(8,2),
    "orientation" "ArtworkOrientation" NOT NULL,
    "dominant_colors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "year_created" INTEGER NOT NULL,
    "edition_info" TEXT NOT NULL DEFAULT 'Unique Original',
    "provenance" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pricing_mode" "PricingMode" NOT NULL,
    "base_price" DECIMAL(12,2) NOT NULL,
    "reserve_price" DECIMAL(12,2),
    "min_bid_increment" DECIMAL(12,2),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "ArtworkStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "auction_start_at" TIMESTAMP(3),
    "auction_end_at" TIMESTAMP(3),
    "original_s3_key" TEXT,
    "thumbnail_key" TEXT,
    "card_key" TEXT,
    "zoom_preview_key" TEXT,
    "is_watermarked" BOOLEAN NOT NULL DEFAULT true,
    "originality_approved" BOOLEAN NOT NULL DEFAULT false,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "artworks_pkey" PRIMARY KEY ("artwork_id")
);

-- CreateTable
CREATE TABLE "artwork_categories" (
    "artwork_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artwork_categories_pkey" PRIMARY KEY ("artwork_id","category_id")
);

-- CreateTable
CREATE TABLE "bids_offers" (
    "bid_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "type" "BidOfferType" NOT NULL,
    "bid_status" "BidOfferStatus" NOT NULL DEFAULT 'ACTIVE',
    "parent_offer_id" UUID,
    "message" TEXT,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bids_offers_pkey" PRIMARY KEY ("bid_id")
);

-- CreateTable
CREATE TABLE "customer_galleries" (
    "gallery_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "gallery_name" TEXT NOT NULL,
    "description" TEXT,
    "visibility" "GalleryVisibility" NOT NULL DEFAULT 'PRIVATE',
    "share_token" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_galleries_pkey" PRIMARY KEY ("gallery_id")
);

-- CreateTable
CREATE TABLE "gallery_items" (
    "gallery_item_id" UUID NOT NULL,
    "gallery_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gallery_items_pkey" PRIMARY KEY ("gallery_item_id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "cart_item_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "include_framing" BOOLEAN NOT NULL DEFAULT false,
    "include_crating" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("cart_item_id")
);

-- CreateTable
CREATE TABLE "orders" (
    "order_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "artwork_id" UUID,
    "shipping_address_id" UUID,
    "shipping_address_snapshot" JSONB,
    "subtotal_amount" DECIMAL(12,2) NOT NULL,
    "framing_crating_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shipping_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "order_status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "reservation_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "order_item_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "framing_crating_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "commission_rate_percent" DECIMAL(5,2) NOT NULL,
    "platform_fee" DECIMAL(12,2) NOT NULL,
    "artist_net" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("order_item_id")
);

-- CreateTable
CREATE TABLE "payments" (
    "payment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "artwork_id" UUID,
    "provider" TEXT NOT NULL,
    "provider_payment_intent_id" TEXT,
    "provider_webhook_event_id" TEXT,
    "gross_amount" DECIMAL(12,2) NOT NULL,
    "platform_fee" DECIMAL(12,2) NOT NULL,
    "gateway_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "artist_net" DECIMAL(12,2) NOT NULL,
    "commission_rate_percent" DECIMAL(5,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "escrow_released_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("payment_id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "shipment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "carrier" TEXT NOT NULL,
    "service_level" TEXT,
    "tracking_number" TEXT,
    "label_url" TEXT,
    "insured_value" DECIMAL(12,2) NOT NULL,
    "shipping_status" "ShippingStatus" NOT NULL DEFAULT 'PENDING_PACKING',
    "packing_guidelines_sent_at" TIMESTAMP(3),
    "coa_pdf_url" TEXT,
    "invoice_pdf_url" TEXT,
    "dispatched_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "tracking_events" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("shipment_id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "description" TEXT,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "disputes" (
    "dispute_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "shipment_id" UUID,
    "opened_by_user_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "evidence_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_notes" TEXT,
    "resolved_by_user_id" UUID,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "disputes_pkey" PRIMARY KEY ("dispute_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_kyc_status_idx" ON "users"("kyc_status");

-- CreateIndex
CREATE INDEX "users_oauth_provider_oauth_provider_id_idx" ON "users"("oauth_provider", "oauth_provider_id");

-- CreateIndex
CREATE INDEX "addresses_user_id_idx" ON "addresses"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_parent_id_idx" ON "categories"("parent_id");

-- CreateIndex
CREATE INDEX "categories_slug_idx" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_taxonomy_axis_parent_id_idx" ON "categories"("taxonomy_axis", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "artworks_slug_key" ON "artworks"("slug");

-- CreateIndex
CREATE INDEX "artworks_artist_id_idx" ON "artworks"("artist_id");

-- CreateIndex
CREATE INDEX "artworks_category_id_idx" ON "artworks"("category_id");

-- CreateIndex
CREATE INDEX "artworks_status_idx" ON "artworks"("status");

-- CreateIndex
CREATE INDEX "artworks_pricing_mode_idx" ON "artworks"("pricing_mode");

-- CreateIndex
CREATE INDEX "artworks_auction_end_at_idx" ON "artworks"("auction_end_at");

-- CreateIndex
CREATE INDEX "artworks_created_at_idx" ON "artworks"("created_at");

-- CreateIndex
CREATE INDEX "artwork_categories_artwork_id_idx" ON "artwork_categories"("artwork_id");

-- CreateIndex
CREATE INDEX "artwork_categories_category_id_idx" ON "artwork_categories"("category_id");

-- CreateIndex
CREATE INDEX "bids_offers_artwork_id_idx" ON "bids_offers"("artwork_id");

-- CreateIndex
CREATE INDEX "bids_offers_customer_id_idx" ON "bids_offers"("customer_id");

-- CreateIndex
CREATE INDEX "bids_offers_parent_offer_id_idx" ON "bids_offers"("parent_offer_id");

-- CreateIndex
CREATE INDEX "bids_offers_created_at_idx" ON "bids_offers"("created_at");

-- CreateIndex
CREATE INDEX "bids_offers_artwork_id_created_at_idx" ON "bids_offers"("artwork_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "customer_galleries_share_token_key" ON "customer_galleries"("share_token");

-- CreateIndex
CREATE INDEX "customer_galleries_customer_id_idx" ON "customer_galleries"("customer_id");

-- CreateIndex
CREATE INDEX "customer_galleries_share_token_idx" ON "customer_galleries"("share_token");

-- CreateIndex
CREATE INDEX "gallery_items_gallery_id_idx" ON "gallery_items"("gallery_id");

-- CreateIndex
CREATE INDEX "gallery_items_artwork_id_idx" ON "gallery_items"("artwork_id");

-- CreateIndex
CREATE UNIQUE INDEX "gallery_items_gallery_id_artwork_id_key" ON "gallery_items"("gallery_id", "artwork_id");

-- CreateIndex
CREATE INDEX "cart_items_customer_id_idx" ON "cart_items"("customer_id");

-- CreateIndex
CREATE INDEX "cart_items_artwork_id_idx" ON "cart_items"("artwork_id");

-- CreateIndex
CREATE UNIQUE INDEX "cart_items_customer_id_artwork_id_key" ON "cart_items"("customer_id", "artwork_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");

-- CreateIndex
CREATE INDEX "orders_artwork_id_idx" ON "orders"("artwork_id");

-- CreateIndex
CREATE INDEX "orders_shipping_address_id_idx" ON "orders"("shipping_address_id");

-- CreateIndex
CREATE INDEX "orders_order_status_idx" ON "orders"("order_status");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_artwork_id_idx" ON "order_items"("artwork_id");

-- CreateIndex
CREATE INDEX "order_items_artist_id_idx" ON "order_items"("artist_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_payment_intent_id_key" ON "payments"("provider_payment_intent_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_webhook_event_id_key" ON "payments"("provider_webhook_event_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "payments_customer_id_idx" ON "payments"("customer_id");

-- CreateIndex
CREATE INDEX "payments_artwork_id_idx" ON "payments"("artwork_id");

-- CreateIndex
CREATE INDEX "payments_payment_status_idx" ON "payments"("payment_status");

-- CreateIndex
CREATE INDEX "payments_created_at_idx" ON "payments"("created_at");

-- CreateIndex
CREATE INDEX "shipments_order_id_idx" ON "shipments"("order_id");

-- CreateIndex
CREATE INDEX "shipments_tracking_number_idx" ON "shipments"("tracking_number");

-- CreateIndex
CREATE INDEX "shipments_shipping_status_idx" ON "shipments"("shipping_status");

-- CreateIndex
CREATE INDEX "platform_settings_updated_by_idx" ON "platform_settings"("updated_by");

-- CreateIndex
CREATE INDEX "disputes_order_id_idx" ON "disputes"("order_id");

-- CreateIndex
CREATE INDEX "disputes_shipment_id_idx" ON "disputes"("shipment_id");

-- CreateIndex
CREATE INDEX "disputes_opened_by_user_id_idx" ON "disputes"("opened_by_user_id");

-- CreateIndex
CREATE INDEX "disputes_resolved_by_user_id_idx" ON "disputes"("resolved_by_user_id");

-- CreateIndex
CREATE INDEX "disputes_status_idx" ON "disputes"("status");

-- AddForeignKey
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("category_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("category_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_categories" ADD CONSTRAINT "artwork_categories_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_categories" ADD CONSTRAINT "artwork_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("category_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids_offers" ADD CONSTRAINT "bids_offers_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids_offers" ADD CONSTRAINT "bids_offers_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bids_offers" ADD CONSTRAINT "bids_offers_parent_offer_id_fkey" FOREIGN KEY ("parent_offer_id") REFERENCES "bids_offers"("bid_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_galleries" ADD CONSTRAINT "customer_galleries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gallery_items" ADD CONSTRAINT "gallery_items_gallery_id_fkey" FOREIGN KEY ("gallery_id") REFERENCES "customer_galleries"("gallery_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gallery_items" ADD CONSTRAINT "gallery_items_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shipping_address_id_fkey" FOREIGN KEY ("shipping_address_id") REFERENCES "addresses"("address_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("artwork_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("shipment_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_user_id_fkey" FOREIGN KEY ("opened_by_user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

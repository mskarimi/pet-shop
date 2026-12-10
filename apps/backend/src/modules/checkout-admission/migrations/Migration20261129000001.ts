import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261129000001 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table "checkout_admission" (
      "id" text not null primary key, "cart_id" text not null, "customer_id" text not null,
      "method" text not null check ("method" in ('sep', 'wallet')), "active" boolean not null default true,
      "status" text not null check ("status" in ('reserved', 'verified', 'applied', 'review', 'released')),
      "amount" numeric null, "raw_amount" jsonb null, "currency_code" text not null, "wallet_account_id" text null,
      "payment_collection_id" text null, "payment_session_id" text null, "purchase_snapshot" jsonb null,
      "gateway_transaction_id" text null, "verified_amount" numeric null, "raw_verified_amount" jsonb null,
      "verified_at" timestamptz null, "order_id" text null, "payment_id" text null,
      "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null
    );`)
    this.addSql('create unique index "IDX_checkout_admission_active_cart" on "checkout_admission" ("cart_id") where "active" = true and "deleted_at" is null;')
    this.addSql('create unique index "IDX_checkout_admission_sep_transaction" on "checkout_admission" ("method", "gateway_transaction_id") where "deleted_at" is null;')
    this.addSql('create unique index "IDX_checkout_admission_session" on "checkout_admission" ("payment_session_id") where "deleted_at" is null;')
    this.addSql('create index "IDX_checkout_admission_deleted_at" on "checkout_admission" ("deleted_at") where "deleted_at" is not null;')
  }

  async down(): Promise<void> {
    this.addSql('drop table if exists "checkout_admission";')
  }
}

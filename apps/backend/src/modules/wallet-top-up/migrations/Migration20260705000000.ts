import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260705000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "wallet_top_up" ("id" text not null, "customer_id" text not null, "amount" numeric not null, "currency_code" text not null, "gateway" text not null, "status" text not null, "payment_reference" text not null, "gateway_transaction_id" text null, "store_credit_account_id" text null, "store_credit_transaction_id" text null, "failure_reason" text null, "verification_metadata" jsonb null, "processed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "wallet_top_up_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_wallet_top_up_payment_reference_unique" on "wallet_top_up" ("payment_reference") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_wallet_top_up_customer_id" on "wallet_top_up" ("customer_id") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_wallet_top_up_status" on "wallet_top_up" ("status") where deleted_at is null;`)
    this.addSql(`create unique index if not exists "IDX_wallet_top_up_credit_tx_unique" on "wallet_top_up" ("store_credit_transaction_id") where deleted_at is null and store_credit_transaction_id is not null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "wallet_top_up" cascade;`)
  }
}

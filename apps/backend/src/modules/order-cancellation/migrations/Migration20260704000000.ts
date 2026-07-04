import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260704000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "order_cancellation" ("id" text not null, "order_id" text not null, "customer_id" text not null, "amount" numeric null, "currency_code" text null, "status" text not null, "reason" text null, "store_credit_account_id" text null, "store_credit_transaction_id" text null, "error_message" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_cancellation_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_order_cancellation_active_order_unique" on "order_cancellation" ("order_id") where deleted_at is null and status in ('pending', 'completed');`)
    this.addSql(`create index if not exists "IDX_order_cancellation_order_id" on "order_cancellation" ("order_id") where deleted_at is null;`)
    this.addSql(`create unique index if not exists "IDX_order_cancellation_credited_order_unique" on "order_cancellation" ("order_id") where deleted_at is null and store_credit_transaction_id is not null;`)
    this.addSql(`create index if not exists "IDX_order_cancellation_customer_id" on "order_cancellation" ("customer_id") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_order_cancellation_deleted_at" on "order_cancellation" ("deleted_at") where deleted_at is not null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "order_cancellation" cascade;`)
  }
}

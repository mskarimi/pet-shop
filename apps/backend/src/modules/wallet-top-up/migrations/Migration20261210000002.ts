import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261210000002 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table "wallet_top_up"
      add column if not exists "idempotency_key" text null,
      add column if not exists "issuance_state" text null,
      add column if not exists "issuance_claim_token" text null,
      add column if not exists "issuance_claim_expires_at" timestamptz null,
      add column if not exists "gateway_expected_terminal" text null,
      add column if not exists "gateway_terminal_code" text null,
      add column if not exists "gateway_link" text null,
      add column if not exists "gateway_request_started_at" timestamptz null,
      add column if not exists "gateway_evidence" jsonb null,
      add column if not exists "callback_received_at" timestamptz null,
      add column if not exists "next_check_at" timestamptz null,
      add column if not exists "gateway_retry_count" integer not null default 0,
      add column if not exists "local_retry_count" integer not null default 0,
      add column if not exists "local_recovery_held" boolean not null default false,
      add column if not exists "unpaid_poll_observed" boolean not null default false,
      add column if not exists "verified_amount" numeric null,
      add column if not exists "verified_at" timestamptz null,
      add column if not exists "bank_tracking_code" text null,
      add column if not exists "link_closed_at" timestamptz null,
      add column if not exists "active_unresolved" boolean not null default false;`)

    this.addSql(`create unique index if not exists "IDX_wallet_top_up_customer_idempotency"
      on "wallet_top_up" ("customer_id", "idempotency_key")
      where "deleted_at" is null and "idempotency_key" is not null;`)

    this.addSql(`create unique index if not exists "IDX_wallet_top_up_active_unresolved_sep"
      on "wallet_top_up" ("customer_id")
      where "deleted_at" is null and "gateway" = 'sep' and "active_unresolved" = true;`)

    this.addSql(`create unique index if not exists "IDX_wallet_top_up_sep_trx"
      on "wallet_top_up" ("gateway", "gateway_transaction_id")
      where "deleted_at" is null and "gateway" = 'sep' and "gateway_transaction_id" is not null;`)

    this.addSql(`create index if not exists "IDX_wallet_top_up_reconcile_due"
      on "wallet_top_up" ("gateway", "next_check_at", "id")
      where "deleted_at" is null and "gateway" = 'sep' and "next_check_at" is not null;`)

    this.addSql(`create table if not exists "wallet_top_up_gateway_call" (
      "id" text not null,
      "top_up_id" text not null,
      "operation" text not null,
      "requested_at" timestamptz not null,
      "completed_at" timestamptz null,
      "observation" jsonb null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "wallet_top_up_gateway_call_pkey" primary key ("id")
    );`)

    this.addSql(`create index if not exists "IDX_wtu_gateway_call_top_up_requested"
      on "wallet_top_up_gateway_call" ("top_up_id", "requested_at", "id")
      where "deleted_at" is null;`)

    this.addSql(`create table if not exists "wallet_top_up_discrepancy_review" (
      "id" text not null,
      "top_up_id" text not null,
      "customer_id" text not null,
      "currency_code" text not null,
      "status" text not null,
      "discrepancy_key" text not null,
      "source" text not null,
      "summary" text null,
      "evidence" jsonb null,
      "decision_id" text null,
      "decision_type" text null,
      "approved_amount" numeric null,
      "operator_id" text null,
      "reason" text null,
      "evidence_reference" text null,
      "store_credit_account_id" text null,
      "store_credit_transaction_id" text null,
      "resolved_at" timestamptz null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "wallet_top_up_discrepancy_review_pkey" primary key ("id")
    );`)

    this.addSql(`create unique index if not exists "IDX_wtu_review_active_top_up"
      on "wallet_top_up_discrepancy_review" ("top_up_id")
      where "deleted_at" is null and "status" in ('open', 'insufficient_balance');`)

    this.addSql(`create unique index if not exists "IDX_wtu_review_decision_id"
      on "wallet_top_up_discrepancy_review" ("decision_id")
      where "deleted_at" is null and "decision_id" is not null;`)

    this.addSql(`create index if not exists "IDX_wtu_review_top_up_key"
      on "wallet_top_up_discrepancy_review" ("top_up_id", "discrepancy_key")
      where "deleted_at" is null;`)

    this.addSql(`create unique index if not exists "IDX_store_credit_top_up_adjustment_reference"
      on "store_credit_account_transaction" ("reference_id")
      where "reference" = 'wallet_top_up_adjustment' and "reference_id" is not null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_store_credit_top_up_adjustment_reference";`)
    this.addSql(`drop table if exists "wallet_top_up_discrepancy_review" cascade;`)
    this.addSql(`drop table if exists "wallet_top_up_gateway_call" cascade;`)
    this.addSql(`drop index if exists "IDX_wallet_top_up_reconcile_due";`)
    this.addSql(`drop index if exists "IDX_wallet_top_up_sep_trx";`)
    this.addSql(`drop index if exists "IDX_wallet_top_up_active_unresolved_sep";`)
    this.addSql(`drop index if exists "IDX_wallet_top_up_customer_idempotency";`)
    this.addSql(`alter table "wallet_top_up"
      drop column if exists "idempotency_key",
      drop column if exists "issuance_state",
      drop column if exists "issuance_claim_token",
      drop column if exists "issuance_claim_expires_at",
      drop column if exists "gateway_expected_terminal",
      drop column if exists "gateway_terminal_code",
      drop column if exists "gateway_link",
      drop column if exists "gateway_request_started_at",
      drop column if exists "gateway_evidence",
      drop column if exists "callback_received_at",
      drop column if exists "next_check_at",
      drop column if exists "gateway_retry_count",
      drop column if exists "local_retry_count",
      drop column if exists "local_recovery_held",
      drop column if exists "unpaid_poll_observed",
      drop column if exists "verified_amount",
      drop column if exists "verified_at",
      drop column if exists "bank_tracking_code",
      drop column if exists "link_closed_at",
      drop column if exists "active_unresolved";`)
  }
}

import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261210000001 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "sep_transaction_claim" ("id" text not null, "namespace" text not null, "gateway_transaction_id" text not null, "purpose" text not null, "attempt_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "sep_transaction_claim_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_sep_transaction_claim_namespace_trx" on "sep_transaction_claim" ("namespace", "gateway_transaction_id") where "deleted_at" is null;`)
    this.addSql(`create index if not exists "IDX_sep_transaction_claim_purpose_attempt" on "sep_transaction_claim" ("purpose", "attempt_id") where "deleted_at" is null;`)

    this.addSql(`do $migration$
      begin
        if exists (
          select 1 from "checkout_admission"
          where "method" = 'sep' and "gateway_transaction_id" is not null and "deleted_at" is null
          group by (case when "gateway_expected_terminal" is null then 'fixture' else 'live' end), "gateway_transaction_id"
          having count(*) > 1
        ) then
          raise exception 'Duplicate checkout_admission SEP transaction bindings require explicit reconciliation before migration';
        end if;

        if to_regclass('public.wallet_top_up') is not null then
          if exists (
            select 1
            from "checkout_admission" ca
            join "wallet_top_up" wtu
              on wtu."gateway" = 'sep'
              and wtu."gateway_transaction_id" = ca."gateway_transaction_id"
              and wtu."deleted_at" is null
            where ca."method" = 'sep'
              and ca."gateway_transaction_id" is not null
              and ca."deleted_at" is null
          ) then
            raise exception 'Cross-purpose SEP transaction conflict between checkout_admission and wallet_top_up';
          end if;
        end if;
      end $migration$;`)

    this.addSql(`insert into "sep_transaction_claim" ("id", "namespace", "gateway_transaction_id", "purpose", "attempt_id")
      select
        'septx_mig_' || "id",
        case when "gateway_expected_terminal" is null then 'fixture' else 'live' end,
        "gateway_transaction_id",
        'checkout',
        "id"
      from "checkout_admission"
      where "method" = 'sep' and "gateway_transaction_id" is not null and "deleted_at" is null
      on conflict do nothing;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "sep_transaction_claim" cascade;`)
  }
}

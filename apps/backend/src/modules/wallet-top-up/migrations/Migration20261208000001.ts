import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261208000001 extends Migration {
  async up(): Promise<void> {
    this.addSql(`do $migration$
      begin
        if exists (
          select 1 from "store_credit_account_transaction"
          where "type" = 'credit' and "reference" = 'wallet_top_up' and "reference_id" is not null
          group by "reference_id" having count(*) > 1
        ) then
          raise exception 'Duplicate wallet top-up ledger references require explicit reconciliation before migration';
        end if;
      end $migration$;`)
    this.addSql(`create unique index "IDX_store_credit_top_up_credit_reference"
      on "store_credit_account_transaction" ("reference_id")
      where "type" = 'credit' and "reference" = 'wallet_top_up';`)
  }

  async down(): Promise<void> {
    this.addSql('drop index if exists "IDX_store_credit_top_up_credit_reference";')
  }
}

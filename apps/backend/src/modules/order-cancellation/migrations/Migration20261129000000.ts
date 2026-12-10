import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261129000000 extends Migration {
  async up(): Promise<void> {
    // Keep the invariant for the lifetime of the reference, even if an
    // operator soft-deletes a ledger row. Other loyalty operations are unchanged.
    this.addSql(`create unique index "IDX_store_credit_settlement_credit_reference"
      on "store_credit_account_transaction" ("reference", "reference_id")
      where "type" = 'credit' and "reference" in ('order_cancellation', 'sep_unapplied_payment');`)
  }

  async down(): Promise<void> {
    this.addSql('drop index if exists "IDX_store_credit_settlement_credit_reference";')
  }
}

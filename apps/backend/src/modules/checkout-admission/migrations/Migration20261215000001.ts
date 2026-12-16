import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261215000001 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "sep_transaction_claim" add column "payable_link_key" text null;')
    this.addSql('create unique index "IDX_sep_transaction_claim_payable_link" on "sep_transaction_claim" ("namespace", "payable_link_key") where "deleted_at" is null;')
  }

  async down(): Promise<void> {
    this.addSql('drop index "IDX_sep_transaction_claim_payable_link";')
    this.addSql('alter table "sep_transaction_claim" drop column "payable_link_key";')
  }
}

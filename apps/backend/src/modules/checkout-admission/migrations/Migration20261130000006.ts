import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000006 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "store_tracking_code" text null, add column "bank_tracking_code" text null;')
    this.addSql('update "checkout_admission" set "store_tracking_code" = "id" where "method" = \'sep\';')
    this.addSql('create unique index "IDX_checkout_admission_store_tracking" on "checkout_admission" ("store_tracking_code") where "deleted_at" is null;')
    this.addSql('create index "IDX_checkout_admission_bank_tracking" on "checkout_admission" ("bank_tracking_code") where "deleted_at" is null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "store_tracking_code", drop column "bank_tracking_code";')
  }
}

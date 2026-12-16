import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261215000002 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "link_issued_at" timestamptz null;')
    this.addSql('alter table "checkout_admission" add column "link_expires_at" timestamptz null;')
    this.addSql('alter table "checkout_admission" add column "inquiry_slots_completed" integer not null default 0;')
    this.addSql('alter table "checkout_admission" add column "inquiry_slot_reclaimed" boolean not null default false;')
    this.addSql('alter table "checkout_admission" add column "inquiry_slot_started_at" timestamptz null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "inquiry_slot_started_at";')
    this.addSql('alter table "checkout_admission" drop column "inquiry_slot_reclaimed";')
    this.addSql('alter table "checkout_admission" drop column "inquiry_slots_completed";')
    this.addSql('alter table "checkout_admission" drop column "link_expires_at";')
    this.addSql('alter table "checkout_admission" drop column "link_issued_at";')
  }
}

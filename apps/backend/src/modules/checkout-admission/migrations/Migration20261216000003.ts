import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261216000003 extends Migration {
  async up(): Promise<void> {
    this.addSql(
      'create table if not exists "sep_terminal_lease" (' +
      '"id" text not null primary key, ' +
      '"terminal_code" text not null, ' +
      '"operation" text not null, ' +
      '"purpose" text not null, ' +
      '"priority" integer not null, ' +
      '"deadline_at" timestamptz not null, ' +
      '"state" text not null, ' +
      '"acquired_at" timestamptz null, ' +
      '"expires_at" timestamptz not null, ' +
      '"created_at" timestamptz not null default now()' +
      ");",
    )
    this.addSql(
      'create index if not exists "IDX_sep_terminal_lease_queue" ' +
      'on "sep_terminal_lease" ("terminal_code", "state", "priority", "deadline_at", "created_at", "id");',
    )
    this.addSql(
      'create index if not exists "IDX_sep_terminal_lease_expires" ' +
      'on "sep_terminal_lease" ("expires_at");',
    )
    this.addSql(
      'create table if not exists "sep_terminal_backoff" (' +
      '"terminal_code" text not null primary key, ' +
      '"backoff_until" timestamptz not null, ' +
      '"reason" text not null, ' +
      '"updated_at" timestamptz not null default now()' +
      ");",
    )
  }

  async down(): Promise<void> {
    this.addSql('drop table if exists "sep_terminal_backoff";')
    this.addSql('drop table if exists "sep_terminal_lease";')
  }
}

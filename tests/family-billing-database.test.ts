import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;
let familyId: string;
const owner = "00000000-0000-0000-0000-000000000001";
const reader = "00000000-0000-0000-0000-000000000002";
const outsider = "00000000-0000-0000-0000-000000000003";

async function as(uid: string) {
  await db.query("reset role");
  await db.query("select set_config('test.uid',$1,false)", [uid]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    `create schema auth; create table auth.users(id uuid primary key, email text); create role authenticated; create role service_role; create role anon; create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;`,
  );
  for (const file of readdirSync("supabase/migrations").sort()) {
    await db.exec(
      readFileSync(`supabase/migrations/${file}`, "utf8").replace(
        'create extension if not exists "pgcrypto";',
        "",
      ),
    );
  }
  await db.query(
    "insert into auth.users values($1,'owner@example.com'),($2,'reader@example.com'),($3,'outsider@example.com')",
    [owner, reader, outsider],
  );
  await as(owner);
  familyId = (
    await db.query<{ id: string }>("select create_family('Family','Parent') as id")
  ).rows[0].id;
  await db.query(
    "insert into family_members(family_id,user_id,display_name,email,role) values($1,$2,'Nana','reader@example.com','reader')",
    [familyId, reader],
  );
  await as(outsider);
  await db.query("select create_family('Other family','Outsider')");
  await db.query("reset role");
  await db.query(
    "insert into family_billing(family_id, monthly_amount_cents) values($1, 8000)",
    [familyId],
  );
  // Supabase grants these by default; the test database does not.
  await db.exec(
    "grant usage on schema public to authenticated; grant select on family_members to authenticated",
  );
}, 20000);

afterAll(async () => {
  await db?.close();
});

async function visibleAmounts(uid: string) {
  await as(uid);
  await db.query("set role authenticated");
  const { rows } = await db.query<{ monthly_amount_cents: number }>(
    "select monthly_amount_cents from family_billing",
  );
  await db.query("reset role");
  return rows.map((row) => row.monthly_amount_cents);
}

it("lets the family's parents read their plan", async () => {
  expect(await visibleAmounts(owner)).toEqual([8000]);
});

it("hides the plan from readers and other families", async () => {
  expect(await visibleAmounts(reader)).toEqual([]);
  expect(await visibleAmounts(outsider)).toEqual([]);
});

it("does not let a parent change their own price", async () => {
  await as(owner);
  await db.query("set role authenticated");
  await expect(
    db.query("update family_billing set monthly_amount_cents = 1"),
  ).rejects.toThrow();
  await db.query("reset role");
  const { rows } = await db.query<{ monthly_amount_cents: number }>(
    "select monthly_amount_cents from family_billing",
  );
  expect(rows[0].monthly_amount_cents).toBe(8000);
});

it("rejects non-positive amounts", async () => {
  await db.query("reset role");
  await expect(
    db.query("update family_billing set monthly_amount_cents = 0"),
  ).rejects.toThrow();
});

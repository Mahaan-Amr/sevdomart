import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";

import {
  assertInteractiveTargets,
  assertMinimumContrast,
  assertNoHorizontalOverflow,
} from "../helpers/visual-assertions";
import {
  sellerBulkPreparationTestMobiles,
  visualProjectIndex,
} from "../helpers/visual-projects";
import { createSellerWorkspaceFixture } from "../helpers/seller-workspace-fixture";

test.use({ hasTouch: true });

test("seller recovers an interrupted bulk request and sees each order's current state", async ({
  page,
}, testInfo) => {
  const index = visualProjectIndex(testInfo.project.name);
  const fixture = await createSellerWorkspaceFixture(page, {
    mobile: sellerBulkPreparationTestMobiles[index]!,
    slug: `bulk-preparation-${index}`,
    storeName: "خانه آماده‌سازی",
  });
  const [first, second, cancelled, retryable] = Array.from({ length: 4 }, () =>
    randomUUID(),
  ) as [string, string, string, string];
  const names = new Map([
    [first, "ظرف سرامیکی دست‌ساز با لعاب آبی و نقش برجسته برای میز پذیرایی"],
    [second, "ماگ سرامیکی"],
    [cancelled, "گلدان سفالی"],
    [retryable, "بشقاب دست‌ساز"],
  ]);
  const transitioned = new Set<string>();
  const requests: { key?: string; ids: string[] }[] = [];
  let releaseFirst!: () => void;
  const pending = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const unavailable = await page.request.post(
      "/api/seller/orders/fulfillment/start-preparation",
      { headers: { "idempotency-key": randomUUID() }, data: { orderIds: [first] } },
    );
    expect(unavailable.status()).toBe(200);
    expect(await unavailable.json()).toEqual({
      results: [{ orderId: first, outcome: "UNAVAILABLE" }],
    });

    await page.route("**/api/seller/orders", (route) =>
      route.fulfill({
        json: {
          orders: [...names].map(([orderId, name]) => ({
            orderId,
            status:
              requests.length && orderId === cancelled
                ? "CANCELLATION_PENDING_REFUND"
                : "PAID",
            total: { amount: 12500000, currency: "IRR" },
            paidAt: "2026-08-31T07:00:00.000Z",
            createdAt: "2026-08-31T06:00:00.000Z",
            itemCount: 1,
            itemNames: [name],
          })),
        },
      }),
    );
    await page.route("**/api/seller/orders/*/fulfillment", (route) => {
      const orderId = new URL(route.request().url()).pathname.split("/")[4]!;
      const preparing = transitioned.has(orderId);
      return route.fulfill({
        json: {
          orderId,
          status: preparing ? "PREPARING" : "ACTION_REQUIRED",
          nextStatus: preparing ? "SHIPPED" : "PREPARING",
          timeline: [
            {
              status: "ACTION_REQUIRED",
              actor: { type: "SYSTEM" },
              occurredAt: "2026-08-31T07:00:00.000Z",
              correlationId: randomUUID(),
            },
          ],
        },
      });
    });
    await page.route(
      "**/api/seller/orders/fulfillment/start-preparation",
      async (route) => {
        const { orderIds } = route.request().postDataJSON() as { orderIds: string[] };
        requests.push({
          key: route.request().headers()["idempotency-key"],
          ids: orderIds,
        });
        if (requests.length === 1) {
          transitioned.add(first);
          transitioned.add(second);
          await pending;
          await route.abort("connectionreset");
          return;
        }
        if (requests.length === 3) transitioned.add(retryable);
        await route.fulfill({
          json: {
            results: orderIds.map((orderId) => ({
              orderId,
              outcome:
                orderId === cancelled
                  ? "UNAVAILABLE"
                  : transitioned.has(orderId)
                    ? "PREPARING"
                    : "RETRYABLE",
            })),
          },
        });
      },
    );

    await page.goto("/seller/orders");
    const fresh = page.getByRole("region", { name: "آماده‌سازی را شروع کنید" });
    const begin = fresh.getByRole("button", { name: "انتخاب سفارش‌ها" });
    await expect(fresh.getByRole("checkbox")).toHaveCount(0);
    await expect(begin).toBeVisible();
    await begin.tap();
    const firstCheckbox = fresh.getByRole("checkbox", {
      name: new RegExp(names.get(first)!),
    });
    await expect(firstCheckbox).toBeFocused();
    await firstCheckbox.press("Space");
    await expect(firstCheckbox).toBeChecked();
    await expect(firstCheckbox).toHaveCSS("outline-style", "solid");
    await expect(page).toHaveURL(/\/seller\/orders$/);
    const firstDetails = fresh.getByRole("link", {
      name: new RegExp(names.get(first)!),
    });
    await expect(firstDetails).toHaveAttribute("href", `/seller/orders/${first}`);
    await firstCheckbox.press("Tab");
    await expect(firstDetails).toBeFocused();
    const transitionSeconds = await firstCheckbox.evaluate((checkbox) =>
      Number.parseFloat(getComputedStyle(checkbox).transitionDuration),
    );
    expect(transitionSeconds).toBeLessThan(0.001);
    await assertInteractiveTargets(page, 'input[type="checkbox"]');
    await assertNoHorizontalOverflow(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const exit = fresh.getByRole("button", { name: "پایان انتخاب" });
    await exit.click();
    await begin.click();
    await expect(firstCheckbox).not.toBeChecked();
    for (const name of names.values()) {
      await fresh.getByRole("checkbox", { name: new RegExp(name) }).tap();
    }

    await expect(fresh.getByRole("status")).toContainText("۴ سفارش انتخاب شده");
    const submit = fresh.getByRole("button", { name: "شروع آماده‌سازی" });
    const submitTarget = await submit.boundingBox();
    expect(submitTarget?.height).toBeGreaterThanOrEqual(44);
    await assertMinimumContrast(submit);
    await submit.click();
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveCSS("opacity", "1");
    await assertMinimumContrast(submit);
    await expect.poll(() => requests.length).toBe(1);
    releaseFirst();
    await expect(
      page.getByRole("alert").filter({ hasText: "نتیجهٔ ثبت مشخص نیست" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "بررسی نتیجه و تلاش دوباره" }).click();
    const mixedResult = page
      .getByRole("status")
      .filter({ hasText: "آماده‌سازی ۲ سفارش شروع شد" });
    await expect(mixedResult).toContainText("۲ سفارش نیاز به رسیدگی دارد");
    await expect(mixedResult).toContainText(
      "وضعیت تازهٔ سفارش‌ها را در فهرست بررسی کنید.",
    );
    await expect(mixedResult).toContainText(
      "سفارش‌های قابل اقدام را می‌توانید دوباره انتخاب کنید.",
    );
    expect(requests[0]?.key).toBeTruthy();
    expect(requests[1]).toEqual(requests[0]);
    expect(requests[1]?.ids).toEqual([first, second, cancelled, retryable]);
    const preparing = page.getByRole("region", { name: "در حال آماده‌سازی" });
    await expect(preparing.getByRole("link")).toHaveCount(2);
    await expect(
      page.getByRole("region", { name: "در انتظار بازپرداخت" }),
    ).toContainText(names.get(cancelled)!);

    await begin.click();
    await expect(fresh.getByRole("checkbox")).toHaveCount(1);
    await fresh.getByRole("checkbox").click();
    await submit.click();
    await expect(fresh).toHaveCount(0);
    await expect(preparing.getByRole("link")).toHaveCount(3);
    await expect(
      page.getByRole("status").filter({ hasText: "آماده‌سازی ۱ سفارش شروع شد" }),
    ).toBeFocused();
    expect(requests[2]?.ids).toEqual([retryable]);
    expect(requests[2]?.key).not.toBe(requests[1]?.key);
  } finally {
    releaseFirst();
    await fixture.cleanup();
  }
});

test("seller starts preparation for three paid orders and sees their persisted timelines after reloading", async ({
  page,
}, testInfo) => {
  const index = visualProjectIndex(testInfo.project.name);
  const fixture = await createSellerWorkspaceFixture(page, {
    mobile: sellerBulkPreparationTestMobiles[4 + index]!,
    slug: `bulk-preparation-persisted-${index}`,
    storeName: "خانه آماده‌سازی گروهی",
  });
  const sql = postgres(
    process.env.DATABASE_URL ?? "postgresql://sevo:sevo_local@localhost:6432/sevo",
    { max: 1 },
  );
  const orders = ["کاسه سفالی", "لیوان سرامیکی", "بشقاب لعاب‌دار"].map((item) => ({
    item,
    cartId: randomUUID(),
    checkoutId: randomUUID(),
    orderId: randomUUID(),
  }));
  const orderIds = orders.map(({ orderId }) => orderId);

  try {
    await sql.begin(async (transaction) => {
      for (const { item, cartId, checkoutId, orderId } of orders) {
        await transaction`
          insert into order_carts (id, store_id, identity_id, status, revision, expires_at)
          values (${cartId}, ${fixture.storeId}, ${fixture.identityId}, 'CONVERTED', 1,
            now() + interval '1 day')
        `;
        await transaction`
          insert into order_checkout_preparations
            (checkout_revision, identity_id, cart_id, cart_revision, shipping_method_id,
             shipping_revision, policy_revision, snapshot, expires_at)
          values (${checkoutId}, ${fixture.identityId}, ${cartId}, 1, ${randomUUID()},
            1, 1, '{}', now() + interval '1 day')
        `;
        await transaction`
          insert into order_orders
            (id, identity_id, store_id, checkout_revision, reservation_id, status,
             total_amount, currency, reservation_expires_at, review_snapshot, paid_at)
          values (${orderId}, ${fixture.identityId}, ${fixture.storeId}, ${checkoutId},
            ${randomUUID()}, 'PAID', 100000, 'IRR', now() + interval '1 day', '{}', now())
        `;
        await transaction`
          insert into order_items
            (order_id, variant_id, product_id, name, quantity, unit_price_amount, publication_version)
          values (${orderId}, ${randomUUID()}, ${randomUUID()}, ${item}, 1, 100000, 1)
        `;
        await transaction`
          insert into fulfillment_orders
            (order_id, status, version, accepted_event_id, created_at, updated_at)
          values (${orderId}, 'ACTION_REQUIRED', 1, ${randomUUID()}, now(), now())
        `;
        await transaction`
          insert into fulfillment_timeline_entries
            (id, order_id, version, status, actor_type, correlation_id, occurred_at)
          values (${randomUUID()}, ${orderId}, 1, 'ACTION_REQUIRED', 'SYSTEM', ${randomUUID()}, now())
        `;
      }
    });

    await page.goto("/seller/orders");
    const fresh = page.getByRole("region", { name: "آماده‌سازی را شروع کنید" });
    await fresh.getByRole("button", { name: "انتخاب سفارش‌ها" }).tap();
    for (const { item } of orders) {
      await fresh.getByRole("checkbox", { name: new RegExp(item) }).tap();
    }
    await fresh.getByRole("button", { name: "شروع آماده‌سازی" }).tap();
    await expect(
      page.getByRole("status").filter({ hasText: "آماده‌سازی ۳ سفارش شروع شد" }),
    ).toBeVisible();
    await page.reload();
    const preparing = page.getByRole("region", { name: "در حال آماده‌سازی" });
    await expect(preparing.getByRole("link")).toHaveCount(3);
    await expect(fresh).toHaveCount(0);
    for (const { item, orderId } of orders) {
      await expect(
        preparing.getByRole("link", { name: new RegExp(item) }),
      ).toBeVisible();
      const response = await page.request.get(
        `/api/seller/orders/${orderId}/fulfillment`,
      );
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({
        status: "PREPARING",
        nextStatus: "SHIPPED",
        timeline: [{ status: "ACTION_REQUIRED" }, { status: "PREPARING" }],
      });
    }
  } finally {
    try {
      await sql.begin(async (transaction) => {
        await transaction`delete from fulfillment_idempotency_records where order_id in ${transaction(orderIds)}`;
        await transaction`delete from fulfillment_timeline_entries where order_id in ${transaction(orderIds)}`;
        await transaction`delete from fulfillment_orders where order_id in ${transaction(orderIds)}`;
        await transaction`delete from platform_outbox_events where aggregate_id in ${transaction(orderIds)}`;
        await transaction`delete from order_fulfillment_status_projections where order_id in ${transaction(orderIds)}`;
        await transaction`delete from order_items where order_id in ${transaction(orderIds)}`;
        await transaction`delete from order_orders where id in ${transaction(orderIds)}`;
        await transaction`delete from order_checkout_preparations where checkout_revision in ${transaction(orders.map(({ checkoutId }) => checkoutId))}`;
        await transaction`delete from order_carts where id in ${transaction(orders.map(({ cartId }) => cartId))}`;
      });
    } finally {
      await sql.end();
      await fixture.cleanup();
    }
  }
});

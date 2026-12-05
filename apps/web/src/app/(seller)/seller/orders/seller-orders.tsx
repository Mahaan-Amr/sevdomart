"use client";

import {
  sellerActionableOrderListContract,
  type SellerActionableOrder,
} from "@sevo/contracts/orders/v1";
import {
  fulfillmentTimelineContract,
  type FulfillmentStatus,
} from "@sevo/contracts/fulfillment/v1";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { formatIrrAsToman } from "../../../../lib/format-money";
import { isOverdueSellerPreparation } from "../../../../lib/seller-order-actionability";
import {
  BulkPreparationCheckbox,
  BulkPreparationControls,
  BulkPreparationFeedback,
  useBulkPreparation,
} from "./seller-bulk-preparation";
import bulkStyles from "./seller-bulk-preparation.module.css";
import styles from "./seller-orders.module.css";

type ListedOrder = {
  order: SellerActionableOrder;
  fulfillmentStatus?: FulfillmentStatus;
};

export function SellerOrders({
  overdueOnly = false,
  overdueAfterHours,
}: {
  overdueOnly?: boolean;
  overdueAfterHours?: number;
}) {
  const [orders, setOrders] = useState<ListedOrder[]>();
  const [failed, setFailed] = useState(false);
  const refreshOrders = useCallback(
    async (signal?: AbortSignal) => {
      if (overdueOnly && overdueAfterHours === undefined) {
        return false;
      }
      try {
        const response = await fetch("/api/seller/orders", {
          cache: "no-store",
          signal,
        });
        if (response.status === 401) {
          window.location.assign("/seller/login");
          return false;
        }
        const parsed = sellerActionableOrderListContract.safeParse(
          await response.json(),
        );
        if (!response.ok || !parsed.success) throw new Error("orders unavailable");
        const actionable = await Promise.all(
          parsed.data.orders.map(async (order) => {
            if (order.status === "CANCELLATION_PENDING_REFUND") {
              return overdueOnly ? undefined : { order };
            }
            const fulfillmentResponse = await fetch(
              `/api/seller/orders/${encodeURIComponent(order.orderId)}/fulfillment`,
              { cache: "no-store", signal },
            );
            // IDs come from the store-scoped actionable list. Here, 404 means the
            // fulfillment projection has not caught up with a newly paid order yet.
            if (fulfillmentResponse.status === 404) {
              return overdueOnly ? undefined : { order };
            }
            const fulfillment = fulfillmentTimelineContract.safeParse(
              await fulfillmentResponse.json(),
            );
            if (!fulfillmentResponse.ok || !fulfillment.success) {
              throw new Error("fulfillment unavailable");
            }
            if (!fulfillment.data.nextStatus) return undefined;
            if (!overdueOnly)
              return { order, fulfillmentStatus: fulfillment.data.status };
            return isOverdueSellerPreparation(
              fulfillment.data,
              new Date(),
              overdueAfterHours!,
            )
              ? { order, fulfillmentStatus: fulfillment.data.status }
              : undefined;
          }),
        );
        if (signal?.aborted) return false;
        setOrders(actionable.filter((order) => order !== undefined));
        return true;
      } catch {
        return false;
      }
    },
    [overdueAfterHours, overdueOnly],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refreshOrders(controller.signal).then((refreshed) => {
      if (!controller.signal.aborted) setFailed(!refreshed);
    });
    return () => controller.abort();
  }, [refreshOrders]);
  const bulk = useBulkPreparation(refreshOrders);
  return (
    <main className={styles.page}>
      <section className={styles.panel} aria-labelledby="orders-title">
        <h1 id="orders-title">
          {overdueOnly && overdueAfterHours !== undefined
            ? `آماده‌سازی‌های بیشتر از ${overdueAfterHours.toLocaleString("fa-IR")} ساعت`
            : overdueOnly
              ? "آماده‌سازی‌های معوق"
              : "سفارش‌های آماده اقدام"}
        </h1>
        <p className={styles.intro}>
          سفارش‌های پرداخت‌شده و کارهای بعدی آن‌ها را اینجا ببینید.
        </p>
        {!orders && !failed ? <p role="status">در حال دریافت سفارش‌ها…</p> : null}
        {failed ? <p role="alert">سفارش‌ها دریافت نشدند. دوباره تلاش کنید.</p> : null}
        {orders?.length === 0 ? (
          <p>
            {overdueOnly && overdueAfterHours !== undefined
              ? `فعلاً سفارشی با آماده‌سازی بیشتر از ${overdueAfterHours.toLocaleString("fa-IR")} ساعت نیست.`
              : "فعلاً سفارشی برای اقدام ندارید."}
          </p>
        ) : null}
        {!overdueOnly && <BulkPreparationFeedback bulk={bulk} />}
        {orderGroups.map(({ id, title, matches }) => {
          const group = orders?.filter(matches) ?? [];
          if (!group.length) return null;
          const canBulkPrepare = !overdueOnly && id === "ACTION_REQUIRED";
          const selecting = canBulkPrepare && bulk.selected !== null;
          return (
            <section className={styles.group} key={id} aria-label={title}>
              <h2>
                {title} <span>{group.length.toLocaleString("fa-IR")}</span>
              </h2>
              {canBulkPrepare && <BulkPreparationControls bulk={bulk} />}
              <ul className={styles.orders}>
                {group.map(({ order, fulfillmentStatus }, index) => (
                  <li
                    key={order.orderId}
                    className={selecting ? bulkStyles.selectableRow : undefined}
                  >
                    {selecting && (
                      <BulkPreparationCheckbox
                        bulk={bulk}
                        id={order.orderId}
                        label={itemSummary(order)}
                        first={index === 0}
                      />
                    )}
                    <Link
                      className={styles.orderLink}
                      aria-label={`${order.status === "PAID" ? "انجام سفارش" : "دیدن وضعیت بازپرداخت"}، ${itemSummary(order)}، ${order.orderId}`}
                      href={
                        order.status === "PAID"
                          ? `/seller/orders/${order.orderId}`
                          : `/seller/orders/${order.orderId}/refund`
                      }
                    >
                      <p className={styles.productName}>{itemSummary(order)}</p>
                      <div className={styles.orderHeader}>
                        <div>
                          <span className={styles.state}>
                            {order.status === "CANCELLATION_PENDING_REFUND"
                              ? "در انتظار بازپرداخت"
                              : statusLabel(fulfillmentStatus)}
                          </span>
                          <p className={styles.date}>
                            ثبت سفارش:{" "}
                            <time dateTime={order.createdAt}>
                              {new Intl.DateTimeFormat("fa-IR", {
                                dateStyle: "medium",
                                timeStyle: "short",
                                timeZone: "Asia/Tehran",
                              }).format(new Date(order.createdAt))}
                            </time>
                          </p>
                        </div>
                        <strong>{formatIrrAsToman(order.total.amount)}</strong>
                      </div>
                      <p className={styles.count}>
                        {order.itemCount.toLocaleString("fa-IR")} کالا
                      </p>
                      <span className={styles.action}>
                        {order.status === "PAID"
                          ? "انجام سفارش"
                          : "دیدن وضعیت بازپرداخت"}
                      </span>
                    </Link>
                    <details className={styles.identifier}>
                      <summary>شناسه سفارش</summary>
                      <span dir="ltr">{order.orderId}</span>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <Link className={styles.buyerSearchLink} href="/seller/orders/buyers">
          پیدا کردن خریدار یک سفارش
        </Link>
      </section>
    </main>
  );
}

function itemSummary(order: SellerActionableOrder) {
  const names = order.itemNames ?? [];
  if (!names.length) return "جزئیات کالا در سفارش";
  return (
    names.slice(0, 2).join("، ") +
    (names.length > 2
      ? ` و ${(names.length - 2).toLocaleString("fa-IR")} کالای دیگر`
      : "")
  );
}

const orderGroups: Array<{
  id: FulfillmentStatus | "PENDING_PROJECTION";
  title: string;
  matches: (entry: ListedOrder) => boolean;
}> = [
  {
    id: "ACTION_REQUIRED",
    title: "آماده‌سازی را شروع کنید",
    matches: ({ order, fulfillmentStatus }) =>
      order.status === "PAID" && fulfillmentStatus === "ACTION_REQUIRED",
  },
  {
    id: "PREPARING",
    title: "در حال آماده‌سازی",
    matches: ({ order, fulfillmentStatus }) =>
      order.status === "PAID" && fulfillmentStatus === "PREPARING",
  },
  {
    id: "SHIPPED",
    title: "ارسال‌شده",
    matches: ({ order, fulfillmentStatus }) =>
      order.status === "PAID" && fulfillmentStatus === "SHIPPED",
  },
  {
    id: "CANCELLATION_PENDING_REFUND",
    title: "در انتظار بازپرداخت",
    matches: ({ order }) => order.status === "CANCELLATION_PENDING_REFUND",
  },
  {
    id: "PENDING_PROJECTION",
    title: "در حال بررسی وضعیت",
    matches: ({ order, fulfillmentStatus }) =>
      order.status === "PAID" &&
      !["ACTION_REQUIRED", "PREPARING", "SHIPPED"].includes(fulfillmentStatus ?? ""),
  },
];

function statusLabel(status?: FulfillmentStatus) {
  switch (status) {
    case "ACTION_REQUIRED":
      return "نیازمند شروع آماده‌سازی";
    case "PREPARING":
      return "در حال آماده‌سازی";
    case "SHIPPED":
      return "ارسال‌شده، در انتظار ثبت تحویل";
    default:
      return "وضعیت در حال بررسی";
  }
}

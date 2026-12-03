"use client";

import {
  bulkStartPreparationLimit,
  bulkStartPreparationResultContract,
  type BulkStartPreparationResult,
} from "@sevo/contracts/fulfillment/v1";
import { useEffect, useRef, useState } from "react";

import styles from "./seller-bulk-preparation.module.css";

type BulkRequest = { orderIds: string[]; key: string };
type Outcome =
  | { kind: "unknown"; request: BulkRequest }
  | { kind: "settled"; result: BulkStartPreparationResult };

export function useBulkPreparation(refreshOrders: () => Promise<boolean>) {
  const [selected, setSelected] = useState<string[] | null>(null);
  const [outcome, setOutcome] = useState<Outcome>();
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function submit(request: BulkRequest) {
    return run(async () => {
      const result = await startPreparation(request);
      const refreshed = await refreshOrders();
      setSelected(null);
      setRefreshFailed(!refreshed);
      setOutcome(result ? { kind: "settled", result } : { kind: "unknown", request });
    });
  }

  return {
    selected,
    outcome,
    busy,
    refreshFailed,
    canSelect: !busy && !refreshFailed && outcome?.kind !== "unknown",
    toggleSelecting: () => setSelected(selected ? null : []),
    toggleOrder: (id: string) =>
      setSelected((current) => {
        if (!current) return current;
        if (current.includes(id)) return current.filter((value) => value !== id);
        return current.length < bulkStartPreparationLimit ? [...current, id] : current;
      }),
    start: () => {
      if (selected?.length) {
        void submit({ orderIds: selected, key: crypto.randomUUID() });
      }
    },
    recover: () => {
      if (outcome?.kind === "unknown") {
        void submit(outcome.request);
      } else {
        void run(async () => setRefreshFailed(!(await refreshOrders())));
      }
    },
  };
}

async function startPreparation({ orderIds, key }: BulkRequest) {
  try {
    const response = await fetch("/api/seller/orders/fulfillment/start-preparation", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify({ orderIds }),
    });
    if (!response.ok) return;
    const parsed = bulkStartPreparationResultContract.safeParse(await response.json());
    if (
      parsed.success &&
      parsed.data.results.length === orderIds.length &&
      parsed.data.results.every((entry, index) => entry.orderId === orderIds[index])
    ) {
      return parsed.data;
    }
  } catch {
    // The server might have committed before the connection was interrupted.
  }
}

type BulkPreparation = ReturnType<typeof useBulkPreparation>;

export function BulkPreparationControls({ bulk }: { bulk: BulkPreparation }) {
  const { busy, selected, canSelect } = bulk;
  return (
    <div className={styles.controls}>
      <button
        type="button"
        className={styles.quiet}
        disabled={!canSelect}
        onClick={bulk.toggleSelecting}
      >
        {selected ? "پایان انتخاب" : "انتخاب سفارش‌ها"}
      </button>
      {selected && (
        <>
          <button
            type="button"
            className={styles.primary}
            disabled={busy || selected.length === 0}
            onClick={bulk.start}
          >
            شروع آماده‌سازی
          </button>
          <p role="status" className={styles.selectionStatus}>
            {busy
              ? "در حال ثبت آماده‌سازی…"
              : selected.length === bulkStartPreparationLimit
                ? "سقف انتخاب: " + selected.length.toLocaleString("fa-IR") + " سفارش"
                : selected.length.toLocaleString("fa-IR") + " سفارش انتخاب شده"}
          </p>
        </>
      )}
    </div>
  );
}

export function BulkPreparationCheckbox({
  bulk,
  id,
  label,
  first,
}: {
  bulk: BulkPreparation;
  id: string;
  label: string;
  first: boolean;
}) {
  const checked = bulk.selected?.includes(id) ?? false;
  return (
    <input
      aria-label={"انتخاب سفارش «" + label + "»، " + id}
      className={styles.checkbox}
      type="checkbox"
      autoFocus={first}
      checked={checked}
      disabled={
        bulk.busy || (!checked && bulk.selected?.length === bulkStartPreparationLimit)
      }
      onChange={() => bulk.toggleOrder(id)}
    />
  );
}

export function BulkPreparationFeedback({ bulk }: { bulk: BulkPreparation }) {
  const { busy, outcome, refreshFailed } = bulk;
  const feedback = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!busy && outcome) feedback.current?.focus();
  }, [busy, outcome, refreshFailed]);

  if (!outcome) return null;
  if (outcome.kind === "unknown") {
    return (
      <div className={styles.feedback}>
        <p ref={feedback} role="alert" tabIndex={-1}>
          نتیجهٔ ثبت مشخص نیست. می‌توانید نتیجه را بررسی کنید و همان درخواست را دوباره
          بفرستید.
        </p>
        <button
          type="button"
          className={styles.quiet}
          disabled={busy}
          onClick={bulk.recover}
        >
          بررسی نتیجه و تلاش دوباره
        </button>
      </div>
    );
  }
  const succeeded = outcome.result.results.filter(
    ({ outcome }) => outcome === "PREPARING",
  ).length;
  const needsAttention = outcome.result.results.length - succeeded;
  const unavailable = outcome.result.results.some(
    ({ outcome }) => outcome === "UNAVAILABLE",
  );
  const retryable = outcome.result.results.some(
    ({ outcome }) => outcome === "RETRYABLE",
  );

  return (
    <div className={styles.feedback}>
      <p ref={refreshFailed ? undefined : feedback} role="status" tabIndex={-1}>
        آماده‌سازی {succeeded.toLocaleString("fa-IR")} سفارش شروع شد.
        {needsAttention > 0 &&
          " " + needsAttention.toLocaleString("fa-IR") + " سفارش نیاز به رسیدگی دارد."}
        {unavailable && " وضعیت تازهٔ سفارش‌ها را در فهرست بررسی کنید."}
        {retryable && " سفارش‌های قابل اقدام را می‌توانید دوباره انتخاب کنید."}
      </p>
      {refreshFailed && (
        <>
          <p ref={feedback} role="alert" tabIndex={-1}>
            فهرست به‌روز نشد. برای انتخاب دوباره، فهرست را تازه کنید.
          </p>
          <button
            type="button"
            className={styles.quiet}
            disabled={busy}
            onClick={bulk.recover}
          >
            تازه‌کردن فهرست
          </button>
        </>
      )}
    </div>
  );
}

import { createHash } from "node:crypto";

import {
  advanceFulfillmentInputContract,
  bulkStartPreparationInputContract,
  fulfillmentIdempotencyKeyContract,
  fulfillmentOrderSnapshotContract,
  fulfillmentOrderSnapshotInputContract,
  type AdvanceFulfillmentInput,
  type BulkStartPreparationResult,
} from "@sevo/contracts/fulfillment/v1";
import {
  identityIdContract,
  orderIdContract,
  type IdentityId,
  type OrderId,
  type StoreId,
} from "@sevo/contracts/platform/v1";

import {
  FulfillmentFault,
  type AdvanceFulfillmentCommand,
  type FulfillmentOrderAccess,
  type FulfillmentRepository,
  type FulfillmentRequest,
  type FulfillmentSellerAccessRead,
  type FulfillmentSessionRead,
  type FulfillmentStoreResolver,
} from "../public";
import { nextFulfillmentStatus } from "./fulfillment-state";

type SellerStore = { actorId: IdentityId; storeId: StoreId };
type BulkPreparationOutcome = BulkStartPreparationResult["results"][number]["outcome"];

export class FulfillmentService {
  constructor(
    private readonly repository: FulfillmentRepository,
    private readonly sessions: FulfillmentSessionRead,
    private readonly sellerAccess: FulfillmentSellerAccessRead,
    private readonly stores: FulfillmentStoreResolver,
    private readonly orders: FulfillmentOrderAccess,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async advance(
    request: FulfillmentRequest,
    orderIdInput: unknown,
    body: unknown,
    key: unknown,
  ) {
    const sellerOrder = await this.requireSellerOrder(request, orderIdInput);
    const parsedInput = advanceFulfillmentInputContract.safeParse(body);
    if (!parsedInput.success) throw new FulfillmentFault("VALIDATION_ERROR");
    const parsedKey = fulfillmentIdempotencyKeyContract.safeParse(key);
    if (!parsedKey.success) throw new FulfillmentFault("PRECONDITION_REQUIRED");
    return this.advanceSellerOrder(
      request,
      sellerOrder,
      parsedInput.data,
      parsedKey.data,
      "ADVANCE",
    );
  }

  async bulkStartPreparation(
    request: FulfillmentRequest,
    body: unknown,
    key: unknown,
  ): Promise<BulkStartPreparationResult> {
    const seller = await this.requireSellerStore(request);
    const parsedInput = bulkStartPreparationInputContract.safeParse(body);
    if (!parsedInput.success) throw new FulfillmentFault("VALIDATION_ERROR");
    const parsedKey = fulfillmentIdempotencyKeyContract.safeParse(key);
    if (!parsedKey.success) throw new FulfillmentFault("PRECONDITION_REQUIRED");

    const idempotencyKey = `bulk-preparation:${hash(parsedKey.data)}`;
    const results = await Promise.all(
      parsedInput.data.orderIds.map(async (orderId) => ({
        orderId,
        outcome: await this.startOrderPreparation(
          request,
          { ...seller, orderId: orderIdContract.parse(orderId.toLowerCase()) },
          idempotencyKey,
        ),
      })),
    );
    return { results };
  }

  private async startOrderPreparation(
    request: FulfillmentRequest,
    sellerOrder: SellerStore & { orderId: OrderId },
    idempotencyKey: string,
  ): Promise<BulkPreparationOutcome> {
    const { actorId, storeId, orderId } = sellerOrder;
    if (!(await this.orders.sellerCanAccessFulfillment(actorId, storeId, orderId))) {
      return "UNAVAILABLE";
    }

    try {
      await this.advanceSellerOrder(
        request,
        sellerOrder,
        { targetStatus: "PREPARING" },
        idempotencyKey,
        "BULK_START_PREPARATION",
      );
      return "PREPARING";
    } catch (error) {
      if (!(error instanceof FulfillmentFault)) throw error;
      if (error.code === "IDEMPOTENCY_IN_PROGRESS") return "RETRYABLE";
      if (error.code === "FULFILLMENT_NOT_FOUND") return "UNAVAILABLE";
      if (error.code === "INVALID_TRANSITION") {
        const current = await this.repository.read(orderId);
        return current?.status === "PREPARING" ? "PREPARING" : "UNAVAILABLE";
      }
      throw error;
    }
  }

  private async advanceSellerOrder(
    request: FulfillmentRequest,
    { orderId, actorId, storeId }: SellerStore & { orderId: OrderId },
    input: AdvanceFulfillmentInput,
    idempotencyKey: string,
    operation: AdvanceFulfillmentCommand["operation"],
  ) {
    const replayKey = {
      operation,
      orderId,
      actorId,
      idempotencyKey,
      requestHash: hash(input),
    };
    const replay = await this.repository.replayAdvance(replayKey);
    if (replay) return replay;
    const current = await this.repository.read(orderId);
    if (!current) throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    if (nextFulfillmentStatus(current.status) !== input.targetStatus) {
      throw new FulfillmentFault("INVALID_TRANSITION");
    }
    return this.repository.advance({
      ...replayKey,
      storeId,
      correlationId: request.correlationId,
      causationId: request.correlationId,
      occurredAt: this.now(),
      expectedStatus: current.status,
      input,
    });
  }

  async readSeller(request: FulfillmentRequest, orderIdInput: unknown) {
    const { orderId } = await this.requireSellerOrder(request, orderIdInput);
    const timeline = await this.repository.read(orderId);
    if (!timeline) throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    return timeline;
  }

  async readBuyer(request: FulfillmentRequest, orderIdInput: unknown) {
    const actorId = await this.requireIdentity(request);
    const orderId = this.parseOrderId(orderIdInput);
    if (!(await this.orders.buyerCanTrack(actorId, orderId))) {
      throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    }
    const timeline = await this.repository.read(orderId);
    if (!timeline) throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    return timeline;
  }

  async readOrderSnapshot(input: unknown) {
    const parsed = fulfillmentOrderSnapshotInputContract.safeParse(input);
    if (!parsed.success) return undefined;
    const { orderId, buyerId } = parsed.data;
    if (!(await this.orders.buyerCanTrack(buyerId, orderId))) return undefined;
    const snapshot = await this.repository.readOrderSnapshot(orderId);
    if (!snapshot) return undefined;
    return fulfillmentOrderSnapshotContract.parse({
      version: 1,
      orderId,
      buyerId,
      ...snapshot,
    });
  }

  private async requireSellerOrder(request: FulfillmentRequest, orderIdInput: unknown) {
    const { actorId, storeId } = await this.requireSellerStore(request);
    const orderId = this.parseOrderId(orderIdInput);
    if (!(await this.orders.sellerCanAccessFulfillment(actorId, storeId, orderId))) {
      throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    }
    return { actorId, storeId, orderId };
  }

  private async requireSellerStore(request: FulfillmentRequest): Promise<SellerStore> {
    const actorId = await this.requireIdentity(request);
    if (!(await this.sellerAccess.isActiveSeller(actorId))) {
      throw new FulfillmentFault("FORBIDDEN");
    }
    const storeId = await this.stores.resolveStore(actorId);
    if (!storeId) throw new FulfillmentFault("FORBIDDEN");
    return { actorId, storeId };
  }

  private async requireIdentity(request: FulfillmentRequest) {
    if (!request.sessionToken) throw new FulfillmentFault("UNAUTHENTICATED");
    const session = await this.sessions.readActiveIdentitySession(request.sessionToken);
    if (!session) throw new FulfillmentFault("UNAUTHENTICATED");
    return identityIdContract.parse(session.identityId);
  }

  private parseOrderId(value: unknown) {
    const parsed = orderIdContract.safeParse(value);
    if (!parsed.success) throw new FulfillmentFault("FULFILLMENT_NOT_FOUND");
    return parsed.data;
  }
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

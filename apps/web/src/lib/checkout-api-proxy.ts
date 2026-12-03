import { proxyJsonApiRequest } from "./json-api-proxy";

export function proxyCheckoutRequest(request: Request, segments: readonly string[]) {
  const v2 = segments[0] === "v2";
  return proxyJsonApiRequest(request, v2 ? segments.slice(1) : segments, {
    basePath: v2 ? "/v2/checkout" : "/v1/checkout",
    isAllowed: (parts) =>
      parts.length === 1 && ["options", "prepare"].includes(parts[0] ?? ""),
    responseHeaders: ["content-type", "retry-after", "x-correlation-id"],
    noStore: true,
  });
}

export function proxyOrdersRequest(request: Request, segments: readonly string[] = []) {
  return proxyJsonApiRequest(request, segments, {
    basePath: "/v1/orders",
    isAllowed: (parts) =>
      parts.length === 0 ||
      parts.length === 1 ||
      (parts.length === 2 &&
        ["payment-attempts", "fulfillment", "direct-refund"].includes(parts[1] ?? "")),
    responseHeaders: ["content-type", "retry-after", "x-correlation-id"],
    noStore: true,
  });
}

export function proxyPaymentAttemptsRequest(
  request: Request,
  segments: readonly string[],
) {
  return proxyJsonApiRequest(request, segments, {
    basePath: "/v1/payment-attempts",
    isAllowed: (parts) => parts.length === 1,
    responseHeaders: ["content-type", "x-correlation-id"],
    noStore: true,
  });
}

export function proxyDevPaymentProviderRequest(
  request: Request,
  segments: readonly string[],
) {
  return proxyJsonApiRequest(request, segments, {
    basePath: "/v1/payment-providers/dev/pay",
    isAllowed: (parts) => parts.length === 1,
    responseHeaders: ["location", "x-correlation-id"],
    noStore: true,
    forwardSearch: true,
    redirect: "manual",
  });
}

export function proxySellerOrdersRequest(
  request: Request,
  segments: readonly string[] = [],
) {
  return proxyJsonApiRequest(request, segments, {
    basePath: "/v1/seller/orders",
    isAllowed: (parts) =>
      parts.length === 0 ||
      (request.method === "POST" &&
        parts.length === 2 &&
        parts[0] === "fulfillment" &&
        parts[1] === "start-preparation") ||
      (parts.length === 2 &&
        ["direct-refund", "fulfillment"].includes(parts[1] ?? "")) ||
      (parts.length === 3 && parts[1] === "fulfillment" && parts[2] === "advance"),
    responseHeaders: ["content-type", "x-correlation-id"],
    noStore: true,
  });
}

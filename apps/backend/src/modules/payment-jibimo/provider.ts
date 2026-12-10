import {
  AbstractPaymentProvider,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils";
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types";

import { MockJibimoClient } from "./mock-client";
import type { JibimoClient, JibimoProviderOptions } from "./types";
import { buildCallbackUrl, JIBIMO_PROVIDER_ID, toNumberAmount } from "./utils";

export default class JibimoPaymentProvider extends AbstractPaymentProvider<JibimoProviderOptions> {
  static identifier = JIBIMO_PROVIDER_ID;
  protected readonly client: JibimoClient | null;
  protected readonly backendPublicUrl: string;

  constructor(
    container: Record<string, unknown>,
    options: JibimoProviderOptions = {},
  ) {
    super(container, options);

    const mode = options.mode ?? "mock";
    if (mode !== "mock" && mode !== "disabled") {
      throw new Error("Jibimo real mode is not implemented yet");
    }

    this.backendPublicUrl =
      options.backendPublicUrl ??
      process.env.BACKEND_PUBLIC_URL ??
      "http://localhost:9000";
    this.client = mode === "disabled" ? null : new MockJibimoClient({
      backendPublicUrl: this.backendPublicUrl,
    });
  }

  private requireMockClient(): JibimoClient {
    if (!this.client) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Jibimo payments are disabled");
    }
    return this.client;
  }

  async initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentOutput> {
    const amount = toNumberAmount(input.amount);
    const customer = input.context?.customer;
    const existing = input.data ?? {};
    const result = await this.requireMockClient().requestPayment({
      amount,
      currencyCode: input.currency_code,
      callbackUrl:
        typeof existing.return_url === "string"
          ? existing.return_url
          : buildCallbackUrl(this.backendPublicUrl),
      customerEmail: customer?.email,
      customerPhone: customer?.phone ?? undefined,
      cartId:
        typeof existing.cart_id === "string" ? existing.cart_id : undefined,
      paymentSessionId:
        typeof existing.session_id === "string"
          ? existing.session_id
          : undefined,
      reference:
        typeof existing.reference === "string" ? existing.reference : undefined,
      returnUrl:
        typeof existing.return_url === "string"
          ? existing.return_url
          : undefined,
      metadata:
        existing.metadata && typeof existing.metadata === "object"
          ? (existing.metadata as Record<string, unknown>)
          : undefined,
    });

    return {
      id: result.trx,
      status: PaymentSessionStatus.REQUIRES_MORE,
      data: {
        ...existing,
        provider: JIBIMO_PROVIDER_ID,
        trx: result.trx,
        reference: result.reference ?? existing.reference,
        return_url:
          typeof existing.return_url === "string"
            ? existing.return_url
            : buildCallbackUrl(this.backendPublicUrl),
        metadata: result.metadata ?? existing.metadata,
        payment_url: result.link,
        link: result.link,
        amount,
        currency_code: input.currency_code,
        cart_id:
          typeof existing.cart_id === "string" ? existing.cart_id : undefined,
        payment_collection_id:
          typeof (input as unknown as { payment_collection_id?: unknown })
            .payment_collection_id === "string"
            ? (input as unknown as { payment_collection_id: string })
                .payment_collection_id
            : undefined,
        customer_id: typeof customer?.id === "string" ? customer.id : undefined,
        mock_status: "pending",
        transaction_status: "pending",
        provider_reference: null,
        completed_order_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        requested_at: new Date().toISOString(),
      },
    };
  }

  async authorizePayment(
    input: AuthorizePaymentInput,
  ): Promise<AuthorizePaymentOutput> {
    this.requireMockClient();
    const now = new Date().toISOString();
    const data = { ...input.data, authorized_at: now };

    if (input.data?.verified_at && input.data?.verify_status === "success") {
      return {
        status: PaymentSessionStatus.CAPTURED,
        data: { ...data, captured_at: input.data.captured_at ?? now },
      };
    }

    return { status: PaymentSessionStatus.AUTHORIZED, data };
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput,
  ): Promise<GetPaymentStatusOutput> {
    if (input.data?.verified_at && input.data?.verify_status === "success")
      return { status: PaymentSessionStatus.CAPTURED, data: input.data };
    return { status: PaymentSessionStatus.REQUIRES_MORE, data: input.data };
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    this.requireMockClient();
    return {
      status: PaymentSessionStatus.REQUIRES_MORE,
      data: {
        ...input.data,
        amount: toNumberAmount(input.amount),
        currency_code: input.currency_code,
      },
    };
  }

  async retrievePayment(
    input: RetrievePaymentInput,
  ): Promise<RetrievePaymentOutput> {
    return { data: input.data };
  }
  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data };
  }
  async capturePayment(
    input: CapturePaymentInput,
  ): Promise<CapturePaymentOutput> {
    this.requireMockClient();
    const now = new Date().toISOString();
    const amount = toNumberAmount(input.data?.amount);

    return {
      data: {
        ...input.data,
        provider: input.data?.provider ?? JIBIMO_PROVIDER_ID,
        captured_at: input.data?.captured_at ?? now,
        captured_amount: amount,
        capture_status: "captured",
        mock_payment_status: input.data?.mock_status ?? "success",
        transaction_status: input.data?.transaction_status ?? "success",
        reference_id:
          input.data?.reference_id ??
          input.data?.provider_reference ??
          input.data?.reference,
        tracking_id: input.data?.tracking_id ?? input.data?.trx,
        updated_at: now,
      },
    };
  }
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    this.requireMockClient();
    return { data: input.data };
  }
  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    this.requireMockClient();
    return { data: { ...input.data, canceled_at: new Date().toISOString() } };
  }
  async getWebhookActionAndData(
    _data: ProviderWebhookPayload["payload"],
  ): Promise<WebhookActionResult> {
    return { action: PaymentActions.NOT_SUPPORTED };
  }
}

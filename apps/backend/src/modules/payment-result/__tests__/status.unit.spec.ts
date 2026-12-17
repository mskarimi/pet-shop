/// <reference types="jest" />

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { GET } from "../../../api/store/payment/results/[result_id]/route"
import { CHECKOUT_ADMISSION_MODULE } from "../../checkout-admission"
import { PAYMENT_RESULT_MODULE } from "../index"
import { PAYMENT_RESULT_MESSAGES_FA } from "../status"

function createResponse() {
  const headers: Record<string, string> = {}
  let statusCode = 200
  let body: unknown
  const res = {
    setHeader: jest.fn((key: string, value: string) => {
      headers[key] = value
    }),
    status: jest.fn((code: number) => {
      statusCode = code
      return res
    }),
    json: jest.fn((payload: unknown) => {
      body = payload
      return res
    }),
  }
  return {
    res,
    read: () => ({ statusCode, headers, body }),
  }
}

describe("payment-result status contract and GET /store/payment/results/:result_id", () => {
  it("defines exact Persian messages for every payment result status", () => {
    expect(PAYMENT_RESULT_MESSAGES_FA).toEqual({
      success: "پرداخت با موفقیت انجام شد.",
      failed: "پرداخت ناموفق بود.",
      canceled: "پرداخت توسط کاربر لغو شد.",
      expired: "مهلت تایید پرداخت منقضی شده است.",
      pending: "وضعیت پرداخت در حال بررسی است.",
      unknown: "وضعیت پرداخت مشخص نیست.",
      wallet_credited: "مبلغ پرداخت به کیف پول شما واریز شد.",
      review: "پرداخت نیازمند بررسی است.",
      unpaid: "تأیید نهایی پرداخت انجام نشد و سفارش به‌عنوان پرداخت‌نشده لغو گردید.",
    })
  })

  describe("SEP checkout admission results (ckad_*)", () => {
    it("returns 404 with Cache-Control: no-store for anonymous requests", async () => {
      const listCheckoutAdmissions = jest.fn()
      const { res, read } = createResponse()

      await GET(
        {
          params: { result_id: "ckad_1" },
          scope: { resolve: () => ({ listCheckoutAdmissions }) },
        } as never,
        res as never,
      )

      expect(listCheckoutAdmissions).not.toHaveBeenCalled()
      expect(read()).toEqual({
        statusCode: 404,
        headers: { "Cache-Control": "no-store" },
        body: { success: false, status: "unknown", message: "وضعیت پرداخت مشخص نیست." },
      })
    })

    it("returns 404 when the authenticated customer does not own the SEP attempt", async () => {
      const listCheckoutAdmissions = jest.fn().mockResolvedValue([])
      const { res, read } = createResponse()

      await GET(
        {
          params: { result_id: "ckad_1" },
          auth_context: { actor_id: "cus_other" },
          scope: {
            resolve: (key: string) =>
              key === CHECKOUT_ADMISSION_MODULE ? { listCheckoutAdmissions } : undefined,
          },
        } as never,
        res as never,
      )

      expect(listCheckoutAdmissions).toHaveBeenCalledWith(
        { id: "ckad_1", customer_id: "cus_other", method: "sep" },
        { take: 1 },
      )
      expect(read().statusCode).toBe(404)
      expect(read().body).toEqual({
        success: false,
        status: "unknown",
        message: "وضعیت پرداخت مشخص نیست.",
      })
    })

    it.each([
      [
        "applied with terminal_unpaid follow-up outcome",
        {
          id: "ckad_unpaid",
          cart_id: "cart_1",
          status: "applied",
          order_id: "order_unpaid",
          store_tracking_code: "trk_store_unpaid",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
          follow_up_control: {
            schedule: "two_check_30_60",
            cycle: 1,
            cycle_started_at: "2026-12-17T10:00:00.000Z",
            checkpoints: [
              { index: 1, id: "c1_p1", due_at: "2026-12-17T10:30:00.000Z", call_id: "c1", dispatched_at: "2026-12-17T10:30:00.000Z", completed_at: "2026-12-17T10:30:01.000Z", outcome: "success", result: "matching" },
              { index: 2, id: "c1_p2", due_at: "2026-12-17T11:00:00.000Z", call_id: "c2", dispatched_at: "2026-12-17T11:00:00.000Z", completed_at: "2026-12-17T11:00:01.000Z", outcome: "failed", result: "timeout" },
            ],
            history: [],
            outcome: "terminal_unpaid",
            closed: true,
            uncertain: false,
          },
        },
        {
          success: false,
          status: "unpaid",
          message: "تأیید نهایی پرداخت انجام نشد و سفارش به‌عنوان پرداخت‌نشده لغو گردید.",
          tracking_id: "trk_store_unpaid",
          bank_tracking_id: null,
          payment_review_required: false,
        },
      ],
      [
        "applied with order_id and leading-zero bank_tracking_code",
        {
          id: "ckad_ok",
          cart_id: "cart_1",
          status: "applied",
          order_id: "order_1",
          store_tracking_code: "trk_store_1",
          bank_tracking_code: "00123456",
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
        },
        {
          success: true,
          status: "success",
          message: "پرداخت با موفقیت انجام شد.",
          tracking_id: "trk_store_1",
          bank_tracking_id: "00123456",
          payment_review_required: false,
          payment: {
            provider: "sep",
            amount: null,
            currency_code: null,
            reference_id: null,
            tracking_id: "trk_store_1",
            order_id: "order_1",
            cart_id: "cart_1",
          },
        },
      ],
      [
        "legacy applied without bank_tracking_code",
        {
          id: "ckad_legacy_ok",
          cart_id: "cart_legacy",
          status: "applied",
          order_id: "order_legacy",
          store_tracking_code: "trk_store_legacy",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
        },
        {
          success: true,
          status: "success",
          message: "پرداخت با موفقیت انجام شد.",
          tracking_id: "trk_store_legacy",
          bank_tracking_id: null,
          payment_review_required: false,
          payment: {
            provider: "sep",
            amount: null,
            currency_code: null,
            reference_id: null,
            tracking_id: "trk_store_legacy",
            order_id: "order_legacy",
            cart_id: "cart_legacy",
          },
        },
      ],
      [
        "wallet_credited",
        {
          id: "ckad_wallet",
          cart_id: "cart_2",
          status: "released",
          order_id: null,
          store_tracking_code: null,
          bank_tracking_code: null,
          gateway_disputed_at: new Date(),
          wallet_credit_transaction_id: "sc_trx_1",
          local_recovery_held: false,
        },
        {
          success: false,
          status: "wallet_credited",
          message: "مبلغ پرداخت به کیف پول شما واریز شد.",
          tracking_id: "ckad_wallet",
          bank_tracking_id: null,
          payment_review_required: true,
        },
      ],
      [
        "review status",
        {
          id: "ckad_rev",
          cart_id: "cart_3",
          status: "review",
          order_id: null,
          store_tracking_code: "trk_rev",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
        },
        {
          success: false,
          status: "review",
          message: "پرداخت نیازمند بررسی است.",
          tracking_id: "trk_rev",
          bank_tracking_id: null,
          payment_review_required: false,
        },
      ],
      [
        "local_recovery_held",
        {
          id: "ckad_held",
          cart_id: "cart_4",
          status: "verified",
          order_id: null,
          store_tracking_code: "trk_held",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: true,
        },
        {
          success: false,
          status: "review",
          message: "پرداخت نیازمند بررسی است.",
          tracking_id: "trk_held",
          bank_tracking_id: null,
          payment_review_required: false,
        },
      ],
      [
        "released without wallet credit",
        {
          id: "ckad_rel",
          cart_id: "cart_5",
          status: "released",
          order_id: null,
          store_tracking_code: "trk_rel",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
        },
        {
          success: false,
          status: "failed",
          message: "پرداخت ناموفق بود.",
          tracking_id: "trk_rel",
          bank_tracking_id: null,
          payment_review_required: false,
        },
      ],
      [
        "reserved pending",
        {
          id: "ckad_pend",
          cart_id: "cart_6",
          status: "reserved",
          order_id: null,
          store_tracking_code: "trk_pend",
          bank_tracking_code: null,
          gateway_disputed_at: null,
          wallet_credit_transaction_id: null,
          local_recovery_held: false,
        },
        {
          success: false,
          status: "pending",
          message: "وضعیت پرداخت در حال بررسی است.",
          tracking_id: "trk_pend",
          bank_tracking_id: null,
          payment_review_required: false,
        },
      ],
    ])("maps owned SEP attempt state (%s)", async (_label, attempt, expectedBody) => {
      const { res, read } = createResponse()
      await GET(
        {
          params: { result_id: attempt.id },
          auth_context: { actor_id: "cus_owner" },
          scope: {
            resolve: (key: string) =>
              key === CHECKOUT_ADMISSION_MODULE
                ? { listCheckoutAdmissions: jest.fn().mockResolvedValue([attempt]) }
                : undefined,
          },
        } as never,
        res as never,
      )

      expect(read()).toEqual({
        statusCode: 200,
        headers: { "Cache-Control": "no-store" },
        body: expectedBody,
      })
    })
  })

  describe("PaymentResult table lookups (payres_*)", () => {
    it("returns 404 when PaymentResult is missing", async () => {
      const { res, read } = createResponse()
      await GET(
        {
          params: { result_id: "payres_missing" },
          scope: {
            resolve: (key: string) =>
              key === PAYMENT_RESULT_MODULE
                ? { listPaymentResults: jest.fn().mockResolvedValue([]) }
                : undefined,
          },
        } as never,
        res as never,
      )

      expect(read()).toEqual({
        statusCode: 404,
        headers: { "Cache-Control": "no-store" },
        body: { success: false, status: "unknown", message: "وضعیت پرداخت مشخص نیست." },
      })
    })

    it("includes cart_id only for the authenticated cart owner on success", async () => {
      const storedResult = {
        id: "payres_ok",
        provider: "jibimo",
        status: "success",
        amount: 50_000,
        currency_code: "irr",
        reference_id: "ref_1",
        tracking_id: "trx_1",
        order_id: "order_1",
        cart_id: "cart_owned",
      }
      const graph = jest.fn().mockResolvedValue({ data: [{ id: "cart_owned", customer_id: "cus_1" }] })
      const scope = {
        resolve: (key: string) => {
          if (key === PAYMENT_RESULT_MODULE) {
            return { listPaymentResults: jest.fn().mockResolvedValue([storedResult]) }
          }
          if (key === ContainerRegistrationKeys.QUERY) return { graph }
          return undefined
        },
      }

      const ownerRes = createResponse()
      await GET(
        { params: { result_id: "payres_ok" }, auth_context: { actor_id: "cus_1" }, scope } as never,
        ownerRes.res as never,
      )
      expect(ownerRes.read().body).toEqual({
        success: true,
        status: "success",
        message: "پرداخت با موفقیت انجام شد.",
        payment: {
          provider: "jibimo",
          amount: 50_000,
          currency_code: "irr",
          reference_id: "ref_1",
          tracking_id: "trx_1",
          order_id: "order_1",
          cart_id: "cart_owned",
        },
      })

      const otherRes = createResponse()
      await GET(
        { params: { result_id: "payres_ok" }, auth_context: { actor_id: "cus_other" }, scope } as never,
        otherRes.res as never,
      )
      expect((otherRes.read().body as { payment: Record<string, unknown> }).payment).not.toHaveProperty("cart_id")

      const anonRes = createResponse()
      await GET(
        { params: { result_id: "payres_ok" }, scope } as never,
        anonRes.res as never,
      )
      expect((anonRes.read().body as { payment: Record<string, unknown> }).payment).not.toHaveProperty("cart_id")
    })

    it.each([
      ["failed", "پرداخت ناموفق بود."],
      ["canceled", "پرداخت توسط کاربر لغو شد."],
      ["expired", "مهلت تایید پرداخت منقضی شده است."],
      ["pending", "وضعیت پرداخت در حال بررسی است."],
      ["unrecognized_status", "وضعیت پرداخت مشخص نیست."],
    ])("returns exact Persian message for %s status", async (status, expectedMessage) => {
      const { res, read } = createResponse()
      await GET(
        {
          params: { result_id: "payres_1" },
          scope: {
            resolve: (key: string) =>
              key === PAYMENT_RESULT_MODULE
                ? {
                    listPaymentResults: jest.fn().mockResolvedValue([
                      {
                        id: "payres_1",
                        provider: "jibimo",
                        status,
                        amount: 10_000,
                        currency_code: "irr",
                        reference_id: null,
                        tracking_id: "trx_1",
                        order_id: null,
                        cart_id: "cart_1",
                      },
                    ]),
                  }
                : undefined,
          },
        } as never,
        res as never,
      )

      expect(read()).toEqual({
        statusCode: 200,
        headers: { "Cache-Control": "no-store" },
        body: {
          success: false,
          status,
          message: expectedMessage,
          payment: {
            provider: "jibimo",
            amount: 10_000,
            currency_code: "irr",
            reference_id: null,
            tracking_id: "trx_1",
            order_id: null,
          },
        },
      })
    })
  })
})

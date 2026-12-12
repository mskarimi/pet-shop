/// <reference types="jest" />

import { MedusaError } from "@medusajs/framework/utils"
import CheckoutAdmissionService from "../service"

function createService() {
  return Object.create(CheckoutAdmissionService.prototype) as CheckoutAdmissionService & {
    listSepTransactionClaims: jest.Mock
    createSepTransactionClaims: jest.Mock
    createSepGatewayCalls: jest.Mock
    retrieveSepGatewayCall: jest.Mock
    updateSepGatewayCalls: jest.Mock
    retrieveCheckoutAdmission: jest.Mock
    updateCheckoutAdmissions: jest.Mock
  }
}

describe("CheckoutAdmissionService", () => {
  describe("claimSepTransaction", () => {
    it("returns the existing claim idempotently on repeated identical claim", async () => {
      const service = createService()
      const existing = {
        id: "septx_1",
        namespace: "live",
        gateway_transaction_id: "trx_123",
        purpose: "checkout",
        attempt_id: "ckad_1",
      }
      service.listSepTransactionClaims = jest.fn().mockResolvedValue([existing])
      service.createSepTransactionClaims = jest.fn()

      await expect(
        service.claimSepTransaction({
          namespace: "live",
          gateway_transaction_id: "trx_123",
          purpose: "checkout",
          attempt_id: "ckad_1",
        }),
      ).resolves.toBe(existing)

      expect(service.createSepTransactionClaims).not.toHaveBeenCalled()
    })

    it("recovers the identical claim after a concurrent insert race", async () => {
      const service = createService()
      const raced = {
        id: "septx_race",
        namespace: "fixture",
        gateway_transaction_id: "sepfx_1",
        purpose: "wallet_top_up",
        attempt_id: "wtu_1",
      }
      service.listSepTransactionClaims = jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([raced])
      service.createSepTransactionClaims = jest.fn().mockRejectedValue(new Error("unique violation"))

      await expect(
        service.claimSepTransaction({
          namespace: "fixture",
          gateway_transaction_id: "sepfx_1",
          purpose: "wallet_top_up",
          attempt_id: "wtu_1",
        }),
      ).resolves.toBe(raced)

      expect(service.listSepTransactionClaims).toHaveBeenCalledTimes(2)
    })

    it.each([
      [
        "cross-purpose checkout vs wallet_top_up conflict",
        { purpose: "wallet_top_up", attempt_id: "wtu_1" },
        { purpose: "checkout", attempt_id: "ckad_1" },
      ],
      [
        "same purpose with a different attempt_id",
        { purpose: "checkout", attempt_id: "ckad_2" },
        { purpose: "checkout", attempt_id: "ckad_1" },
      ],
    ])("throws CONFLICT on %s", async (_label, inputOwner, storedOwner) => {
      const service = createService()
      service.listSepTransactionClaims = jest.fn().mockResolvedValue([
        {
          id: "septx_existing",
          namespace: "live",
          gateway_transaction_id: "trx_shared",
          ...storedOwner,
        },
      ])
      service.createSepTransactionClaims = jest.fn()

      const promise = service.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: "trx_shared",
        purpose: inputOwner.purpose as "checkout" | "wallet_top_up",
        attempt_id: inputOwner.attempt_id,
      })

      await expect(promise).rejects.toThrow(MedusaError)
      await expect(promise).rejects.toMatchObject({
        type: MedusaError.Types.CONFLICT,
        message: "شناسه تراکنش درگاه قبلاً به درخواست دیگری اختصاص یافته است.",
      })
      expect(service.createSepTransactionClaims).not.toHaveBeenCalled()
    })

    it("throws CONFLICT when a concurrent insert race finds a different owner or null", async () => {
      const service = createService()
      service.listSepTransactionClaims = jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: "septx_other",
            namespace: "live",
            gateway_transaction_id: "trx_race",
            purpose: "checkout",
            attempt_id: "ckad_winner",
          },
        ])
      service.createSepTransactionClaims = jest.fn().mockRejectedValue(new Error("unique violation"))

      await expect(
        service.claimSepTransaction({
          namespace: "live",
          gateway_transaction_id: "trx_race",
          purpose: "wallet_top_up",
          attempt_id: "wtu_loser",
        }),
      ).rejects.toMatchObject({
        type: MedusaError.Types.CONFLICT,
        message: "شناسه تراکنش درگاه قبلاً به درخواست دیگری اختصاص یافته است.",
      })

      service.listSepTransactionClaims = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([])
      await expect(
        service.claimSepTransaction({
          namespace: "live",
          gateway_transaction_id: "trx_race",
          purpose: "wallet_top_up",
          attempt_id: "wtu_loser",
        }),
      ).rejects.toMatchObject({
        type: MedusaError.Types.CONFLICT,
      })
    })

    it("separates live and fixture claims for the same gateway_transaction_id", async () => {
      const claims = new Map<string, Record<string, unknown>>()
      const service = createService()
      service.listSepTransactionClaims = jest.fn(async ({ namespace, gateway_transaction_id }) => {
        const match = claims.get(`${namespace}:${gateway_transaction_id}`)
        return match ? [match] : []
      }) as jest.Mock
      service.createSepTransactionClaims = jest.fn(async (input) => {
        const record = { id: `septx_${input.namespace}`, ...input }
        claims.set(`${input.namespace}:${input.gateway_transaction_id}`, record)
        return record
      }) as jest.Mock

      const liveClaim = await service.claimSepTransaction({
        namespace: "live",
        gateway_transaction_id: "shared_trx",
        purpose: "checkout",
        attempt_id: "ckad_live",
      })
      const fixtureClaim = await service.claimSepTransaction({
        namespace: "fixture",
        gateway_transaction_id: "shared_trx",
        purpose: "wallet_top_up",
        attempt_id: "wtu_fixture",
      })

      expect(liveClaim).toMatchObject({ namespace: "live", attempt_id: "ckad_live" })
      expect(fixtureClaim).toMatchObject({ namespace: "fixture", attempt_id: "wtu_fixture" })
      expect(service.createSepTransactionClaims).toHaveBeenCalledTimes(2)
    })
  })

  describe("startSepGatewayCall & finishSepGatewayCall", () => {
    it("creates a call and applies a static or functional patch to the admission", async () => {
      const service = createService()
      const requestedAt = new Date("2026-12-12T10:00:00.000Z")
      service.createSepGatewayCalls = jest.fn().mockResolvedValue({
        id: "sepcal_1",
        attempt_id: "ckad_1",
        operation: "inquire",
        requested_at: requestedAt,
      })
      service.updateCheckoutAdmissions = jest.fn().mockResolvedValue(undefined)

      const txContext = { transactionManager: {} as never }
      const call = await service.startSepGatewayCall(
        { attempt_id: "ckad_1", operation: "inquire", requested_at: requestedAt },
        (id) => ({ confirmation_call_id: id, gateway_retry_count: 1 }),
        txContext,
      )

      expect(call.id).toBe("sepcal_1")
      expect(service.createSepGatewayCalls).toHaveBeenCalledWith(
        { attempt_id: "ckad_1", operation: "inquire", requested_at: requestedAt },
        txContext,
      )
      expect(service.updateCheckoutAdmissions).toHaveBeenCalledWith(
        { id: "ckad_1", confirmation_call_id: "sepcal_1", gateway_retry_count: 1 },
        txContext,
      )
    })

    it("projects gateway evidence and sets confirmation_call_id when confirms_payment is true", async () => {
      const service = createService()
      const requestedAt = new Date("2026-12-12T10:00:00.000Z")
      const completedAt = new Date("2026-12-12T10:00:02.000Z")
      service.retrieveSepGatewayCall = jest.fn().mockResolvedValue({
        id: "sepcal_2",
        attempt_id: "ckad_1",
        operation: "verify",
        requested_at: requestedAt,
        completed_at: null,
      })
      service.updateSepGatewayCalls = jest.fn().mockResolvedValue({
        id: "sepcal_2",
        completed_at: completedAt,
      })
      service.retrieveCheckoutAdmission = jest.fn().mockResolvedValue({
        id: "ckad_1",
        gateway_evidence: { operation: "request", history: [{ operation: "request" }] },
      })
      service.updateCheckoutAdmissions = jest.fn().mockResolvedValue(undefined)

      const txContext = { transactionManager: {} as never }
      await service.finishSepGatewayCall(
        "sepcal_2",
        { outcome: "response", status: 1, state: 100 },
        completedAt,
        { status: "verified", confirms_payment: true },
        true,
        txContext,
      )

      expect(service.updateCheckoutAdmissions).toHaveBeenCalledWith(
        {
          id: "ckad_1",
          status: "verified",
          confirmation_call_id: "sepcal_2",
          gateway_evidence: {
            outcome: "response",
            status: 1,
            state: 100,
            call_id: "sepcal_2",
            operation: "verify",
            requested_at: requestedAt.toISOString(),
            observed_at: completedAt.toISOString(),
            history: [
              { operation: "request" },
              {
                outcome: "response",
                status: 1,
                state: 100,
                call_id: "sepcal_2",
                operation: "verify",
                requested_at: requestedAt.toISOString(),
                observed_at: completedAt.toISOString(),
              },
            ],
          },
        },
        txContext,
      )
    })

    it("returns early without overwriting when the gateway call is already completed", async () => {
      const service = createService()
      const alreadyCompleted = {
        id: "sepcal_done",
        attempt_id: "ckad_1",
        operation: "verify",
        requested_at: new Date("2026-12-12T10:00:00.000Z"),
        completed_at: new Date("2026-12-12T10:00:01.000Z"),
      }
      service.retrieveSepGatewayCall = jest.fn().mockResolvedValue(alreadyCompleted)
      service.updateSepGatewayCalls = jest.fn()
      service.updateCheckoutAdmissions = jest.fn()

      const txContext = { transactionManager: {} as never }
      const result = await service.finishSepGatewayCall(
        "sepcal_done",
        { outcome: "abandoned" },
        new Date("2026-12-12T10:05:00.000Z"),
        { status: "review" },
        true,
        txContext,
      )

      expect(result).toBe(alreadyCompleted)
      expect(service.updateSepGatewayCalls).not.toHaveBeenCalled()
      expect(service.updateCheckoutAdmissions).not.toHaveBeenCalled()
    })
  })
})

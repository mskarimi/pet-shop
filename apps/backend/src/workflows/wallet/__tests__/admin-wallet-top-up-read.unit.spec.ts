import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, WILDCARD } from "@medusajs/framework/utils"

import { WALLET_TOP_UP_MODULE } from "../../../modules/wallet-top-up"
import { WALLET_ADJUSTMENT_PERMISSION_MESSAGE } from "../../../modules/wallet-top-up/adjustment-permissions"
import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../../policies/wallet-top-up-adjustment"
import {
  ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT,
  ADMIN_WALLET_TOP_UP_MAX_LIMIT,
  adminWalletTopUpListQuery,
  listAdminWalletTopUps,
} from "../admin-wallet-top-up-read"

describe("admin wallet top-up list query validation", () => {
  it("applies bounded defaults when optional parameters are omitted", () => {
    expect(adminWalletTopUpListQuery.parse({})).toEqual({
      limit: ADMIN_WALLET_TOP_UP_DEFAULT_LIMIT,
      offset: 0,
    })
  })

  it("accepts valid exact identifier, status, limit, and offset", () => {
    expect(
      adminWalletTopUpListQuery.parse({
        q: "  wtu_123  ",
        status: "succeeded",
        limit: String(ADMIN_WALLET_TOP_UP_MAX_LIMIT),
        offset: "25",
      }),
    ).toEqual({
      q: "wtu_123",
      status: "succeeded",
      limit: ADMIN_WALLET_TOP_UP_MAX_LIMIT,
      offset: 25,
    })
  })

  it.each([
    { q: "" },
    { q: "   " },
    { q: "x".repeat(129) },
    { status: "unknown" },
    { limit: "" },
    { limit: "0" },
    { limit: "-1" },
    { limit: "51" },
    { limit: "1.5" },
    { limit: "abc" },
    { offset: "" },
    { offset: "-1" },
    { offset: "1.5" },
    { offset: "abc" },
    { unknown: "1" },
  ])("rejects invalid query input %p", (input) => {
    expect(adminWalletTopUpListQuery.safeParse(input).success).toBe(false)
  })

  it("derives can_adjust and adjustment_access_message from live Medusa RBAC permissions", async () => {
    const graph = jest.fn()
    const listAndCountWalletTopUps = jest.fn().mockResolvedValue([[], 0])
    const listWalletTopUpDiscrepancyReviews = jest.fn().mockResolvedValue([])
    const container = {
      resolve: (key: string) => {
        if (key === WALLET_TOP_UP_MODULE) {
          return { listAndCountWalletTopUps, listWalletTopUpDiscrepancyReviews }
        }
        if (key === ContainerRegistrationKeys.FEATURE_FLAG_ROUTER) {
          return { isFeatureEnabled: () => true }
        }
        if (key === ContainerRegistrationKeys.QUERY) {
          return { graph }
        }
        throw new Error(`Unexpected resolve key: ${key}`)
      },
    } as unknown as MedusaContainer

    // Policy holder
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_adj", rbac_roles: [{ id: "role_adj" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_adj",
            policies: [
              {
                resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
                operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
              },
            ],
          },
        ],
      })
    expect(
      await listAdminWalletTopUps(container, "usr_adj", { limit: 25, offset: 0 }, "user"),
    ).toMatchObject({
      can_adjust: true,
      adjustment_access_message: null,
    })

    // Super Admin wildcard without explicit policy
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_sa", rbac_roles: [{ id: "role_super_admin" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_super_admin", policies: [{ resource: WILDCARD, operation: WILDCARD }] }],
      })
    expect(
      await listAdminWalletTopUps(container, "usr_sa", { limit: 25, offset: 0 }, "user"),
    ).toMatchObject({
      can_adjust: true,
      adjustment_access_message: null,
    })

    // Unauthorized ordinary admin (empty roles or non-user actor)
    graph.mockResolvedValueOnce({ data: [{ id: "usr_unauth", rbac_roles: [] }] })
    expect(
      await listAdminWalletTopUps(container, "usr_unauth", { limit: 25, offset: 0 }, "user"),
    ).toMatchObject({
      can_adjust: false,
      adjustment_access_message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
    })

    expect(
      await listAdminWalletTopUps(container, "cus_1", { limit: 25, offset: 0 }, "customer"),
    ).toMatchObject({
      can_adjust: false,
      adjustment_access_message: WALLET_ADJUSTMENT_PERMISSION_MESSAGE,
    })
  })
})

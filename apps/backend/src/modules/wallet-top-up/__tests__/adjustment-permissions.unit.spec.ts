import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, WILDCARD } from "@medusajs/framework/utils"

import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_POLICY_DESCRIPTION,
  WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY,
  WALLET_TOP_UP_ADJUSTMENT_POLICY_NAME,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../../policies/wallet-top-up-adjustment"
import {
  WALLET_TOP_UP_RESOLUTION_OPERATION,
  WALLET_TOP_UP_RESOLUTION_RESOURCE,
} from "../../../policies/wallet-top-up-resolution"
import {
  evaluateWalletTopUpAdjustmentPolicies,
  resolveWalletTopUpAdjustmentPermissions,
} from "../adjustment-permissions"

describe("wallet top-up adjustment RBAC permissions", () => {
  it("defines a stable descriptive policy for opening and resolving wallet discrepancy reviews", () => {
    expect(WALLET_TOP_UP_ADJUSTMENT_RESOURCE).toBe("wallet_top_up_adjustment")
    expect(WALLET_TOP_UP_ADJUSTMENT_OPERATION).toBe("review_and_adjust")
    expect(WALLET_TOP_UP_ADJUSTMENT_POLICY_NAME).toBe("WalletTopUpReviewAndAdjust")
    expect(WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY).toBe("wallet_top_up_adjustment:review_and_adjust")
    expect(WALLET_TOP_UP_ADJUSTMENT_POLICY_DESCRIPTION).toContain("discrepancy reviews")
    expect(WALLET_TOP_UP_ADJUSTMENT_POLICY_DESCRIPTION).toContain("wallet balance adjustments")
  })

  it("grants adjustment access only for the adjustment policy or Super Admin wildcard", () => {
    expect(evaluateWalletTopUpAdjustmentPolicies([])).toEqual({ can_adjust: false })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        { resource: "order", operation: "read" },
        { resource: "product", operation: "update" },
      ]),
    ).toEqual({ can_adjust: false })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        {
          resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
          operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
        },
        { resource: WALLET_TOP_UP_RESOLUTION_RESOURCE, operation: WILDCARD },
      ]),
    ).toEqual({ can_adjust: false })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        { resource: WILDCARD, operation: "read" },
      ]),
    ).toEqual({ can_adjust: false })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        {
          resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
          operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
        },
      ]),
    ).toEqual({ can_adjust: true })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        { resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE, operation: WILDCARD },
      ]),
    ).toEqual({ can_adjust: true })

    expect(
      evaluateWalletTopUpAdjustmentPolicies([
        { resource: WILDCARD, operation: WILDCARD },
      ]),
    ).toEqual({ can_adjust: true })
  })

  it("evaluates live user roles from the database and fails closed for disabled RBAC, non-users, or empty roles", async () => {
    const graph = jest.fn()
    const isFeatureEnabled = jest.fn(() => true)
    const container = {
      resolve: (key: string) => {
        if (key === ContainerRegistrationKeys.FEATURE_FLAG_ROUTER) {
          return { isFeatureEnabled }
        }
        if (key === ContainerRegistrationKeys.QUERY) {
          return { graph }
        }
        throw new Error(`Unexpected resolve key: ${key}`)
      },
    } as unknown as MedusaContainer

    expect(await resolveWalletTopUpAdjustmentPermissions(container, null, "user")).toEqual({
      can_adjust: false,
    })
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "cus_1", "customer")).toEqual({
      can_adjust: false,
    })

    isFeatureEnabled.mockReturnValueOnce(false)
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "usr_1", "user")).toEqual({
      can_adjust: false,
    })
    expect(graph).not.toHaveBeenCalled()

    graph.mockResolvedValueOnce({ data: [{ id: "usr_no_roles", rbac_roles: [] }] })
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "usr_no_roles", "user")).toEqual({
      can_adjust: false,
    })

    // Recheck/unpaid-only admin does not gain adjustment permission
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_res_only", rbac_roles: [{ id: "role_res" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_res",
            policies: [
              {
                resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
                operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "usr_res_only", "user")).toEqual({
      can_adjust: false,
    })

    // Ordinary admin with adjustment policy
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_adj", rbac_roles: [{ id: "role_adj" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_adj",
            policies: [
              { resource: "order", operation: "read" },
              {
                resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
                operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "usr_adj", "user")).toEqual({
      can_adjust: true,
    })

    // Super Admin without explicit adjustment policy assignment
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_sa", rbac_roles: [{ id: "role_super_admin" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_super_admin", policies: [{ resource: WILDCARD, operation: WILDCARD }] }],
      })
    expect(await resolveWalletTopUpAdjustmentPermissions(container, "usr_sa", "user")).toEqual({
      can_adjust: true,
    })
  })
})

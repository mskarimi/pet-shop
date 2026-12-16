import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, WILDCARD } from "@medusajs/framework/utils"

import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../../policies/wallet-top-up-adjustment"
import {
  WALLET_TOP_UP_RESOLUTION_OPERATION,
  WALLET_TOP_UP_RESOLUTION_POLICY_DESCRIPTION,
  WALLET_TOP_UP_RESOLUTION_POLICY_KEY,
  WALLET_TOP_UP_RESOLUTION_POLICY_NAME,
  WALLET_TOP_UP_RESOLUTION_RESOURCE,
} from "../../../policies/wallet-top-up-resolution"
import {
  evaluateWalletTopUpResolutionPolicies,
  resolveWalletTopUpResolutionPermissions,
} from "../resolution-permissions"

describe("wallet top-up original resolution RBAC permissions", () => {
  it("defines a stable descriptive policy for recheck and mark as unpaid", () => {
    expect(WALLET_TOP_UP_RESOLUTION_RESOURCE).toBe("wallet_top_up_resolution")
    expect(WALLET_TOP_UP_RESOLUTION_OPERATION).toBe("recheck_and_mark_unpaid")
    expect(WALLET_TOP_UP_RESOLUTION_POLICY_NAME).toBe("WalletTopUpRecheckAndMarkUnpaid")
    expect(WALLET_TOP_UP_RESOLUTION_POLICY_KEY).toBe(
      "wallet_top_up_resolution:recheck_and_mark_unpaid",
    )
    expect(WALLET_TOP_UP_RESOLUTION_POLICY_DESCRIPTION).toContain("Recheck gateway")
    expect(WALLET_TOP_UP_RESOLUTION_POLICY_DESCRIPTION).toContain("unpaid")
  })

  it("grants recheck/unpaid only for the policy or Super Admin, and reserves approve for Super Admin wildcard", () => {
    expect(evaluateWalletTopUpResolutionPolicies([])).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })

    expect(
      evaluateWalletTopUpResolutionPolicies([
        { resource: "order", operation: "read" },
        { resource: "product", operation: "update" },
      ]),
    ).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })

    expect(
      evaluateWalletTopUpResolutionPolicies([
        {
          resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
          operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
        },
        { resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE, operation: WILDCARD },
      ]),
    ).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })

    expect(
      evaluateWalletTopUpResolutionPolicies([
        {
          resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
          operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
        },
      ]),
    ).toEqual({
      can_recheck_and_mark_unpaid: true,
      can_approve: false,
    })

    expect(
      evaluateWalletTopUpResolutionPolicies([
        { resource: WALLET_TOP_UP_RESOLUTION_RESOURCE, operation: WILDCARD },
      ]),
    ).toEqual({
      can_recheck_and_mark_unpaid: true,
      can_approve: false,
    })

    expect(
      evaluateWalletTopUpResolutionPolicies([
        { resource: WILDCARD, operation: WILDCARD },
      ]),
    ).toEqual({
      can_recheck_and_mark_unpaid: true,
      can_approve: true,
    })
  })

  it("evaluates live user roles from the database and fails closed for disabled RBAC, missing users, or empty roles", async () => {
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

    expect(await resolveWalletTopUpResolutionPermissions(container, null, "user")).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })
    expect(await resolveWalletTopUpResolutionPermissions(container, "cus_1", "customer")).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })

    isFeatureEnabled.mockReturnValueOnce(false)
    expect(await resolveWalletTopUpResolutionPermissions(container, "usr_1", "user")).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })
    expect(graph).not.toHaveBeenCalled()

    // User with no roles fails closed (never falls into Medusa's empty-roles true behavior)
    graph.mockResolvedValueOnce({ data: [{ id: "usr_no_roles", rbac_roles: [] }] })
    expect(await resolveWalletTopUpResolutionPermissions(container, "usr_no_roles", "user")).toEqual({
      can_recheck_and_mark_unpaid: false,
      can_approve: false,
    })

    // Ordinary admin with wallet policy only
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_op", rbac_roles: [{ id: "role_op" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_op",
            policies: [
              { resource: "order", operation: "read" },
              {
                resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
                operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveWalletTopUpResolutionPermissions(container, "usr_op", "user")).toEqual({
      can_recheck_and_mark_unpaid: true,
      can_approve: false,
    })

    // Super Admin without explicit wallet policy assignment
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_sa", rbac_roles: [{ id: "role_super_admin" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_super_admin", policies: [{ resource: WILDCARD, operation: WILDCARD }] }],
      })
    expect(await resolveWalletTopUpResolutionPermissions(container, "usr_sa", "user")).toEqual({
      can_recheck_and_mark_unpaid: true,
      can_approve: true,
    })
  })
})

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, WILDCARD } from "@medusajs/framework/utils"

import {
  ORDER_CANCELLATION_SEP_OPERATION,
  ORDER_CANCELLATION_SEP_POLICY_DESCRIPTION,
  ORDER_CANCELLATION_SEP_POLICY_KEY,
  ORDER_CANCELLATION_SEP_POLICY_NAME,
  ORDER_CANCELLATION_SEP_RESOURCE,
} from "../../../policies/order-cancellation-sep"
import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../../policies/wallet-top-up-adjustment"
import {
  WALLET_TOP_UP_RESOLUTION_OPERATION,
  WALLET_TOP_UP_RESOLUTION_RESOURCE,
} from "../../../policies/wallet-top-up-resolution"
import {
  evaluateOrderCancellationSepPolicies,
  resolveOrderCancellationSepPermissions,
} from "../permissions"

describe("ORDER-15 SEP order cancellation RBAC permissions", () => {
  it("defines a stable descriptive policy for SEP order cancellation to wallet", () => {
    expect(ORDER_CANCELLATION_SEP_RESOURCE).toBe("order_cancellation_sep")
    expect(ORDER_CANCELLATION_SEP_OPERATION).toBe("cancel_to_wallet")
    expect(ORDER_CANCELLATION_SEP_POLICY_NAME).toBe("OrderCancellationSepCancelToWallet")
    expect(ORDER_CANCELLATION_SEP_POLICY_KEY).toBe("order_cancellation_sep:cancel_to_wallet")
    expect(ORDER_CANCELLATION_SEP_POLICY_DESCRIPTION).toContain("SEP")
    expect(ORDER_CANCELLATION_SEP_POLICY_DESCRIPTION).toContain("order:read")
  })

  it("requires both order:read and order_cancellation_sep:cancel_to_wallet, or Super Admin wildcard", () => {
    expect(evaluateOrderCancellationSepPolicies([])).toEqual({
      can_read_order: false,
      can_cancel_sep_order: false,
      allowed: false,
    })

    // Ordinary admin with order:read only
    expect(
      evaluateOrderCancellationSepPolicies([
        { resource: "order", operation: "read" },
        { resource: "product", operation: "read" },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: false,
      allowed: false,
    })

    // Missing order:read even when SEP cancellation policy is present
    expect(
      evaluateOrderCancellationSepPolicies([
        {
          resource: ORDER_CANCELLATION_SEP_RESOURCE,
          operation: ORDER_CANCELLATION_SEP_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: false,
      can_cancel_sep_order: true,
      allowed: false,
    })

    // Unrelated wallet permissions + order:read
    expect(
      evaluateOrderCancellationSepPolicies([
        { resource: "order", operation: "read" },
        {
          resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
          operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
        },
        {
          resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
          operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: false,
      allowed: false,
    })

    // Both exact policies present
    expect(
      evaluateOrderCancellationSepPolicies([
        { resource: "order", operation: "read" },
        {
          resource: ORDER_CANCELLATION_SEP_RESOURCE,
          operation: ORDER_CANCELLATION_SEP_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      allowed: true,
    })

    // Wildcard resource/operation combos
    expect(
      evaluateOrderCancellationSepPolicies([
        { resource: "order", operation: WILDCARD },
        { resource: ORDER_CANCELLATION_SEP_RESOURCE, operation: WILDCARD },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      allowed: true,
    })

    // Super Admin wildcard
    expect(
      evaluateOrderCancellationSepPolicies([
        { resource: WILDCARD, operation: WILDCARD },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      allowed: true,
    })
  })

  it("evaluates live user roles from the database and fails closed for disabled RBAC, missing actors, or empty roles", async () => {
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

    expect(await resolveOrderCancellationSepPermissions(container, null, "user")).toEqual({
      can_read_order: false,
      can_cancel_sep_order: false,
      allowed: false,
    })
    expect(await resolveOrderCancellationSepPermissions(container, "cus_1", "customer")).toEqual({
      can_read_order: false,
      can_cancel_sep_order: false,
      allowed: false,
    })

    isFeatureEnabled.mockReturnValueOnce(false)
    expect(await resolveOrderCancellationSepPermissions(container, "usr_1", "user")).toEqual({
      can_read_order: false,
      can_cancel_sep_order: false,
      allowed: false,
    })
    expect(graph).not.toHaveBeenCalled()

    // Empty roles fail closed
    graph.mockResolvedValueOnce({ data: [{ id: "usr_no_roles", rbac_roles: [] }] })
    expect(await resolveOrderCancellationSepPermissions(container, "usr_no_roles", "user")).toEqual({
      can_read_order: false,
      can_cancel_sep_order: false,
      allowed: false,
    })

    // Missing order:read
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_no_read", rbac_roles: [{ id: "role_no_read" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_no_read",
            policies: [
              {
                resource: ORDER_CANCELLATION_SEP_RESOURCE,
                operation: ORDER_CANCELLATION_SEP_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveOrderCancellationSepPermissions(container, "usr_no_read", "user")).toEqual({
      can_read_order: false,
      can_cancel_sep_order: true,
      allowed: false,
    })

    // Selected admin with both permissions
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_selected", rbac_roles: [{ id: "role_selected" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_selected",
            policies: [
              { resource: "order", operation: "read" },
              {
                resource: ORDER_CANCELLATION_SEP_RESOURCE,
                operation: ORDER_CANCELLATION_SEP_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveOrderCancellationSepPermissions(container, "usr_selected", "user")).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      allowed: true,
    })

    // Super Admin
    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_sa", rbac_roles: [{ id: "role_super_admin" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_super_admin", policies: [{ resource: WILDCARD, operation: WILDCARD }] }],
      })
    expect(await resolveOrderCancellationSepPermissions(container, "usr_sa", "user")).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      allowed: true,
    })
  })
})

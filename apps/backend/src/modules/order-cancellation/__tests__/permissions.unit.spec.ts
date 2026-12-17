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
  ORDER_CANCELLATION_WALLET_OPERATION,
  ORDER_CANCELLATION_WALLET_POLICY_DESCRIPTION,
  ORDER_CANCELLATION_WALLET_POLICY_KEY,
  ORDER_CANCELLATION_WALLET_POLICY_NAME,
  ORDER_CANCELLATION_WALLET_RESOURCE,
} from "../../../policies/order-cancellation-wallet"
import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../../policies/wallet-top-up-adjustment"
import {
  WALLET_TOP_UP_RESOLUTION_OPERATION,
  WALLET_TOP_UP_RESOLUTION_RESOURCE,
} from "../../../policies/wallet-top-up-resolution"
import {
  evaluateAdminOrderCancellationPolicies,
  evaluateOrderCancellationSepPolicies,
  evaluateOrderCancellationWalletPolicies,
  evaluateOrderReadPolicy,
  resolveAdminOrderCancellationPermissions,
  resolveOrderCancellationSepPermissions,
  resolveOrderCancellationWalletPermissions,
  resolveOrderReadPermission,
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

describe("ORDER-18 order-read & ORDER-20 wallet-paid order cancellation RBAC permissions", () => {
  it("defines a stable descriptive policy for wallet-paid order cancellation", () => {
    expect(ORDER_CANCELLATION_WALLET_RESOURCE).toBe("order_cancellation_wallet")
    expect(ORDER_CANCELLATION_WALLET_OPERATION).toBe("cancel_to_wallet")
    expect(ORDER_CANCELLATION_WALLET_POLICY_NAME).toBe("OrderCancellationWalletCancelToWallet")
    expect(ORDER_CANCELLATION_WALLET_POLICY_KEY).toBe("order_cancellation_wallet:cancel_to_wallet")
    expect(ORDER_CANCELLATION_WALLET_POLICY_DESCRIPTION).toContain("wallet-paid")
    expect(ORDER_CANCELLATION_WALLET_POLICY_DESCRIPTION).toContain("order:read")
  })

  it("enforces order:read for ORDER-18 and isolates SEP vs wallet-paid vs unrelated wallet policies", () => {
    expect(evaluateOrderReadPolicy([])).toBe(false)
    expect(evaluateOrderReadPolicy([{ resource: "product", operation: "read" }])).toBe(false)
    expect(evaluateOrderReadPolicy([{ resource: "order", operation: "read" }])).toBe(true)
    expect(evaluateOrderReadPolicy([{ resource: "order", operation: WILDCARD }])).toBe(true)
    expect(evaluateOrderReadPolicy([{ resource: WILDCARD, operation: "read" }])).toBe(true)
    expect(evaluateOrderReadPolicy([{ resource: WILDCARD, operation: WILDCARD }])).toBe(true)

    // Missing order:read even with wallet-paid policy
    expect(
      evaluateOrderCancellationWalletPolicies([
        {
          resource: ORDER_CANCELLATION_WALLET_RESOURCE,
          operation: ORDER_CANCELLATION_WALLET_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: false,
      can_cancel_wallet_order: true,
      allowed: false,
    })

    // SEP cancellation + order:read does not grant wallet-paid cancellation
    expect(
      evaluateAdminOrderCancellationPolicies([
        { resource: "order", operation: "read" },
        {
          resource: ORDER_CANCELLATION_SEP_RESOURCE,
          operation: ORDER_CANCELLATION_SEP_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      can_cancel_wallet_order: false,
    })

    // Wallet-paid cancellation + order:read does not grant SEP cancellation
    expect(
      evaluateAdminOrderCancellationPolicies([
        { resource: "order", operation: "read" },
        {
          resource: ORDER_CANCELLATION_WALLET_RESOURCE,
          operation: ORDER_CANCELLATION_WALLET_OPERATION,
        },
      ]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: false,
      can_cancel_wallet_order: true,
    })

    // Unrelated wallet policies + order:read grant neither SEP nor wallet-paid cancellation
    expect(
      evaluateAdminOrderCancellationPolicies([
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
      can_cancel_wallet_order: false,
    })

    // Super Admin inherits all
    expect(
      evaluateAdminOrderCancellationPolicies([{ resource: WILDCARD, operation: WILDCARD }]),
    ).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      can_cancel_wallet_order: true,
    })
  })

  it("resolves live order:read and wallet-paid cancellation roles from RBAC storage", async () => {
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

    expect(await resolveOrderReadPermission(container, null, "user")).toBe(false)
    expect(await resolveOrderCancellationWalletPermissions(container, "cus_1", "customer")).toEqual({
      can_read_order: false,
      can_cancel_wallet_order: false,
      allowed: false,
    })

    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_wallet_admin", rbac_roles: [{ id: "role_wallet" }] }] })
      .mockResolvedValueOnce({
        data: [
          {
            id: "role_wallet",
            policies: [
              { resource: "order", operation: "read" },
              {
                resource: ORDER_CANCELLATION_WALLET_RESOURCE,
                operation: ORDER_CANCELLATION_WALLET_OPERATION,
              },
            ],
          },
        ],
      })
    expect(await resolveOrderCancellationWalletPermissions(container, "usr_wallet_admin", "user")).toEqual({
      can_read_order: true,
      can_cancel_wallet_order: true,
      allowed: true,
    })

    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_read", rbac_roles: [{ id: "role_read" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_read", policies: [{ resource: "order", operation: "read" }] }],
      })
    expect(await resolveOrderReadPermission(container, "usr_read", "user")).toBe(true)

    graph
      .mockResolvedValueOnce({ data: [{ id: "usr_sa", rbac_roles: [{ id: "role_sa" }] }] })
      .mockResolvedValueOnce({
        data: [{ id: "role_sa", policies: [{ resource: WILDCARD, operation: WILDCARD }] }],
      })
    expect(await resolveAdminOrderCancellationPermissions(container, "usr_sa", "user")).toEqual({
      can_read_order: true,
      can_cancel_sep_order: true,
      can_cancel_wallet_order: true,
    })
  })
})

import { listOrders } from "@lib/data/orders"
import type { OrderListParams } from "@lib/api/services/orders"

import { ORDERS_PAGE_SIZE } from "../constants"

export const getAccountOrders = (params?: OrderListParams) =>
  listOrders(params?.limit ?? ORDERS_PAGE_SIZE, params?.offset ?? 0, params)

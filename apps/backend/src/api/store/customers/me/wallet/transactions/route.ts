import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import {
  getAuthenticatedCustomerId,
  toNumber,
} from "../../../../wallet-helpers";
import { WALLET_TOP_UP_MODULE } from "../../../../../../modules/wallet-top-up";
import WalletTopUpService from "../../../../../../modules/wallet-top-up/service";

import type { StoreGetWalletTransactions } from "./validators";

type StoreCreditTransaction = {
  id: string;
  account_id: string;
  amount: unknown;
  type: string;
  reference?: string | null;
  reference_id?: string | null;
  note?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
};

const cancellationReferencePrefix = "order_cancellation_refund:";

const transactionType = (transaction: StoreCreditTransaction) => {
  if (transaction.reference === "wallet_top_up") return "wallet_top_up";
  if (transaction.reference === "cart") return "wallet_payment";
  if (transaction.reference === "order_cancellation") {
    return "order_cancellation_refund";
  }

  return transaction.type === "debit" ? "manual_debit" : "manual_credit";
};

const cancellationOrderId = (referenceId?: string | null) =>
  referenceId?.startsWith(cancellationReferencePrefix)
    ? referenceId.slice(cancellationReferencePrefix.length)
    : undefined;

export async function GET(
  req: MedusaRequest<StoreGetWalletTransactions>,
  res: MedusaResponse,
) {
  const customerId = getAuthenticatedCustomerId(
    req as unknown as { auth_context?: { actor_id?: string } },
  );
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { limit, offset } = req.validatedQuery as StoreGetWalletTransactions;

  const { data: accounts } = await query.graph({
    entity: "store_credit_account",
    fields: ["id", "currency_code"],
    filters: { customer_id: customerId },
  });
  const accountIds = accounts.map((account: { id: string }) => account.id);

  if (!accountIds.length) {
    res.status(200).json({ transactions: [], count: 0, limit, offset });
    return;
  }

  const { data, metadata } = await query.graph({
    entity: "account_transaction",
    fields: [
      "id",
      "account_id",
      "amount",
      "type",
      "reference",
      "reference_id",
      "note",
      "metadata",
      "created_at",
    ],
    filters: { account_id: accountIds },
    pagination: {
      skip: offset,
      take: limit,
      order: { created_at: "DESC", id: "DESC" },
    },
  });
  const transactions = data as StoreCreditTransaction[];
  const topUpTransactionIds = transactions
    .filter((transaction) => transaction.reference === "wallet_top_up")
    .map((transaction) => transaction.id);
  const topUpService = req.scope.resolve<WalletTopUpService>(
    WALLET_TOP_UP_MODULE,
  );
  const topUps = topUpTransactionIds.length
    ? await topUpService.listWalletTopUps({
        customer_id: customerId,
        store_credit_transaction_id: topUpTransactionIds,
      })
    : [];
  const topUpReferenceByTransactionId = new Map(
    topUps.map((topUp) => [
      topUp.store_credit_transaction_id,
      topUp.gateway_transaction_id ?? topUp.payment_reference ?? topUp.id,
    ]),
  );
  const accountCurrencies = new Map(
    accounts.map((account: { id: string; currency_code: string }) => [
      account.id,
      account.currency_code,
    ]),
  );
  const cartIds = transactions
    .filter((transaction) => transaction.reference === "cart")
    .map((transaction) => transaction.reference_id)
    .filter((id): id is string => Boolean(id));
  const cancelledOrderIds = transactions
    .map((transaction) => cancellationOrderId(transaction.reference_id))
    .filter((id): id is string => Boolean(id));
  const { data: orderCarts } = cartIds.length
    ? await query.graph({
        entity: "order_cart",
        fields: ["cart_id", "order_id"],
        filters: { cart_id: cartIds },
      })
    : { data: [] };
  const orderIds = [
    ...cancelledOrderIds,
    ...(orderCarts as Array<{ order_id?: string }>).map(
      ({ order_id }) => order_id,
    ),
  ].filter((id): id is string => Boolean(id));
  const { data: orders } = orderIds.length
    ? await query.graph({
        entity: "order",
        fields: ["id", "display_id"],
        filters: { id: orderIds },
      })
    : { data: [] };
  const orderByCartId = new Map(
    (orderCarts as Array<{ cart_id: string; order_id: string }>).map(
      ({ cart_id, order_id }) => [cart_id, order_id],
    ),
  );
  const displayIdByOrderId = new Map(
    (orders as Array<{ id: string; display_id: number | string }>).map(
      ({ id, display_id }) => [id, display_id],
    ),
  );

  res.status(200).json({
    transactions: transactions.map((transaction) => {
      const orderId =
        cancellationOrderId(transaction.reference_id) ??
        (transaction.reference === "cart"
          ? orderByCartId.get(transaction.reference_id ?? "")
          : undefined);

      return {
        id: transaction.id,
        type: transactionType(transaction),
        direction: transaction.type === "debit" ? "debit" : "credit",
        amount: toNumber(transaction.amount),
        currency_code: accountCurrencies.get(transaction.account_id) ?? "irr",
        status: null,
        description: transaction.note ?? null,
        reference:
          topUpReferenceByTransactionId.get(transaction.id) ??
          transaction.reference_id ??
          transaction.reference ??
          null,
        order_id: orderId ?? null,
        order_display_id: orderId
          ? (displayIdByOrderId.get(orderId) ?? null)
          : null,
        created_at: transaction.created_at,
        metadata: transaction.metadata ?? null,
      };
    }),
    count: metadata?.count ?? 0,
    limit,
    offset,
  });
}

# Repository documentation

Read the nearest `AGENTS.md` first, then only the documents required for the task.

| Task | Required documents |
| --- | --- |
| Cross-app architecture/change planning | [architecture](architecture.md), [task workflow](task-workflow.md) |
| API contract change | [API conventions](api-conventions.md), [backend Swagger/OpenAPI](../apps/backend/docs/api/swagger-openapi.md) |
| Money display or financial behavior | [money and currency](money-and-currency.md) |
| Checkout/payment/wallet/cancellation/shipping | Relevant [domain flow](flows/checkout.md), [domain rules](domain-rules.md) |
| Validation strategy | [testing](testing-strategy.md), applicable app testing guide |
| Docker/two-VPS deployment | [Docker deployment](deployment/docker.md), [application VPS](deployment/application-vps.md), [infrastructure VPS](deployment/infrastructure-vps.md), [Nginx](deployment/nginx.md) |
| Storefront work | [storefront index](../apps/storefront/docs/README.md) |
| Backend work | [backend index](../apps/backend/docs/README.md) |

Flow guides: [checkout](flows/checkout.md), [online payment](flows/online-payment.md), [wallet checkout](flows/wallet.md), [wallet top-up](flows/wallet-topup.md), [cancellation/refund](flows/order-cancellation.md), and [shipping/fulfillment](flows/shipping.md).

Shared rules belong here; app-specific implementation belongs in the app documentation. Link to the canonical source rather than copying detail.

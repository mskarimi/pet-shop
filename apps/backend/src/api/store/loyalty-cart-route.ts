import { dirname, join } from "node:path"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

type NativeRoute = (req: MedusaRequest, res: MedusaResponse) => Promise<void>

export function loadLoyaltyCartRoute(name: "gift-cards" | "store-credits") {
  // Loyalty 2.16 loads its routes from the compiled plugin and exports no
  // importable API subpaths. Load the same handler as the framework scanner.
  const root = dirname(require.resolve("@medusajs/loyalty-plugin/package.json"))
  return require(join(root, ".medusa/server/src/api/store/carts/[id]", name, "route.js")) as {
    POST: NativeRoute
    DELETE: NativeRoute
  }
}

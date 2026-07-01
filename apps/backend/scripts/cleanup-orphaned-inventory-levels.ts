import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"

const TARGET_LOCATION_ID = "sloc_01KSPTQBMH3NAC2QBT8VPAGV0P"
const PAGE_SIZE = 100

type InventoryLevelRow = {
  id: string
  inventory_item_id: string
  location_id: string
  stocked_quantity: number
  reserved_quantity: number
  incoming_quantity: number
}

const isApplyMode = () => {
  return (
    process.argv.includes("--apply") ||
    process.env.CLEANUP_ORPHANED_INVENTORY_LEVELS_APPLY === "true"
  )
}

const asNumber = (value: unknown): number => {
  return Number(value ?? 0)
}

const getInventoryLevels = async (
  container: MedusaContainer
): Promise<InventoryLevelRow[]> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const levels: InventoryLevelRow[] = []
  let skip = 0

  while (true) {
    const { data, metadata } = await query.graph({
      entity: "inventory_level",
      fields: [
        "id",
        "inventory_item_id",
        "location_id",
        "stocked_quantity",
        "reserved_quantity",
        "incoming_quantity",
      ],
      filters: {
        location_id: TARGET_LOCATION_ID,
      },
      pagination: {
        skip,
        take: PAGE_SIZE,
        order: {
          inventory_item_id: "ASC",
        },
      },
    })

    levels.push(
      ...data.map((level) => ({
        id: level.id,
        inventory_item_id: level.inventory_item_id,
        location_id: level.location_id,
        stocked_quantity: asNumber(level.stocked_quantity),
        reserved_quantity: asNumber(level.reserved_quantity),
        incoming_quantity: asNumber(level.incoming_quantity),
      }))
    )

    skip += PAGE_SIZE

    if (data.length < PAGE_SIZE || (metadata?.count && skip >= metadata.count)) {
      break
    }
  }

  return levels
}

/*
 * One-time cleanup for orphaned inventory levels left behind after deleting
 * stock location sloc_01KSPTQBMH3NAC2QBT8VPAGV0P from the Admin panel.
 *
 * Dry run, logs what would be deleted and changes nothing:
 *   pnpm medusa exec ./scripts/cleanup-orphaned-inventory-levels.ts
 *   pnpm cleanup:orphaned-inventory-levels
 *
 * Apply, deletes the listed inventory levels with Medusa's official workflow:
 *   CLEANUP_ORPHANED_INVENTORY_LEVELS_APPLY=true pnpm medusa exec ./scripts/cleanup-orphaned-inventory-levels.ts
 *   pnpm cleanup:orphaned-inventory-levels:apply
 *
 * This script only targets TARGET_LOCATION_ID and does not modify products,
 * variants, orders, carts, reservations, or other stock locations.
 */
export default async function cleanup_orphaned_inventory_levels({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const apply = isApplyMode()

  logger.info(
    `Searching inventory levels for deleted stock location ${TARGET_LOCATION_ID}`
  )

  const levels = await getInventoryLevels(container)

  if (!levels.length) {
    logger.info("No inventory levels found for the target stock location.")
    return
  }

  logger.info(
    `Found ${levels.length} inventory level(s) for ${TARGET_LOCATION_ID}.`
  )
  logger.info("Affected inventory levels before cleanup:")

  for (const level of levels) {
    logger.info(
      JSON.stringify({
        inventory_level_id: level.id,
        inventory_item_id: level.inventory_item_id,
        location_id: level.location_id,
        stocked_quantity: level.stocked_quantity,
        reserved_quantity: level.reserved_quantity,
        incoming_quantity: level.incoming_quantity,
      })
    )
  }

  const blockedLevels = levels.filter(
    (level) => level.reserved_quantity > 0 || level.incoming_quantity > 0
  )

  if (blockedLevels.length) {
    logger.warn(
      `${blockedLevels.length} level(s) have reserved or incoming quantity. ` +
        "Medusa's official delete workflow will not delete those even with force: true."
    )
  }

  if (!apply) {
    logger.warn(
      "Dry run only. Re-run with CLEANUP_ORPHANED_INVENTORY_LEVELS_APPLY=true to delete these inventory levels."
    )
    return
  }

  const levelIds = levels.map((level) => level.id)

  logger.warn(
    `Deleting ${levelIds.length} inventory level(s) for ${TARGET_LOCATION_ID} with force: true.`
  )

  await deleteInventoryLevelsWorkflow(container).run({
    input: {
      id: levelIds,
      force: true,
    },
  })

  logger.info(
    `Deleted ${levelIds.length} inventory level(s) for ${TARGET_LOCATION_ID}.`
  )
}

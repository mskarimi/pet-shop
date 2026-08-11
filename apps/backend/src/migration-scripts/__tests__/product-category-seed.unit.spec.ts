declare const describe: (name: string, callback: () => void) => void
declare const it: (name: string, callback: () => Promise<void> | void) => void
declare const expect: (value: unknown) => {
  toBe(expected: unknown): void
  toBeLessThan(expected: number): void
  toEqual(expected: unknown): void
  toHaveLength(expected: number): void
  toContain(expected: string): void
}

import {
  dogAndCatCategorySeedNodes,
  planProductCategoryReconciliation,
  reconcileProductCategories,
} from "../product-category-seed"

type Category = {
  id: string
  name: string
  handle: string
  parent_category_id: string | null
  is_active: boolean
  is_internal: boolean
  rank: number
}

const logger = { info: (_message: string) => undefined }

const createService = (initial: Category[] = [], raceHandle?: string, failHandle?: string) => {
  const categories = [...initial]
  const creates: Array<Pick<Category, "handle" | "parent_category_id">> = []
  let raced = false
  let failed = false
  const service = {
    listProductCategories: async (filters: { handle?: string }, config: { skip?: number; take?: number }) => {
      const matches = filters.handle ? categories.filter((category) => category.handle === filters.handle) : categories
      return matches.slice(config.skip ?? 0, (config.skip ?? 0) + (config.take ?? matches.length))
    },
    createProductCategories: async (input: Category[]) => {
      const category = input[0]
      if (category.handle === raceHandle && !raced) {
        raced = true
        categories.push({ ...category, id: `race_${category.handle}` })
        throw new Error("duplicate key value violates unique constraint product_category_handle")
      }
      if (category.handle === failHandle && !failed) {
        failed = true
        throw new Error("temporary product category service failure")
      }
      const created = { ...category, id: `pcat_${categories.length + 1}` }
      categories.push(created)
      creates.push({ handle: created.handle, parent_category_id: created.parent_category_id })
      return [created]
    },
  }
  return { service, categories, creates }
}

const canonicalCategory = (handle: string, overrides: Partial<Category> = {}): Category => {
  const node = dogAndCatCategorySeedNodes.find((candidate) => candidate.handle === handle)!
  return { id: `existing_${handle}`, name: node.name, handle, parent_category_id: node.parentHandle ? `existing_${node.parentHandle}` : null, is_active: true, is_internal: false, rank: node.rank, ...overrides }
}

const allCanonicalCategories = (): Category[] => dogAndCatCategorySeedNodes.map(({ handle }) => canonicalCategory(handle))

describe("product category reconciliation", () => {
  it("creates the entire canonical taxonomy from an empty state in parent-first order", async () => {
    const { service, creates } = createService()
    const result = await reconcileProductCategories(service as never, logger, { dryRun: false })
    expect(result.created).toBe(dogAndCatCategorySeedNodes.length)
    expect(creates).toHaveLength(dogAndCatCategorySeedNodes.length)
    expect(creates.findIndex(({ handle }) => handle === "dog")).toBeLessThan(creates.findIndex(({ handle }) => handle === "dog-food"))
    expect(creates.find(({ handle }) => handle === "dog-food")?.parent_category_id).toBe("pcat_1")
  })

  it("does no writes when everything exists, including inactive/internal expected categories", async () => {
    const all = allCanonicalCategories()
    all.find(({ handle }) => handle === "dog-food")!.is_active = false
    all.find(({ handle }) => handle === "cat-toys")!.is_internal = true
    const { service, creates } = createService(all)
    const plan = await planProductCategoryReconciliation(service as never)
    const result = await reconcileProductCategories(service as never, logger, { dryRun: false })
    expect(result.created).toBe(0)
    expect(creates).toHaveLength(0)
    expect(plan.inactive.map(({ handle }) => handle)).toEqual(["dog-food"])
    expect(plan.visibilityInternal.map(({ handle }) => handle)).toEqual(["cat-toys"])
    expect(plan.statusConflicts.map(({ handle }) => handle)).toEqual(["dog-food", "cat-toys"])
  })

  it("creates only a missing child when its parent already exists", async () => {
    const { service, creates } = createService([canonicalCategory("dog"), canonicalCategory("dog-food")])
    // Restrict the canonical test surface by representing every other handle as existing.
    for (const node of dogAndCatCategorySeedNodes.filter(({ handle }) => !["dog", "dog-food", "dog-dry-food"].includes(handle))) {
      (await service.createProductCategories([canonicalCategory(node.handle)]))[0]
    }
    creates.length = 0
    const result = await reconcileProductCategories(service as never, logger, { dryRun: false })
    expect(result.created).toBe(1)
    expect(creates).toEqual([{ handle: "dog-dry-food", parent_category_id: "existing_dog-food" }])
  })

  it("creates exactly one missing category and a second invocation creates zero", async () => {
    const all = allCanonicalCategories().filter(({ handle }) => handle !== "cat-litter")
    const { service, creates, categories } = createService(all)
    const first = await reconcileProductCategories(service as never, logger, { dryRun: false })
    const second = await reconcileProductCategories(service as never, logger, { dryRun: false })
    expect(first.created).toBe(1)
    expect(second.created).toBe(0)
    expect(creates).toEqual([{ handle: "cat-litter", parent_category_id: "existing_cat-litter-and-toilet" }])
  })

  it("creates a missing parent before its missing descendant", async () => {
    const all = allCanonicalCategories().filter(({ handle }) => !["cat-food", "cat-dry-food"].includes(handle))
    const { service, creates, categories } = createService(all)
    await reconcileProductCategories(service as never, logger, { dryRun: false })
    const parent = creates.findIndex(({ handle }) => handle === "cat-food")
    const child = creates.findIndex(({ handle }) => handle === "cat-dry-food")
    expect(parent).toBeLessThan(child)
    expect(creates[child].parent_category_id).toBe(categories.find(({ handle }) => handle === "cat-food")?.id)
  })

  it("reports wrong parents and extra categories without modifying them", async () => {
    const all = allCanonicalCategories()
    all.find(({ handle }) => handle === "dog-dry-food")!.parent_category_id = "existing_dog"
    all.find(({ handle }) => handle === "cat-dry-food")!.parent_category_id = "deleted_parent"
    all.push({ id: "extra", name: "Special", handle: "special-offers", parent_category_id: null, is_active: true, is_internal: false, rank: 0 })
    const { service, creates } = createService(all)
    const messages: string[] = []
    const reportingLogger = { info: (message: string) => messages.push(message) }
    const plan = await planProductCategoryReconciliation(service as never)
    await reconcileProductCategories(service as never, reportingLogger, { dryRun: false })
    expect(plan.hierarchyConflicts).toHaveLength(2)
    expect(plan.extras.map(({ handle }) => handle)).toEqual(["special-offers"])
    expect(creates).toHaveLength(0)
    expect(messages.join("\n")).toContain("dog-dry-food\nExpected parent: dog-food\nCurrent parent: dog")
    expect(messages.join("\n")).toContain("cat-dry-food\nExpected parent: cat-food\nCurrent parent: missing (deleted_parent)")
    expect(messages.join("\n")).toContain("EXTRA / UNMANAGED")
  })

  it("dry run plans missing categories without writes and safely handles a unique-handle race on apply", async () => {
    const dry = createService()
    const preview = await reconcileProductCategories(dry.service as never, logger, { dryRun: true })
    expect(preview.created).toBe(0)
    expect(dry.creates).toHaveLength(0)

    const race = createService([], "dog")
    const applied = await reconcileProductCategories(race.service as never, logger, { dryRun: false })
    expect(applied.created).toBe(dogAndCatCategorySeedNodes.length - 1)
    expect(race.categories.filter(({ handle }) => handle === "dog")).toHaveLength(1)
  })

  it("resumes safely after a partial failure without recreating completed categories", async () => {
    const partial = createService([], undefined, "dog-dry-food")
    let failed = false
    try {
      await reconcileProductCategories(partial.service as never, logger, { dryRun: false })
    } catch {
      failed = true
    }
    expect(failed).toBe(true)
    expect(partial.categories.map(({ handle }) => handle)).toEqual(["dog", "dog-food"])
    const resumed = await reconcileProductCategories(partial.service as never, logger, { dryRun: false })
    expect(resumed.created).toBe(dogAndCatCategorySeedNodes.length - 2)
    expect(partial.categories.filter(({ handle }) => handle === "dog")).toHaveLength(1)
    expect(partial.categories.filter(({ handle }) => handle === "dog-food")).toHaveLength(1)
  })
})

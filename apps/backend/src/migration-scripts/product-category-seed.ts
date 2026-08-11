import type { MedusaContainer } from "@medusajs/framework";
import type {
  IProductModuleService,
  ProductCategoryDTO,
} from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

type CategorySeedNode = {
  name: string;
  handle: string;
  children?: CategorySeedNode[];
};

type FlattenedCategorySeedNode = CategorySeedNode & {
  parentHandle: string | null;
  rank: number;
  depth: number;
};

const productCategoryHierarchy: CategorySeedNode[] = [
  {
    name: "سگ", handle: "dog", children: [
      { name: "غذای سگ", handle: "dog-food", children: [
        { name: "غذای خشک سگ", handle: "dog-dry-food" }, { name: "سوپ و کنسرو سگ", handle: "dog-wet-food" }, { name: "غذای درمانی سگ", handle: "dog-veterinary-food" },
      ]},
      { name: "تشویقی و مکمل غذایی سگ", handle: "dog-treats-and-supplements", children: [
        { name: "جویدنی های نرم سگ", handle: "dog-soft-chews" }, { name: "مکمل غذایی سگ و ویتامین سگ", handle: "dog-supplements-and-vitamins" }, { name: "بیسکویت سگ", handle: "dog-biscuits" }, { name: "استخوان و جویدنی های سخت", handle: "dog-bones-and-hard-chews" },
      ]},
      { name: "وسایل حمل و سفر سگ", handle: "dog-travel-and-carriers", children: [
        { name: "ساک حمل سگ", handle: "dog-carrier-bags" }, { name: "باکس سگ", handle: "dog-crates" },
      ]},
      { name: "اسباب بازی سگ", handle: "dog-toys", children: [
        { name: "عروسک بازی سگ", handle: "dog-plush-toys" }, { name: "اسباب بازی دندانی سگ", handle: "dog-dental-toys" }, { name: "توپ اسباب بازی سگ", handle: "dog-balls" }, { name: "اسباب بازی طناب سگ", handle: "dog-rope-toys" },
      ]},
      { name: "قلاده سگ و لوازم جانبی", handle: "dog-collars-and-accessories" },
      { name: "لوازم آموزش و کنترل رفتار سگ", handle: "dog-training-and-behavior", children: [
        { name: "لوازم آموزش ادرار سگ", handle: "dog-toilet-training" }, { name: "وسایل آموزشی سگ", handle: "dog-training-tools" }, { name: "اسپری باز دارنده سگ", handle: "dog-repellent-sprays" },
      ]},
      { name: "وسایل بهداشتی سگ", handle: "dog-grooming-and-hygiene", children: [
        { name: "شامپو سگ و لوسیون سگ", handle: "dog-shampoo-and-lotion" }, { name: "شانه، برس و گره باز کن سگ", handle: "dog-combs-brushes-and-detanglers" }, { name: "تمیز کننده و ضد عفونی کننده سگ", handle: "dog-cleaners-and-disinfectants" }, { name: "لوازم بهداشت دهان و دندان سگ", handle: "dog-oral-and-dental-care" }, { name: "لوازم مراقبتی چشم و گوش سگ", handle: "dog-eye-and-ear-care" }, { name: "پوشک سگ و پد بهداشتی سگ", handle: "dog-diapers-and-hygiene-pads" }, { name: "موگیر و پرزگیر سگ", handle: "dog-hair-and-lint-removers" }, { name: "ناخن گیر سگ و قیچی سگ", handle: "dog-nail-clippers-and-scissors" }, { name: "دستمال مرطوب سگ", handle: "dog-wet-wipes" }, { name: "لوسیون و مرطوب کننده", handle: "dog-lotions-and-moisturizers" },
      ]},
      { name: "پوشاک و لباس سگ", handle: "dog-clothing" },
      { name: "ضد کک و کنه سگ", handle: "dog-flea-and-tick-control", children: [
        { name: "پودر و قطره ضد کک و کنه سگ", handle: "dog-flea-and-tick-powders-and-drops" }, { name: "شامپوهای ضد کک و کنه سگ", handle: "dog-flea-and-tick-shampoos" }, { name: "قلاده ضد کک و کنه سگ", handle: "dog-flea-and-tick-collars" }, { name: "اسپری ضد کک و کنه سگ", handle: "dog-flea-and-tick-sprays" },
      ]},
      { name: "ظروف و لوازم جانبی سگ", handle: "dog-bowls-and-accessories", children: [{ name: "ظرف آب و غذای سگ", handle: "dog-food-and-water-bowls" }]},
      { name: "جای خواب ، خانه ، پارک و لوازم جانبی", handle: "dog-beds-houses-and-playpens", children: [{ name: "جای خواب سگ", handle: "dog-beds" }]},
    ],
  },
  {
    name: "گربه", handle: "cat", children: [
      { name: "غذای گربه", handle: "cat-food", children: [{ name: "غذای خشک گربه", handle: "cat-dry-food" }, { name: "سوپ و کنسرو گربه", handle: "cat-wet-food" }, { name: "غذای درمانی گربه", handle: "cat-veterinary-food" }]},
      { name: "تشویقی گربه و مکمل غذایی", handle: "cat-treats-and-supplements", children: [{ name: "کت نیپ و علف گربه", handle: "cat-catnip-and-grass" }, { name: "کرانچی و بیسکویت گربه", handle: "cat-crunchy-treats-and-biscuits" }, { name: "مکمل و ویتامین های گربه", handle: "cat-supplements-and-vitamins" }, { name: "تشويقى نرم گربه", handle: "cat-soft-treats" }, { name: "مالت گربه", handle: "cat-malt" }]},
      { name: "لوازم دستشویی گربه", handle: "cat-litter-and-toilet", children: [{ name: "توالت و ظرف خاک گربه", handle: "cat-litter-boxes" }, { name: "بیلچه خاک گربه", handle: "cat-litter-scoops" }, { name: "خاک گربه", handle: "cat-litter" }]},
      { name: "لوازم بهداشتی گربه", handle: "cat-grooming-and-hygiene", children: [{ name: "پرزگیر گربه", handle: "cat-lint-removers" }, { name: "لوازم مراقبت از چشم و گوش گربه", handle: "cat-eye-and-ear-care" }, { name: "دستمال مرطوب گربه", handle: "cat-wet-wipes" }, { name: "شامپو گربه و لوسیون گربه", handle: "cat-shampoo-and-lotion" }, { name: "عطر و خوشبوکننده گربه", handle: "cat-perfume-and-deodorizer" }, { name: "شانه، برس و گره بازکن گربه", handle: "cat-combs-brushes-and-detanglers" }, { name: "ناخن گیر گربه و قیچی گربه", handle: "cat-nail-clippers-and-scissors" }, { name: "تمیز کننده و ضد عفونی کننده گربه", handle: "cat-cleaners-and-disinfectants" }, { name: "آموزش و کنترل رفتار گربه", handle: "cat-training-and-behavior" }, { name: "بهداشت دهان و دندان گربه", handle: "cat-oral-and-dental-care" }]},
      { name: "وسایل حمل و سفر گربه", handle: "cat-travel-and-carriers", children: [{ name: "باکس گربه", handle: "cat-crates" }, { name: "ساک حمل گربه", handle: "cat-carrier-bags" }]},
      { name: "درخت گربه و اسکرچر", handle: "cat-trees-and-scratchers", children: [{ name: "اسکرچر گربه", handle: "cat-scratchers" }, { name: "درخت گربه", handle: "cat-trees" }]},
      { name: "ضد کک و کنه گربه", handle: "cat-flea-and-tick-control", children: [{ name: "پودر و قطره ضد کک و کنه گربه", handle: "cat-flea-and-tick-powders-and-drops" }, { name: "شامپوهای ضد کک و کنه گربه", handle: "cat-flea-and-tick-shampoos" }, { name: "اسپری ضد کک و کنه گربه", handle: "cat-flea-and-tick-sprays" }, { name: "قلاده ضد کک و کنه", handle: "cat-flea-and-tick-collars" }]},
      { name: "ظروف و لوازم جانبی گربه", handle: "cat-bowls-and-accessories", children: [{ name: "ظرف آب و غذای گربه", handle: "cat-food-and-water-bowls" }]},
      { name: "اسباب بازی گربه", handle: "cat-toys", children: [{ name: "اسباب بازی سرگرمی و فکری گربه", handle: "cat-interactive-and-puzzle-toys" }, { name: "اسباب بازی میله بازی گربه", handle: "cat-wand-toys" }, { name: "اسباب بازی موش گربه", handle: "cat-mouse-toys" }, { name: "اسباب بازی توپ گربه", handle: "cat-ball-toys" }, { name: "اسباب بازی لیزر گربه", handle: "cat-laser-toys" }, { name: "اسباب بازی تونل گربه", handle: "cat-tunnel-toys" }]},
      { name: "قلاده گربه و لوازم جانبی", handle: "cat-collars-and-accessories", children: [{ name: "زنگوله و پلاک گربه", handle: "cat-bells-and-tags" }, { name: "قلاده گربه", handle: "cat-collars" }]},
      { name: "جای خواب گربه", handle: "cat-beds", children: [{ name: "جای خواب مسقف گربه", handle: "cat-covered-beds" }, { name: "کوسن و مبل گربه", handle: "cat-cushions-and-sofas" }, { name: "تشک گربه", handle: "cat-mats" }]},
      { name: "بچه گربه", handle: "kitten" },
    ],
  },
];

const flattenHierarchy = (
  nodes: CategorySeedNode[],
  parentHandle: string | null = null,
  depth = 0,
): FlattenedCategorySeedNode[] => nodes.flatMap((node, rank) => [
  { ...node, parentHandle, rank, depth },
  ...flattenHierarchy(node.children ?? [], node.handle, depth + 1),
]);

const categoryFields = [
  "id", "name", "handle", "parent_category_id", "is_active", "is_internal", "rank",
] as const;

export const dogAndCatCategorySeedNodes = flattenHierarchy(productCategoryHierarchy);

export type CategoryReconciliationPlan = {
  expected: number;
  existing: number;
  missing: FlattenedCategorySeedNode[];
  inactive: ProductCategoryDTO[];
  visibilityInternal: ProductCategoryDTO[];
  statusConflicts: ProductCategoryDTO[];
  hierarchyConflicts: Array<{ category: ProductCategoryDTO; expectedParentHandle: string | null; actualParentHandle: string | null }>;
  extras: ProductCategoryDTO[];
};

type ProductCategoryService = Pick<IProductModuleService, "listProductCategories" | "createProductCategories">;
type SeedLogger = { info(message: string): void };

const assertCanonicalTaxonomy = (): void => {
  const handles = dogAndCatCategorySeedNodes.map(({ handle }) => handle);
  if (new Set(handles).size !== handles.length) {
    throw new Error("Product category seed definition contains duplicate handles.");
  }
};

const listAllCategories = async (service: ProductCategoryService): Promise<ProductCategoryDTO[]> => {
  const categories: ProductCategoryDTO[] = [];
  const take = 100;
  for (let skip = 0; ; skip += take) {
    const page = await service.listProductCategories({}, { select: [...categoryFields], skip, take, order: { handle: "ASC" } });
    categories.push(...page);
    if (page.length < take) return categories;
  }
};

const findCategoryByHandle = async (service: ProductCategoryService, handle: string): Promise<ProductCategoryDTO | undefined> => {
  const matches = await service.listProductCategories({ handle }, { select: [...categoryFields], take: 2 });
  if (matches.length > 1) throw new Error(`Product category reconciliation found duplicate handle "${handle}".`);
  return matches[0];
};

export const planProductCategoryReconciliation = async (service: ProductCategoryService): Promise<CategoryReconciliationPlan> => {
  assertCanonicalTaxonomy();
  const existingCategories = await listAllCategories(service);
  const categoriesByHandle = new Map(existingCategories.map((category) => [category.handle, category]));
  const categoriesById = new Map(existingCategories.map((category) => [category.id, category]));
  if (categoriesByHandle.size !== existingCategories.length) {
    throw new Error("Product category reconciliation found duplicate category handles.");
  }
  const expectedHandles = new Set(dogAndCatCategorySeedNodes.map(({ handle }) => handle));
  const plan: CategoryReconciliationPlan = { expected: expectedHandles.size, existing: existingCategories.length, missing: [], inactive: [], visibilityInternal: [], statusConflicts: [], hierarchyConflicts: [], extras: [] };

  for (const node of dogAndCatCategorySeedNodes) {
    const category = categoriesByHandle.get(node.handle);
    if (!category) {
      plan.missing.push(node);
      continue;
    }
    const actualParentHandle = category.parent_category_id ? categoriesById.get(category.parent_category_id)?.handle ?? `missing (${category.parent_category_id})` : null;
    if (actualParentHandle !== node.parentHandle) {
      plan.hierarchyConflicts.push({ category, expectedParentHandle: node.parentHandle, actualParentHandle });
    }
    if (!category.is_active) plan.inactive.push(category);
    // Medusa v2 ProductCategory has no publication field. `is_internal` is its
    // visibility-related state and is therefore reported, not treated as missing.
    if (category.is_internal) plan.visibilityInternal.push(category);
    if (!category.is_active || category.is_internal) plan.statusConflicts.push(category);
  }
  plan.extras = existingCategories.filter(({ handle }) => !expectedHandles.has(handle));
  return plan;
};

const formatPath = (node: FlattenedCategorySeedNode): string => {
  const nodes = new Map(dogAndCatCategorySeedNodes.map((candidate) => [candidate.handle, candidate]));
  const path = [node.handle];
  for (let parent = node.parentHandle; parent; parent = nodes.get(parent)?.parentHandle ?? null) path.unshift(parent);
  return path.join(" > ");
};

const reportPlan = (logger: SeedLogger, plan: CategoryReconciliationPlan, created: number, dryRun: boolean): void => {
  logger.info("CATEGORY RECONCILIATION\n=======================");
  logger.info(`Expected: ${plan.expected}\nExisting: ${plan.existing}\nMissing: ${plan.missing.length}\nInactive: ${plan.inactive.length}\nPublication: unsupported by Medusa ProductCategory\nVisibility/internal: ${plan.visibilityInternal.length}\nHierarchy conflicts: ${plan.hierarchyConflicts.length}\nExtra/unmanaged: ${plan.extras.length}`);
  if (plan.missing.length) logger.info(`\nMISSING — ${dryRun ? "WOULD CREATE" : "CREATED OR ALREADY EXISTS"}\n======================\n\n${plan.missing.map(formatPath).join("\n")}`);
  if (plan.statusConflicts.length) logger.info(`\nEXISTING STATUS ISSUES\n======================\n\n${plan.statusConflicts.map((category) => `${category.handle}\nStatus: ${!category.is_active ? "inactive" : "active"}${category.is_internal ? "; internal" : ""}`).join("\n\n")}`);
  if (plan.hierarchyConflicts.length) logger.info(`\nHIERARCHY CONFLICTS\n===================\n\n${plan.hierarchyConflicts.map(({ category, expectedParentHandle, actualParentHandle }) => `${category.handle}\nExpected parent: ${expectedParentHandle ?? "root"}\nCurrent parent: ${actualParentHandle ?? "root"}`).join("\n\n")}`);
  if (plan.extras.length) logger.info(`\nEXTRA / UNMANAGED\n=================\n\n${plan.extras.map(({ handle }) => handle).join("\n")}`);
  logger.info(`\nWOULD MODIFY\n============\n\nNONE\n\nWOULD DELETE\n============\n\nNONE\n\nPRODUCTS MODIFIED\n=================\n\nNO\n\nCreated: ${created}`);
};

const isUniqueHandleConflict = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
  return code === "23505" || (/unique|duplicate/i.test(message) && /handle|product_category/i.test(message));
};

export const reconcileProductCategories = async (service: ProductCategoryService, logger: SeedLogger, options: { dryRun?: boolean } = {}): Promise<{ created: number; plan: CategoryReconciliationPlan }> => {
  const dryRun = options.dryRun ?? false;
  const plan = await planProductCategoryReconciliation(service);
  if (dryRun) {
    reportPlan(logger, plan, 0, true);
    return { created: 0, plan };
  }

  let created = 0;
  for (const node of plan.missing) {
    const existing = await findCategoryByHandle(service, node.handle);
    if (existing) continue;
    let parentId: string | null = null;
    if (node.parentHandle) {
      const parent = await findCategoryByHandle(service, node.parentHandle);
      if (!parent) throw new Error(`Cannot create category "${node.handle}": expected parent "${node.parentHandle}" is missing.`);
      parentId = parent.id;
    }
    try {
      const result = await service.createProductCategories([{ name: node.name, handle: node.handle, is_active: true, is_internal: false, rank: node.rank, parent_category_id: parentId }]);
      if (!result[0]) throw new Error(`Product category service did not return created category "${node.handle}".`);
      created += 1;
    } catch (error) {
      if (!isUniqueHandleConflict(error) || !(await findCategoryByHandle(service, node.handle))) throw error;
    }
  }
  reportPlan(logger, plan, created, false);
  return { created, plan };
};

export const seedDogAndCatProductCategories = async (container: MedusaContainer): Promise<{ created: number; reusedOrUpdated: number }> => {
  const logger = container.resolve<SeedLogger>(ContainerRegistrationKeys.LOGGER);
  const service = container.resolve<IProductModuleService>(Modules.PRODUCT);
  const result = await reconcileProductCategories(service, logger, { dryRun: false });
  return { created: result.created, reusedOrUpdated: 0 };
};

export default async function seedDogAndCatProductCategoriesCommand({
  container,
}: {
  container: MedusaContainer;
}): Promise<void> {
  const logger = container.resolve<SeedLogger>(ContainerRegistrationKeys.LOGGER);
  const service = container.resolve<IProductModuleService>(Modules.PRODUCT);
  const dryRun = process.env.CATEGORY_RECONCILIATION_DRY_RUN === "true";
  await reconcileProductCategories(service, logger, { dryRun });
}

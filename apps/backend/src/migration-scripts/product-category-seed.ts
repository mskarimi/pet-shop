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

const validateHierarchy = (
  categories: ProductCategoryDTO[],
  expectedNodes: FlattenedCategorySeedNode[],
): void => {
  const categoriesByHandle = new Map(categories.map((category) => [category.handle, category]));
  const expectedHandles = new Set(expectedNodes.map((node) => node.handle));

  if (categoriesByHandle.size !== categories.length) {
    throw new Error("Product category seed validation failed: duplicate category handles were discovered.");
  }

  for (const node of expectedNodes) {
    const category = categoriesByHandle.get(node.handle);
    const expectedParent = node.parentHandle ?? "root";
    const actualParent = !category
      ? "missing"
      : category.parent_category_id
        ? categories.find((candidate) => candidate.id === category.parent_category_id)?.handle ?? `missing (${category.parent_category_id})`
        : "root";

    if (!category || category.name !== node.name || actualParent !== expectedParent) {
      throw new Error(
        `Product category seed validation failed for "${node.handle}": expected parent "${expectedParent}", actual parent "${actualParent}".`,
      );
    }

    if (!category.is_active || category.is_internal || category.rank !== node.rank) {
      throw new Error(
        `Product category seed validation failed for "${node.handle}": expected parent "${expectedParent}", actual parent "${actualParent}"; category properties are not synchronized.`,
      );
    }
  }

  const seededRoots = expectedNodes.filter((node) => node.parentHandle === null);
  if (seededRoots.length !== 2 || !seededRoots.every((node) => ["dog", "cat"].includes(node.handle))) {
    throw new Error("Product category seed validation failed: expected exactly the dog and cat seeded roots.");
  }

  if (expectedHandles.size !== expectedNodes.length) {
    throw new Error("Product category seed definition contains duplicate handles.");
  }
};

export const seedDogAndCatProductCategories = async (
  container: MedusaContainer,
): Promise<{ created: number; reusedOrUpdated: number }> => {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const productModuleService = container.resolve<IProductModuleService>(Modules.PRODUCT);
  const expectedHandles = dogAndCatCategorySeedNodes.map((node) => node.handle);
  const existingCategories = await productModuleService.listProductCategories({}, { select: [...categoryFields] });
  const categoriesByHandle = new Map(existingCategories.map((category) => [category.handle, category]));
  let created = 0;
  let reusedOrUpdated = 0;

  logger.info(`Product category seed discovered ${existingCategories.length} categories.`);

  for (let depth = 0; depth <= Math.max(...dogAndCatCategorySeedNodes.map((node) => node.depth)); depth += 1) {
    const level = dogAndCatCategorySeedNodes.filter((node) => node.depth === depth);
    const missing = level.filter((node) => !categoriesByHandle.has(node.handle));

    if (missing.length) {
      const createdCategories = await productModuleService.createProductCategories(
        missing.map((node) => ({
          name: node.name,
          handle: node.handle,
          is_active: true,
          is_internal: false,
          rank: node.rank,
          parent_category_id: node.parentHandle ? categoriesByHandle.get(node.parentHandle)?.id : null,
        })),
      );

      created += createdCategories.length;
      createdCategories.forEach((category) => categoriesByHandle.set(category.handle, category));
    }

    const existingAtLevel = level.filter((node) => !missing.includes(node));
    if (existingAtLevel.length) {
      const updatedCategories = await productModuleService.upsertProductCategories(
        existingAtLevel.map((node) => ({
          id: categoriesByHandle.get(node.handle)!.id,
          name: node.name,
          handle: node.handle,
          is_active: true,
          is_internal: false,
          rank: node.rank,
          parent_category_id: node.parentHandle ? categoriesByHandle.get(node.parentHandle)?.id : null,
        })),
      );

      reusedOrUpdated += updatedCategories.length;
      updatedCategories.forEach((category) => categoriesByHandle.set(category.handle, category));
    }
  }

  const categoriesAfterSeed = await productModuleService.listProductCategories({}, { select: [...categoryFields] });
  const seededCategories = categoriesAfterSeed.filter((category) => expectedHandles.includes(category.handle));
  validateHierarchy(categoriesAfterSeed, dogAndCatCategorySeedNodes);

  if (seededCategories.length !== dogAndCatCategorySeedNodes.length) {
    throw new Error(`Product category seed validation failed: expected ${dogAndCatCategorySeedNodes.length} categories, found ${seededCategories.length}.`);
  }

  logger.info(`Product category seed created ${created} categories and reused or updated ${reusedOrUpdated} categories.`);
  logger.info("Finished seeding dog and cat product categories.");

  return { created, reusedOrUpdated };
};

export default async function seedDogAndCatProductCategoriesCommand({
  container,
}: {
  container: MedusaContainer;
}): Promise<void> {
  await seedDogAndCatProductCategories(container);
}

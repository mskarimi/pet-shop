import type { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import { LOCATION_MODULE } from ".";
import { iranLocations } from "./data/iran-locations";
import LocationService from "./service";
import type { LocationCityDTO, LocationProvinceDTO } from "./types";

export const seedIranLocations = async (
  container: MedusaContainer,
): Promise<void> => {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const locationService = container.resolve<LocationService>(LOCATION_MODULE);

  logger.info("Seeding Iran location data...");

  for (const provinceInput of iranLocations) {
    const existingProvince = (
      (await locationService.listProvinces(
        { code: provinceInput.code },
        { take: 1, select: ["id", "code", "name", "is_active"] },
      )) as LocationProvinceDTO[]
    )[0];

    const province =
      existingProvince ??
      ((await locationService.createProvinces({
        code: provinceInput.code,
        name: provinceInput.name,
        is_active: provinceInput.is_active ?? true,
      })) as LocationProvinceDTO);

    if (existingProvince) {
      await locationService.updateProvinces({
        id: province.id,
        name: provinceInput.name,
        is_active: provinceInput.is_active ?? true,
      });
    }

    for (const cityInput of provinceInput.cities) {
      const existingCity = (
        (await locationService.listCities(
          { province: { id: province.id }, code: cityInput.code },
          {
            take: 1,
            select: ["id", "code", "name", "is_active", "province_id"],
          },
        )) as LocationCityDTO[]
      )[0];

      if (existingCity) {
        await locationService.updateCities({
          id: existingCity.id,
          name: cityInput.name,
          is_active: cityInput.is_active ?? true,
        });
        continue;
      }

      await locationService.createCities({
        code: cityInput.code,
        name: cityInput.name,
        is_active: cityInput.is_active ?? true,
        province_id: province.id,
      });
    }
  }

  logger.info("Finished seeding Iran location data.");
};

export default async function seed_locations({
  container,
}: {
  container: MedusaContainer;
}): Promise<void> {
  await seedIranLocations(container);
}

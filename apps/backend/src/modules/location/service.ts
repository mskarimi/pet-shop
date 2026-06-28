import { MedusaService } from "@medusajs/framework/utils"

import City from "./models/city"
import Province from "./models/province"
import { LocationError } from "./errors"
import type {
  LocationCityDTO,
  LocationProvinceDTO,
  StoreLocationCity,
  StoreLocationProvince,
  StoreLocationValidation,
} from "./types"

const orderByName = { name: "ASC" as const }

class LocationService extends MedusaService({ Province, City }) {
  async listActiveProvinces(): Promise<StoreLocationProvince[]> {
    const provinces = await this.listProvinces(
      { is_active: true },
      { order: orderByName, select: ["id", "code", "name", "is_active"] },
    ) as LocationProvinceDTO[]

    return provinces.map(this.toStoreProvince)
  }

  async listAllProvinces(): Promise<LocationProvinceDTO[]> {
    return await this.listProvinces(
      {},
      { order: orderByName, select: ["id", "code", "name", "is_active"] },
    ) as LocationProvinceDTO[]
  }

  async listActiveCitiesByProvinceCode(provinceCode: string): Promise<StoreLocationCity[]> {
    const province = await this.getActiveProvinceByCode(provinceCode)
    const cities = await this.listCities(
      { province: { id: province.id }, is_active: true },
      { order: orderByName, select: ["id", "code", "name", "is_active", "province_id"] },
    ) as LocationCityDTO[]

    return cities.map((city) => this.toStoreCity(city, province.code))
  }

  async listAllCitiesByProvinceCode(provinceCode: string): Promise<LocationCityDTO[]> {
    const province = await this.getProvinceByCode(provinceCode)

    if (!province) {
      throw new LocationError("LOCATION_PROVINCE_INVALID")
    }

    return await this.listCities(
      { province: { id: province.id } },
      { order: orderByName, select: ["id", "code", "name", "is_active", "province_id"] },
    ) as LocationCityDTO[]
  }

  async validateProvinceCityPair(provinceCode: string, cityCode: string): Promise<StoreLocationValidation> {
    const province = await this.getProvinceByCode(provinceCode)

    if (!province) {
      throw new LocationError("LOCATION_PROVINCE_INVALID")
    }

    if (!province.is_active) {
      throw new LocationError("LOCATION_INACTIVE")
    }

    const cities = await this.listCities(
      { code: cityCode },
      { select: ["id", "code", "name", "is_active", "province_id"], relations: ["province"] },
    ) as LocationCityDTO[]
    const city = cities[0]

    if (!city) {
      throw new LocationError("LOCATION_CITY_INVALID")
    }

    if (!city.is_active) {
      throw new LocationError("LOCATION_INACTIVE")
    }

    if (city.province?.id !== province.id && city.province_id !== province.id) {
      throw new LocationError("LOCATION_CITY_PROVINCE_MISMATCH")
    }

    return {
      valid: true,
      province: this.toStoreProvince(province),
      city: this.toStoreCity(city, province.code),
    }
  }

  private async getActiveProvinceByCode(provinceCode: string): Promise<LocationProvinceDTO> {
    const province = await this.getProvinceByCode(provinceCode)

    if (!province) {
      throw new LocationError("LOCATION_PROVINCE_INVALID")
    }

    if (!province.is_active) {
      throw new LocationError("LOCATION_INACTIVE")
    }

    return province
  }

  private async getProvinceByCode(provinceCode: string): Promise<LocationProvinceDTO | null> {
    const provinces = await this.listProvinces(
      { code: provinceCode },
      { take: 1, select: ["id", "code", "name", "is_active"] },
    ) as LocationProvinceDTO[]

    return provinces[0] ?? null
  }

  private toStoreProvince(province: LocationProvinceDTO): StoreLocationProvince {
    return {
      code: province.code,
      name: province.name,
    }
  }

  private toStoreCity(city: LocationCityDTO, provinceCode: string): StoreLocationCity {
    return {
      code: city.code,
      name: city.name,
      province_code: provinceCode,
    }
  }
}

export default LocationService

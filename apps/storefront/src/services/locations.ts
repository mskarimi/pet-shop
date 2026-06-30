import { apiGet, ApiRequestOptions } from "@lib/api"

export type LocationProvince = {
  code: string
  name: string
}

export type LocationCity = {
  code: string
  name: string
  province_code: string
}

export type LocationProvincesResponse = {
  provinces: LocationProvince[]
}

export type LocationCitiesResponse = {
  cities: LocationCity[]
}

export const locationService = {
  listProvinces: (config?: ApiRequestOptions) =>
    apiGet<LocationProvincesResponse>("/store/locations/provinces", config),
  listCities: (provinceCode: string, config?: ApiRequestOptions) =>
    apiGet<LocationCitiesResponse>(
      `/store/locations/provinces/${provinceCode}/cities`,
      config,
    ),
}

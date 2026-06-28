export type LocationProvinceDTO = {
  id: string
  code: string
  name: string
  is_active: boolean
}

export type LocationCityDTO = {
  id: string
  code: string
  name: string
  is_active: boolean
  province_id?: string
  province?: LocationProvinceDTO
}

export type StoreLocationProvince = {
  code: string
  name: string
}

export type StoreLocationCity = {
  code: string
  name: string
  province_code: string
}

export type StoreLocationValidation = {
  valid: true
  province: StoreLocationProvince
  city: StoreLocationCity
}

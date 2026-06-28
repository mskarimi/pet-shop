import { Module } from "@medusajs/framework/utils"

import LocationService from "./service"

export const LOCATION_MODULE = "location"

export default Module(LOCATION_MODULE, {
  service: LocationService,
})

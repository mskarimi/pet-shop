import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { LOCATION_MODULE } from "../../../../modules/location"
import {
  createLocationErrorResponse,
  LocationError,
} from "../../../../modules/location/errors"
import LocationService from "../../../../modules/location/service"

const getQueryValue = (value: unknown): string => typeof value === "string" ? value : ""

const logUnexpectedLocationError = (req: MedusaRequest, error: unknown): void => {
  try {
    const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    logger.error(error instanceof Error ? error.message : "Unexpected location validation error")
  } catch {
    // Logger is best-effort in Store API route error handling.
  }
}

const sendLocationErrorResponse = (res: MedusaResponse, error: LocationError): void => {
  res.status(error.statusCode).json(createLocationErrorResponse(error))
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const provinceCode = getQueryValue(req.query?.province_code)
    const cityCode = getQueryValue(req.query?.city_code)

    if (!provinceCode) {
      throw new LocationError("LOCATION_PROVINCE_INVALID")
    }

    if (!cityCode) {
      throw new LocationError("LOCATION_CITY_INVALID")
    }

    const locationService = req.scope.resolve<LocationService>(LOCATION_MODULE)
    const result = await locationService.validateProvinceCityPair(provinceCode, cityCode)

    res.status(200).json(result)
  } catch (error) {
    if (error instanceof LocationError) {
      sendLocationErrorResponse(res, error)
      return
    }

    logUnexpectedLocationError(req, error)
    sendLocationErrorResponse(res, new LocationError("LOCATION_INTERNAL_ERROR"))
  }
}

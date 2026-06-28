import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { LOCATION_MODULE } from "../../../../modules/location"
import {
  createLocationErrorResponse,
  LocationError,
} from "../../../../modules/location/errors"
import LocationService from "../../../../modules/location/service"

const logUnexpectedLocationError = (req: MedusaRequest, error: unknown): void => {
  try {
    const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    logger.error(error instanceof Error ? error.message : "Unexpected location error")
  } catch {
    // Logger is best-effort in Store API route error handling.
  }
}

const sendLocationErrorResponse = (res: MedusaResponse, error: LocationError): void => {
  res.status(error.statusCode).json(createLocationErrorResponse(error))
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const locationService = req.scope.resolve<LocationService>(LOCATION_MODULE)
    const provinces = await locationService.listActiveProvinces()

    res.status(200).json({ provinces })
  } catch (error) {
    if (error instanceof LocationError) {
      sendLocationErrorResponse(res, error)
      return
    }

    logUnexpectedLocationError(req, error)
    sendLocationErrorResponse(res, new LocationError("LOCATION_INTERNAL_ERROR"))
  }
}

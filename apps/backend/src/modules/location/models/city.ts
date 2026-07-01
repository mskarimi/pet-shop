import { model } from "@medusajs/framework/utils"

import Province from "./province"

const City = model.define("location_city", {
  id: model.id({ prefix: "city" }).primaryKey(),
  code: model.text(),
  name: model.text(),
  is_active: model.boolean().default(true),
  province: model.belongsTo(() => Province, {
    mappedBy: "cities",
    foreignKeyName: "province_id",
  }),
})

export default City

import { model } from "@medusajs/framework/utils"

import City from "./city"

const Province = model.define("province", {
  id: model.id({ prefix: "prov" }).primaryKey(),
  code: model.text().unique(),
  name: model.text(),
  is_active: model.boolean().default(true),
  cities: model.hasMany(() => City),
})

export default Province

import { model } from "@medusajs/framework/utils"

import City from "./city"

const Province = model.define("location_province", {
  id: model.id({ prefix: "prov" }).primaryKey(),
  code: model.text().unique(),
  name: model.text(),
  is_active: model.boolean().default(true),
  cities: model.hasMany(() => City, {
    mappedBy: "province",
  }),
})

export default Province

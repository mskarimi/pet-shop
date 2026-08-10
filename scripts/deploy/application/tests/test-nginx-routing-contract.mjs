import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

const root = new URL("../../../..", import.meta.url)
const read = (path) =>
  readFile(new URL(path, root), "utf8")

const serviceRoutes = [
  ["/api/commerce/store", "http://backend_upstream/store"],
  ["/api/content/articles", "http://cms_upstream/api/articles"],
  ["/api/content/categories", "http://cms_upstream/api/categories"],
]

const mediaRoutes = [
  ["/media/commerce", "${MINIO_MEDUSA_BUCKET}"],
  ["/media/content", "${MINIO_STRAPI_BUCKET}"],
]

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const assertBeforeStorefront = (template, marker) => {
  const location = template.indexOf(marker)
  const storefront = template.search(
    /location \/ \{\s*proxy_pass http:\/\/storefront_upstream/,
  )
  assert.ok(location >= 0, `missing ${marker}`)
  assert.ok(location < storefront, `${marker} must precede Storefront fallback`)
}

for (const path of [
  "docker/nginx/templates/app.conf.template",
  "docker/nginx/templates/production.conf.template",
]) {
  const template = await read(path)

  for (const [publicPath, upstreamPath] of serviceRoutes) {
    assert.match(
      template,
      new RegExp(`location = ${publicPath} \\{ proxy_pass ${upstreamPath};`),
    )
    assert.match(
      template,
      new RegExp(`location \\^~ ${publicPath}/ \\{ proxy_pass ${upstreamPath}/;`),
    )
    assertBeforeStorefront(template, `location = ${publicPath}`)
  }

  for (const [publicPath, bucket] of mediaRoutes) {
    assert.match(
      template,
      new RegExp(
        `location = ${publicPath} \\{\\s*limit_except GET HEAD \\{ deny all; \\}[\\s\\S]*?/${escapeRegExp(bucket)}/;[\\s\\S]*?proxy_set_header Range \\$http_range;[\\s\\S]*?proxy_hide_header Set-Cookie;`,
      ),
    )
    assert.match(
      template,
      new RegExp(
        `location \\^~ ${publicPath}/ \\{\\s*limit_except GET HEAD \\{ deny all; \\}[\\s\\S]*?/${escapeRegExp(bucket)}/;[\\s\\S]*?proxy_set_header Range \\$http_range;[\\s\\S]*?proxy_hide_header Set-Cookie;`,
      ),
    )
    assertBeforeStorefront(template, `location = ${publicPath}`)
  }

  for (const boundary of ["/api/commerce", "/api/content", "/media"]) {
    assert.match(template, new RegExp(`location = ${boundary} \\{ return 404; \\}`))
  }
}

const proxyParams = await read("docker/nginx/proxy_params")
assert.match(proxyParams, /proxy_set_header X-Forwarded-For \$remote_addr;/)

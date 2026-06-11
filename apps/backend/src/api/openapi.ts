import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

type HttpMethod =
  | "get"
  | "post"
  | "put"
  | "patch"
  | "delete"
  | "options"
  | "head";

type OpenApiDocument = {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  externalDocs: { description: string; url: string };
  tags: Array<{
    name: string;
    description: string;
    externalDocs?: { url: string };
  }>;
  paths: Record<string, Partial<Record<HttpMethod, unknown>>>;
  components: {
    securitySchemes: Record<string, unknown>;
  };
  "x-generatedBy": string;
  "x-generationNotes": string[];
};

const nodeRequire = createRequire(__filename);

const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "HEAD",
] as const;
const METHOD_EXPORT_PATTERN =
  /exports\.(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*=|export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s*=/g;

const getMedusaVersion = () => {
  const packageJsonPath = nodeRequire.resolve("@medusajs/medusa/package.json");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
    version?: string;
  };

  return packageJson.version ?? "unknown";
};

const getRouteRoots = () => {
  const medusaPackagePath = nodeRequire.resolve(
    "@medusajs/medusa/package.json",
  );
  const medusaApiPath = path.join(
    path.dirname(medusaPackagePath),
    "dist",
    "api",
  );

  return [
    {
      root: medusaApiPath,
      source: "Medusa core",
      custom: false,
    },
    {
      root: path.join(process.cwd(), "src", "api"),
      source: "Application custom route",
      custom: true,
    },
  ];
};

const toOpenApiPath = (relativeDir: string) => {
  const normalized = relativeDir.split(path.sep).join("/");
  const withLeadingSlash = normalized.startsWith("/")
    ? normalized
    : `/${normalized}`;

  return withLeadingSlash.replace(/\[([^\]]+)\]/g, "{$1}");
};

const getRouteMethods = (routeFilePath: string) => {
  const source = fs.readFileSync(routeFilePath, "utf8");
  const methods = new Set<HttpMethod>();
  let match: RegExpExecArray | null;

  METHOD_EXPORT_PATTERN.lastIndex = 0;

  while ((match = METHOD_EXPORT_PATTERN.exec(source))) {
    const method = (match[1] ||
      match[2] ||
      match[3]) as (typeof HTTP_METHODS)[number];

    methods.add(method.toLowerCase() as HttpMethod);
  }

  return methods;
};

const scanRouteFiles = (root: string) => {
  if (!fs.existsSync(root)) {
    return [] as string[];
  }

  const routeFiles: string[] = [];
  const stack = [root];

  while (stack.length) {
    const current = stack.pop()!;

    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);

      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }

      if (entry.isFile() && /^route\.(js|ts)$/.test(entry.name)) {
        routeFiles.push(fullPath);
      }
    }
  }

  return routeFiles;
};

const createOperation = ({
  apiPath,
  method,
  source,
  custom,
}: {
  apiPath: string;
  method: HttpMethod;
  source: string;
  custom: boolean;
}) => {
  const isAdminRoute = apiPath.startsWith("/admin");
  const tag = isAdminRoute ? "Admin API" : "Store API";

  return {
    tags: [custom ? `${tag} (custom)` : tag],
    summary: `${method.toUpperCase()} ${apiPath}`,
    description: [
      `${source} route discovered from the installed application files.`,
      "This generated local reference lists available route paths and HTTP methods only; consult Medusa's official API reference for full schemas, authentication rules, query parameters, and examples.",
    ].join(" "),
    ...(isAdminRoute
      ? { security: [{ bearerAuth: [] }, { adminApiKey: [] }] }
      : {}),
    responses: {
      "200": {
        description:
          "Successful response. Response schema is not inferred by this local route scanner.",
      },
      default: {
        description:
          "Error response. See the running Medusa backend for details.",
      },
    },
  };
};

export const createOpenApiDocument = (): OpenApiDocument => {
  const medusaVersion = getMedusaVersion();
  const paths: OpenApiDocument["paths"] = {};

  for (const routeRoot of getRouteRoots()) {
    for (const routeFilePath of scanRouteFiles(routeRoot.root)) {
      const relativeDir = path.relative(
        routeRoot.root,
        path.dirname(routeFilePath),
      );
      const apiPath = toOpenApiPath(relativeDir);

      if (!apiPath.startsWith("/store") && !apiPath.startsWith("/admin")) {
        continue;
      }

      const methods = getRouteMethods(routeFilePath);

      if (!methods.size) {
        continue;
      }

      paths[apiPath] ??= {};

      for (const method of methods) {
        paths[apiPath][method] = createOperation({
          apiPath,
          method,
          source: routeRoot.source,
          custom: routeRoot.custom,
        });
      }
    }
  }

  return {
    openapi: "3.0.3",
    info: {
      title: "DTC Starter Medusa API",
      version: medusaVersion,
      description: [
        `Development-only OpenAPI route index generated from installed Medusa ${medusaVersion} route files and this app's src/api routes.`,
        "Medusa publishes official Admin and Store API OpenAPI references online, but this starter does not expose a local Swagger UI endpoint by default.",
      ].join(" "),
    },
    servers: [
      {
        url: "http://localhost:9000",
        description: "Local Medusa backend",
      },
    ],
    externalDocs: {
      description: "Official Medusa API Reference",
      url: "https://docs.medusajs.com/api",
    },
    tags: [
      {
        name: "Store API",
        description: "Core Medusa Store API routes under /store.",
        externalDocs: { url: "https://docs.medusajs.com/api/store" },
      },
      {
        name: "Admin API",
        description: "Core Medusa Admin API routes under /admin.",
        externalDocs: { url: "https://docs.medusajs.com/api/admin" },
      },
      {
        name: "Store API (custom)",
        description: "Application custom Store API routes under src/api/store.",
      },
      {
        name: "Admin API (custom)",
        description: "Application custom Admin API routes under src/api/admin.",
      },
    ],
    paths: Object.fromEntries(
      Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)),
    ),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "Admin bearer token, when required by the route.",
        },
        adminApiKey: {
          type: "apiKey",
          in: "header",
          name: "x-medusa-access-token",
          description:
            "Admin API key, when configured and required by the route.",
        },
        publishableApiKey: {
          type: "apiKey",
          in: "header",
          name: "x-publishable-api-key",
          description:
            "Publishable API key for Store API routes that require one.",
        },
      },
    },
    "x-generatedBy": "apps/backend/src/api/openapi.ts",
    "x-generationNotes": [
      "This document intentionally excludes request/response schemas because Medusa does not expose a local generated OpenAPI document from this project by default.",
      "Route paths and HTTP methods are discovered from @medusajs/medusa/dist/api and apps/backend/src/api route files.",
      "The Swagger UI and JSON endpoint are disabled unless NODE_ENV is development or local.",
    ],
  };
};

import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SWAGGER_URL = process.env.STOREFRONT_OPENAPI_URL ?? "http://localhost:9000/api-docs"
const OUTPUT_FILE = join(__dirname, '..', 'openapidoc.json');

async function fetchOpenApiDoc() {
  try {
    console.log(`Fetching OpenAPI documentation from: ${SWAGGER_URL}`);

    // Check if output directory exists, create if not
    const outputDir = dirname(OUTPUT_FILE);
    if (!existsSync(outputDir)) {
      console.log(`📁 Creating directory: ${outputDir}`);
      mkdirSync(outputDir, { recursive: true });
    }

    // Check if file already exists
    const fileExists = existsSync(OUTPUT_FILE);
    if (fileExists) {
      console.log(`📝 File exists, will be overwritten: ${OUTPUT_FILE}`);
    } else {
      console.log(`📄 Creating new file: ${OUTPUT_FILE}`);
    }

    const response = await fetch(SWAGGER_URL);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();

    // Write to file with pretty formatting
    writeFileSync(OUTPUT_FILE, JSON.stringify(data, null, 2), 'utf-8');

    console.log(`✅ Successfully saved OpenAPI documentation to: ${OUTPUT_FILE}`);
    console.log(`📄 File size: ${JSON.stringify(data).length} bytes`);

  } catch (error) {
    console.error('❌ Error fetching OpenAPI documentation:', error.message);
    process.exit(1);
  }
}

fetchOpenApiDoc();

/**
 * Currency and language params: schema surface and API param mapping.
 * No network. Run: npm run build && node tests/currency.test.mjs
 */
import { TOOL_DEFINITIONS } from "../dist/tools/definitions.js";

let failures = 0;
const check = (name, cond, extra = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    console.log(`FAIL  ${name} ${extra}`);
    failures++;
  }
};

// Operations whose Real-Time API request accepts currency (same set as the Playground forms).
const CURRENCY_TOOLS = ["get_product_detail", "get_product_offers", "search_products", "get_seller_products"];
const def = (name) => TOOL_DEFINITIONS.find((d) => d.name === name);

for (const d of TOOL_DEFINITIONS) {
  const has = "currency" in d.schema.shape;
  if (CURRENCY_TOOLS.includes(d.name)) check(`${d.name} accepts currency`, has);
  else check(`${d.name} has no currency`, !has);
}

const cases = [
  ["get_product_detail", { asin: "B0B17NHMYB", domain: ".de", currency: "eur" }],
  ["get_product_offers", { asin: "B0B17NHMYB", domain: ".de", currency: "eur", language: "de_DE" }],
  ["search_products", { keyword: "wireless mouse", domain: ".co.uk", currency: "gbp" }],
  ["get_seller_products", { seller_id: "A3Q5DEYIEWBJGN", domain: ".co.uk", currency: "gbp" }],
];
for (const [name, input] of cases) {
  const parsed = def(name).schema.parse(input);
  const params = def(name).toApiParams(parsed);
  check(`${name} sends currency`, params.currency === input.currency, JSON.stringify(params));
  if (input.language) check(`${name} sends language`, params.language === input.language, JSON.stringify(params));
  const bare = def(name).toApiParams(def(name).schema.parse({ ...input, currency: undefined, language: undefined }));
  check(`${name} omits currency when absent`, bare.currency === undefined);
}

console.log(failures ? `\n${failures} failure(s)` : "\nAll currency checks passed");
process.exit(failures ? 1 : 0);

/**
 * Protocol-level smoke test: spawns the stdio server, lists tools,
 * calls list_operations (no key needed) and validates the tool surface.
 * Run: node tests/protocol.test.mjs
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
  env: { ...process.env },
});

const client = new Client({ name: "easyparser-test-client", version: "0.1.0" });

let failures = 0;
const check = (name, cond, extra = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    console.log(`FAIL  ${name} ${extra}`);
    failures++;
  }
};

try {
  await client.connect(transport);

  // 1. Tool listing
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  console.log(`\nRegistered tools (${tools.length}): ${names.join(", ")}\n`);

  const expected = [
    "check_credits", "get_bestseller_rank", "get_package_dimensions",
    "get_product_detail", "get_product_offers", "get_sales_history",
    "get_seller_feedback", "get_seller_products", "get_seller_profile", "get_similar_products",
    "list_operations", "lookup_product", "search_products",
  ];
  check("18 tools registered", tools.length === 18, `got ${tools.length}`);
  for (const e of expected) check(`tool present: ${e}`, names.includes(e));

  // 2. Annotations
  const detail = tools.find((t) => t.name === "get_product_detail");
  check("readOnlyHint annotation", detail?.annotations?.readOnlyHint === true);
  check(
    "description mentions cheaper alternatives",
    detail?.description?.includes("get_product_offers") === true,
  );

  // 3. list_operations without API key
  const catResult = await client.callTool({ name: "list_operations", arguments: {} });
  const catalog = JSON.parse(catResult.content[0].text);
  check("list_operations returns 11 operations", catalog.operations?.length === 11);
  check("list_operations returns domains", Array.isArray(catalog.supported_domains) && catalog.supported_domains.length === 22);
  check("list_operations not flagged as error", catResult.isError !== true);
  check("list_operations returns structuredContent", catResult.structuredContent?.operations?.length === 11);
  check("all tools declare outputSchema", tools.every((t) => t.outputSchema), tools.filter((t) => !t.outputSchema).map((t) => t.name).join(","));
  check("data tools declare outputSchema", detail?.outputSchema?.properties?.credits_remaining !== undefined);

  // 3b. Prompts and resources
  const { prompts } = await client.listPrompts();
  check("5 prompts registered", prompts.length === 5, `got ${prompts.length}`);
  const prompt = await client.getPrompt({ name: "analyze_competitor_product", arguments: { asin: "B0CJB6V2L5" } });
  check("prompt renders with asin", /B0CJB6V2L5/.test(prompt.messages[0].content.text));
  const { resources } = await client.listResources();
  check("3 resources registered", resources.length === 3, `got ${resources.length}`);
  const markets = await client.readResource({ uri: "easyparser://marketplaces" });
  check("marketplaces resource lists 22 domains", JSON.parse(markets.contents[0].text).count === 22);

  // 4. Mutex validation (asin + url together must fail gracefully)
  const mutexResult = await client.callTool({
    name: "get_product_detail",
    arguments: { asin: "B0CJB6V2L5", url: "https://www.amazon.com/dp/B0CJB6V2L5", domain: ".com" },
  });
  check(
    "mutex violation returns guidance",
    mutexResult.isError === true && /either/i.test(mutexResult.content[0].text),
  );

  // 5. Missing key guidance (only when no key in env)
  if (!process.env.EASYPARSER_API_KEY) {
    const noKey = await client.callTool({
      name: "get_bestseller_rank",
      arguments: { asin: "B0F25371FH", domain: ".com" },
    });
    check(
      "missing key returns signup guidance",
      noKey.isError === true && /signup/i.test(noKey.content[0].text),
    );
  } else {
    console.log("SKIP  missing-key test (EASYPARSER_API_KEY is set)");
  }

  // 5b. Page window: pages up to 400, at most 5 pages per request
  const pageCall = (args) =>
    client.callTool({ name: "search_products", arguments: { keyword: "winter jacket", domain: ".com", ...args } });
  const laterWindow = await pageCall({ min_page: 6, max_page: 10 });
  check(
    "page window 6 to 10 passes validation",
    !/max_page|min_page|Input validation/i.test(laterWindow.content[0].text),
    laterWindow.content[0].text,
  );
  const highPage = await pageCall({ min_page: 400 });
  check(
    "min_page 400 alone passes validation",
    !/max_page|min_page|Input validation/i.test(highPage.content[0].text),
    highPage.content[0].text,
  );
  const tooWide = await pageCall({ min_page: 6, max_page: 12 });
  check(
    "window over 5 pages returns guidance",
    tooWide.isError === true && /at most 5 pages/.test(tooWide.content[0].text) && /max_page 10/.test(tooWide.content[0].text),
    tooWide.content[0].text,
  );
  const reversed = await pageCall({ min_page: 5, max_page: 3 });
  check(
    "max_page below min_page returns guidance",
    reversed.isError === true && /greater than or equal to min_page/.test(reversed.content[0].text),
    reversed.content[0].text,
  );
  try {
    const over = await pageCall({ min_page: 401, max_page: 401 });
    check("page above 400 rejected", over.isError === true);
  } catch {
    check("page above 400 rejected", true);
  }

  // 6. Schema validation: bad ASIN rejected
  try {
    const badAsin = await client.callTool({
      name: "get_bestseller_rank",
      arguments: { asin: "not-an-asin", domain: ".com" },
    });
    check("invalid ASIN rejected", badAsin.isError === true);
  } catch {
    check("invalid ASIN rejected", true);
  }
} catch (err) {
  console.error("FATAL", err);
  failures++;
} finally {
  await client.close();
}

console.log(failures === 0 ? "\nALL PROTOCOL TESTS PASSED" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);

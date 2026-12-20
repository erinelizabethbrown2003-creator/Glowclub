// Glow Club calorie helper: looks at a food photo and/or a description and
// suggests a name, a calorie estimate and a friendly tip.
// Deploy: supabase functions deploy food-ai
// Secret:  supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { jsonSchemaOutputFormat } from "npm:@anthropic-ai/sdk@1.23.0/helpers/json-schema";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const schema = {
  type: "object",
  properties: {
    name: { type: "string", description: "Short name of the food" },
    calories: { type: "integer", description: "Calorie estimate for the whole portion shown" },
    healthy: { type: "boolean", description: "True if it's a nourishing everyday choice" },
    tip: { type: "string", description: "One short, upbeat sentence with no judgment" },
  },
  required: ["name", "calories", "healthy", "tip"],
  additionalProperties: false,
} as const;

const MEDIA = new Set(["image/jpeg", "image/png", "image/webp"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "method" }, 405);

  let body: { name?: string; image?: string; mediaType?: string };
  try { body = await req.json(); } catch { return reply({ error: "bad_request" }, 400); }

  const name = String(body.name ?? "").slice(0, 120);
  const image = typeof body.image === "string" && body.image.length < 7_000_000 ? body.image : "";
  const mediaType = MEDIA.has(String(body.mediaType)) ? String(body.mediaType) : "image/jpeg";
  if (!name && !image) return reply({ error: "empty" }, 400);

  const content: Anthropic.ContentBlockParam[] = [];
  if (image) content.push({ type: "image", source: { type: "base64", media_type: mediaType as "image/jpeg", data: image } });
  content.push({
    type: "text",
    text: `You help friends log food in a supportive fitness app. Estimate the food${image ? " in the photo" : ""}` +
      `${name ? ` described as: "${name}"` : ""}. Give a realistic calorie estimate for the whole portion.`,
  });

  try {
    const res = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      output_config: { effort: "low", format: jsonSchemaOutputFormat(schema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return reply({ error: "no_answer" });
    return reply(res.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return reply({ error: "rate_limited" });
    if (e instanceof Anthropic.APIError) { console.error(e.status, e.message); return reply({ error: "api_error" }); }
    console.error(e);
    return reply({ error: "failed" });
  }
});

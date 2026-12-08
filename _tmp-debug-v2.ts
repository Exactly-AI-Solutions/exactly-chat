import "dotenv/config";

const base = process.env.LANGFUSE_BASE_URL!;
const auth = "Basic " + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");

async function main() {
  const from = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const to = new Date().toISOString();
  const res = await fetch(
    `${base}/api/public/v2/observations?type=GENERATION&fromStartTime=${from}&toStartTime=${to}&limit=20`,
    { headers: { Authorization: auth } },
  );
  console.log("status:", res.status);
  const body = await res.json();
  console.log("count:", body.data?.length);
  if (body.data?.length) {
    const first = body.data[0];
    console.log("keys:", Object.keys(first));
    console.log("traceId:", first.traceId, "model:", first.model);
  }
}
main();

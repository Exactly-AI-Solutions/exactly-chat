import "dotenv/config";

const base = process.env.LANGFUSE_BASE_URL!;
const auth = "Basic " + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");

async function main() {
  const from = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const to = new Date().toISOString();
  const res = await fetch(
    `${base}/api/public/v2/observations?type=GENERATION&fromStartTime=${from}&toStartTime=${to}&limit=50`,
    { headers: { Authorization: auth } },
  );
  const body = await res.json();
  const obs = body.data.find((o: any) => o.sessionId === "c34d04fa-a2cc-4889-bef6-1d24e93a9fd3");
  const detailRes = await fetch(`${base}/api/public/observations/${obs.id}`, { headers: { Authorization: auth } });
  const detail = await detailRes.json();
  console.log("detail keys:", Object.keys(detail));
  console.log("typeof input:", typeof detail.input, Array.isArray(detail.input));
  console.log(JSON.stringify(detail.input).slice(0, 3000));
}
main();

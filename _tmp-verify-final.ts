import "dotenv/config";

const base = process.env.LANGFUSE_BASE_URL!;
const auth = "Basic " + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");

const sessions: Record<string, string> = {
  "baseline/high": "c34d04fa-a2cc-4889-bef6-1d24e93a9fd3",
  "baseline/xhigh": "59382beb-0720-4541-b8c4-9fea1862743d",
  "examples/high": "4ebf1578-c7e0-4f26-9e48-b4699b2bd00d",
};

async function main() {
  const from = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const to = new Date().toISOString();
  const res = await fetch(
    `${base}/api/public/v2/observations?type=GENERATION&fromStartTime=${from}&toStartTime=${to}&limit=50`,
    { headers: { Authorization: auth } },
  );
  const body = await res.json();

  for (const [label, sessionId] of Object.entries(sessions)) {
    const obs = body.data.find((o: any) => o.sessionId === sessionId);
    if (!obs) {
      console.log(label, "NOT FOUND");
      continue;
    }
    const detailRes = await fetch(`${base}/api/public/observations/${obs.id}`, { headers: { Authorization: auth } });
    const d = await detailRes.json();
    console.log(
      `${label}: model=${d.model} latency=${d.latency?.toFixed(2)}s promptTokens=${d.promptTokens} completionTokens=${d.completionTokens} cost=$${d.calculatedTotalCost}`,
    );
  }
}
main();

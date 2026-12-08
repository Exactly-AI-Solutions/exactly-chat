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
  const results: Record<string, any> = {};

  for (const [label, sessionId] of Object.entries(sessions)) {
    const obs = body.data.find((o: any) => o.sessionId === sessionId);
    if (!obs) {
      console.log(label, "- NOT FOUND in observation list for session", sessionId);
      continue;
    }
    const detailRes = await fetch(`${base}/api/public/observations/${obs.id}`, { headers: { Authorization: auth } });
    const detail = await detailRes.json();
    const systemMsgs = Array.isArray(detail.input)
      ? detail.input.filter((m: any) => m.role === "system")
      : [];
    results[label] = {
      model: detail.model,
      latency: obs.latency,
      totalPrice: obs.totalPrice,
      systemMsgs: systemMsgs.map((m: any) => m.content as string),
    };
    console.log(`=== ${label} === model=${detail.model} latency=${obs.latency} cost=${obs.totalPrice} numSystemMsgs=${systemMsgs.length}`);
    systemMsgs.forEach((m: any, i: number) => console.log(`  system[${i}] chars:`, (m.content ?? "").length));
  }

  const a = results["baseline/high"];
  const b = results["baseline/xhigh"];
  const c = results["examples/high"];
  if (a && b) {
    console.log("\nbaseline/high vs xhigh: model match:", a.model === b.model, "| stable identical:", a.systemMsgs[0] === b.systemMsgs[0], "| volatile identical:", a.systemMsgs[1] === b.systemMsgs[1]);
  }
  if (a && c) {
    console.log("baseline/high vs examples/high: model match:", a.model === c.model, "| volatile(KB) identical:", a.systemMsgs[1] === c.systemMsgs[1], "| stable identical (expect FALSE):", a.systemMsgs[0] === c.systemMsgs[0]);
  }
}
main();

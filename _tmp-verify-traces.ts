import "dotenv/config";

const base = process.env.LANGFUSE_BASE_URL!;
const auth = "Basic " + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");

async function getTraceBySession(sessionId: string, label: string) {
  const listRes = await fetch(`${base}/api/public/traces?sessionId=${sessionId}&limit=5`, {
    headers: { Authorization: auth },
  });
  const list = await listRes.json();
  if (!list.data?.length) {
    console.log(label, "- NO TRACE FOUND for session", sessionId);
    return null;
  }
  const traceId = list.data[0].id;
  const traceRes = await fetch(`${base}/api/public/traces/${traceId}`, { headers: { Authorization: auth } });
  const trace = await traceRes.json();
  const gen = (trace.observations ?? []).find((o: any) => o.type === "GENERATION");
  const systemMsgs = (gen?.input ?? []).filter((m: any) => m.role === "system");
  console.log("===", label, "===");
  console.log("model:", gen?.model);
  console.log("num system messages:", systemMsgs.length);
  systemMsgs.forEach((m: any, i: number) => console.log(`  system[${i}] chars:`, (m.content ?? "").length));
  return { model: gen?.model, systemMsgs: systemMsgs.map((m: any) => m.content as string) };
}

async function main() {
  const base_ = await getTraceBySession("c34d04fa-a2cc-4889-bef6-1d24e93a9fd3", "baseline/high");
  const xhigh = await getTraceBySession("59382beb-0720-4541-b8c4-9fea1862743d", "baseline/xhigh");
  const ex = await getTraceBySession("4ebf1578-c7e0-4f26-9e48-b4699b2bd00d", "examples/high");

  if (base_ && xhigh) {
    console.log("\nbaseline/high vs baseline/xhigh — model match:", base_.model === xhigh.model);
    console.log("system[0] (stable) identical:", base_.systemMsgs[0] === xhigh.systemMsgs[0]);
    console.log("system[1] (volatile/KB) identical:", base_.systemMsgs[1] === xhigh.systemMsgs[1]);
  }
  if (base_ && ex) {
    console.log("\nbaseline/high vs examples/high — model match:", base_.model === ex.model);
    console.log("system[1] (volatile/KB) identical:", base_.systemMsgs[1] === ex.systemMsgs[1]);
    console.log("system[0] (stable incl. Examples) identical:", base_.systemMsgs[0] === ex.systemMsgs[0], "(expected FALSE)");
  }
}
main();

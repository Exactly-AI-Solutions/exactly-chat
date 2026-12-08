import "dotenv/config";

const base = process.env.LANGFUSE_BASE_URL!;
const auth = "Basic " + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");

async function main() {
  const listRes = await fetch(`${base}/api/public/traces?sessionId=c34d04fa-a2cc-4889-bef6-1d24e93a9fd3&limit=5`, {
    headers: { Authorization: auth },
  });
  console.log("status:", listRes.status);
  const text = await listRes.text();
  console.log(text.slice(0, 1500));
}
main();

import { MongoClient } from "mongodb";
import type { Job } from "./scheduler";

const g = globalThis as unknown as { __mongo?: Promise<MongoClient> };

async function connect() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing");
  const client = await new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5, ignoreUndefined: true }).connect();
  const col = client.db("discoverly").collection<Job>("jobs");
  await col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }); // auto delete
  await col.createIndex({ status: 1, nextAt: 1 });
  return client;
}

export async function jobs() {
  g.__mongo ??= connect().catch((e) => {
    g.__mongo = undefined;
    throw e;
  });
  return (await g.__mongo).db("discoverly").collection<Job>("jobs");
}

// same connection as jobs(), for other collections
export async function database() {
  await jobs();
  return (await g.__mongo!).db("discoverly");
}
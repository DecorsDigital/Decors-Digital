import { MongoClient } from "mongodb";

let connection;

function connect() {
  if (!process.env.MONGODB_URI) {
    return Promise.reject(new Error("MONGODB_URI is required"));
  }
  if (!connection) {
    const client = new MongoClient(process.env.MONGODB_URI, {
      retryWrites: true,
      w: "majority",
      connectTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      serverSelectionTimeoutMS: 10000,
    });
    connection = client.connect().catch((error) => {
      connection = undefined;
      void client.close().catch(() => {});
      throw error;
    });
  }
  return connection;
}

// Existing callers await the default export. Connect on first use so builds
// and unauthenticated requests do not need database access.
const clientPromise = { then: (resolve, reject) => connect().then(resolve, reject) };
export default clientPromise;

export async function connectToDatabase() {
  const client = await connect();
  return { client, db: client.db("admin_system") };
}

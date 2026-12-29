import { MongoClient } from "mongodb";

if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI for the target environment.");
const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db("admin_system");
  await Promise.all([
    client.db("decors_digital").collection("ops_login_attempts").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("ops_attendance").createIndex({ user: 1, createdAt: -1 }),
    db.collection("ops_requests").createIndex({ user: 1, type: 1, status: 1, start: 1 }),
    db.collection("ops_projects").createIndex({ manager: 1, createdAt: -1 }),
    db.collection("ops_projects").createIndex({ members: 1, createdAt: -1 }),
    db.collection("ops_tasks").createIndex({ project: 1, createdAt: -1 }),
    db.collection("ops_tasks").createIndex({ assignees: 1, deadline: 1 }),
    db.collection("ops_tasks").createIndex({ assignee: 1, deadline: 1 }),
    db.collection("ops_tasks").createIndex({ "delivery.assignees": 1, "delivery.deadline": 1 }),
    db.collection("ops_work_samples").createIndex({ author: 1, month: 1, createdAt: -1 }),
    db.collection("ops_work_samples").createIndex({ project: 1, month: 1, createdAt: -1 }),
    db.collection("ops_work_samples").createIndex({ id: 1 }, { unique: true }),
    db.collection("ops_project_events").createIndex({ subject: 1, kind: 1, title: 1 }),
    db.collection("ops_project_events").createIndex({ user: 1, createdAt: -1 }),
    db.collection("ops_payroll").createIndex({ user: 1, status: 1, createdAt: -1 }),
    db.collection("ops_messages").createIndex({ participants: 1, createdAt: -1 }),
    db.collection("ops_messages").createIndex({ channel: 1, room: 1, createdAt: -1 }),
    db.collection("ops_timers").createIndex({ project: 1, task: 1 }),
    db.collection("ops_time_entries").createIndex({ user: 1, createdAt: -1 }),
    db.collection("ops_time_entries").createIndex({ project: 1, status: 1, task: 1 }),
    db.collection("ops_time_entries").createIndex({ status: 1, createdAt: -1 }),
    db.collection("ops_attendance").createIndex({ user: 1, day: -1 }),
    client.db("decors_digital").collection("users").createIndex({ confirmationHash: 1 }, { sparse: true }),
  ]);
  console.log("Internal operations indexes are ready.");
} finally {
  await client.close();
}

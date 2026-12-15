export const usernamePattern = "[A-Za-z0-9][A-Za-z0-9._\\x2d]{2,29}";
export const usernameHelp = "Use 3–30 characters. Start with a letter or number. Periods, underscores, and hyphens are allowed.";

export function normalizeUsername(value) {
  const username = typeof value === "string" ? value.trim() : "";
  return new RegExp("^" + usernamePattern + "$").test(username) ? username.toLowerCase() : null;
}

export async function usernameAvailable(db, username, owner) {
  if (username === process.env.ADMIN_USERNAME?.trim().toLowerCase()) return false;
  const users = db.collection("users");
  // Existing email-based logins stay intact. The index serializes all new username claims.
  await users.createIndex({ workspaceUsernameKey: 1 }, {
    name: "unique_workspace_username",
    unique: true,
    partialFilterExpression: { workspaceUsernameKey: { $type: "string" } },
  });
  const options = { collation: { locale: "en", strength: 2 }, projection: { _id: 1 } };
  const [user, admin] = await Promise.all([
    users.findOne({ username, ...(owner ? { _id: { $ne: owner } } : {}) }, options),
    db.collection("admins").findOne({ username }, options),
  ]);
  return !user && !admin;
}

export function duplicateUsername(error) {
  return error.code === 11000 && (error.keyPattern?.workspaceUsernameKey === 1 ||
    error.message?.includes("unique_workspace_username"));
}

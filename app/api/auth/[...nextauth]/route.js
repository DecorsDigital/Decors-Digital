import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import { encode } from "next-auth/jwt";
import CredentialsProvider from "next-auth/providers/credentials";
import clientPromise from "../../../utils/mongodb";

const handler = NextAuth({
  providers: [
    CredentialsProvider({
      credentials: {
        username: { label: "Username", type: "text" },
        remember: { label: "Remember me", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const { username: input, password } = credentials || {};
        const username = typeof input === "string" ? input.trim() : "";
        if (!username || username.length > 254 ||
            typeof password !== "string" || !password || password.length > 256) return null;

        try {
          const db = (await clientPromise).db("decors_digital");
          const bucket = Math.floor(Date.now() / 900000);
          const rate = await db.collection("ops_login_attempts").findOneAndUpdate(
            { _id: bucket + ":" + username.toLowerCase() },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 900000) } },
            { upsert: true, returnDocument: "after" },
          );
          if (rate.value.count > 15) throw new Error("WorkspaceRateLimit");

          const configuredAdmin = process.env.ADMIN_USERNAME;
          if (configuredAdmin && process.env.ADMIN_PASSWORD &&
              username.toLowerCase() === configuredAdmin.toLowerCase() && password === process.env.ADMIN_PASSWORD) {
            return { id: "admin", name: "Administrator", username: configuredAdmin, role: "admin" };
          }

          const query = { $or: [{ username }, { email: username }] };
          const options = { collation: { locale: "en", strength: 2 } };
          const admin = await db.collection("admins").findOne({ ...query, role: "admin" }, options);
          if (admin && typeof admin.password === "string" && await bcrypt.compare(password, admin.password)) {
            if (admin.isActive === false) throw new Error("WorkspaceInactive");
            return { id: admin._id.toString(), username: admin.username, name: admin.name || admin.username, email: admin.email, role: "admin" };
          }

          const user = await db.collection("users").findOne({ ...query, workspaceAccount: true }, options);
          if (!user || typeof user.password !== "string" || !(await bcrypt.compare(password, user.password))) return null;
          if (user.registrationStatus === "pending") {
            throw new Error(user.emailVerifiedAt ? "WorkspacePendingApproval" : "WorkspaceConfirmEmail");
          }
          if (user.isActive !== true) throw new Error("WorkspaceInactive");
          return { id: user._id.toString(), username: user.username, name: user.name || user.username, email: user.email, role: "user", remember: credentials.remember === "yes" };
        } catch (error) {
          if (["WorkspaceRateLimit", "WorkspacePendingApproval", "WorkspaceConfirmEmail", "WorkspaceInactive"].includes(error.message)) throw error;
          console.error("Workspace sign-in service failed", error.name, error.code);
          throw new Error("WorkspaceUnavailable");
        }
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: 30 * 86400 },
  jwt: { encode: (options) => encode({ ...options, maxAge: options.token?.remember ? 30 * 86400 : 86400 }) },
  callbacks: {
    jwt({ token, user }) {
      if (user) Object.assign(token, { role: user.role, username: user.username, id: user.id, remember: user.remember === true });
      return token;
    },
    session({ session, token }) {
      Object.assign(session.user, { id: token.sub, role: token.role, username: token.username });
      return session;
    },
  },
  pages: { signIn: "/admin/auth/signin", error: "/admin/auth/error" },
  secret: process.env.NEXTAUTH_SECRET,
});

export { handler as GET, handler as POST };

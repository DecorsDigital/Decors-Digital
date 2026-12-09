import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import clientPromise from "../../../utils/mongodb";

const handler = NextAuth({
  providers: [
    CredentialsProvider({
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const { username, password } = credentials || {};
        if (typeof username !== "string" || !username || username.length > 254 ||
            typeof password !== "string" || !password || password.length > 256) return null;

        const db = (await clientPromise).db("decors_digital");
        const bucket = Math.floor(Date.now() / 900000);
        const rate = await db.collection("ops_login_attempts").findOneAndUpdate(
          { _id: bucket + ":" + username.toLowerCase() },
          { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 900000) } },
          { upsert: true, returnDocument: "after" },
        );
        if (rate.value.count > 15) return null;

        if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD &&
            username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
          return { id: "admin", name: "Administrator", username, role: "admin" };
        }

        const query = { $or: [{ username }, { email: username }] };
        let user = await db.collection("users").findOne(query);
        const isAdminAccount = !user;
        if (!user) user = await db.collection("admins").findOne(query);
        if (!user || user.isActive === false || typeof user.password !== "string" ||
            !(await bcrypt.compare(password, user.password))) return null;

        return {
          id: user._id.toString(),
          username: user.username,
          name: user.name || user.username,
          email: user.email,
          role: isAdminAccount && user.role === "admin" ? "admin" : "user",
        };
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: 86400 },
  callbacks: {
    jwt({ token, user }) {
      if (user) Object.assign(token, { role: user.role, username: user.username, id: user.id });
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

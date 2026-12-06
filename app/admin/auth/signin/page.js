"use client";

import { signIn, signOut, getSession } from "next-auth/react";
import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import "../../expenses/finance.css";

function SignInContent() {
  const [credentials, setCredentials] = useState({
    username: "",
    password: "",
    rememberMe: false
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedCallback = searchParams.get("callbackUrl");
  const callbackUrl = requestedCallback?.startsWith("/admin/") ? requestedCallback : "/admin/expenses";

  useEffect(() => {
    // Check for success message from signup
    const message = searchParams.get("message");
    if (message) {
      setSuccess(message);
    }

    // Check if user is already authenticated
    const checkAuth = async () => {
      const session = await getSession();

      if (session?.user?.role === "admin") {

        router.replace(callbackUrl); // Use replace instead of push to avoid back button issues
      }
    };
    checkAuth();
  }, [router, callbackUrl]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");

    try {

      // First, sign out any existing session
      await signOut({ redirect: false });
      
      // Wait a moment for the sign out to complete
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const result = await signIn("credentials", {
        username: credentials.username,
        password: credentials.password,
        rememberMe: credentials.rememberMe,
        redirect: false,
      });

      if (result?.error) {

        setError("Invalid credentials. Please try again.");
      } else if (result?.ok) {

        // Wait a moment for the session to be established
        await new Promise(resolve => setTimeout(resolve, 1000));
        {
          const session = await getSession();

          if (session?.user) {

            if (session.user.role === "admin") {

              // Set the legacy JWT token for API compatibility
              try {
                const tokenResponse = await fetch("/api/auth/set-legacy-token", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                  },
                });
                
                if (tokenResponse.ok) {

                  window.location.href = "/admin/expenses";
                } else {
                  console.error("Failed to set legacy token");
                  setError("Authentication setup failed. Please try again.");
                }
              } catch (error) {
                console.error("Error setting legacy token:", error);
                setError("Authentication setup failed. Please try again.");
              }
            } else {

              setError(`Access denied. Admin privileges required. Current role: ${session.user.role || 'none'}`);
            }
          } else {

            setError("Authentication failed. No session established.");
          }
        }
        return;
      } else {

        setError("Authentication failed. Please try again.");
      }
      } catch (error) {
        console.error("Sign in error:", error);
        setError("An error occurred during sign in");
      } finally {
        setLoading(false);
      }
    };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setCredentials({
      ...credentials,
      [name]: type === "checkbox" ? checked : value,
    });
  };

  return (
    <div className="finance-root fin-auth">
      <section className="fin-auth-brand" aria-label="Finance workspace">
        <div className="fin-brand"><span className="fin-brand-mark">D</span><span><strong>Decor's Digital</strong><small>Finance workspace</small></span></div>
        <div className="fin-auth-intro">
          <span className="fin-eyebrow">FINANCE WORKSPACE</span>
          <h1>Know where your money goes.</h1>
          <p>Manage income, expenses and company performance from one secure dashboard.</p>
          <div className="fin-auth-benefits"><span>Income and expenses</span><span>Financial reports</span><span>Company insights</span></div>
        </div>
        <small>Private workspace · Authorized team members only</small>
      </section>
      <main className="fin-auth-main">
        <div className="fin-auth-card">
          <span className="fin-eyebrow">SECURE SIGN IN</span>
          <h1>Welcome back</h1>
          <p>Sign in to access your finance workspace.</p>
          <form className="fin-auth-form" onSubmit={handleSubmit}>
            <label htmlFor="username">Username</label>
            <input id="username" name="username" type="text" autoComplete="username" required placeholder="Enter your username" value={credentials.username} onChange={handleChange}/>
            <label htmlFor="password">Password</label>
            <div className="fin-password-field"><input id="password" name="password" type={showPassword ? "text":"password"} autoComplete="current-password" required placeholder="Enter your password" value={credentials.password} onChange={handleChange}/><button type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?"Hide password":"Show password"}>{showPassword?"Hide":"Show"}</button></div>
            <div className="fin-auth-options"><label><input id="rememberMe" name="rememberMe" type="checkbox" checked={credentials.rememberMe} onChange={handleChange}/> Remember me for 30 days</label><Link href="/admin/auth/forgot-password">Forgot password?</Link></div>
            {success && <div className="fin-auth-success" role="status">{success}</div>}
            {error && <div className="fin-alert" role="alert">{error}</div>}
            <button type="submit" disabled={loading} className="fin-button fin-button-primary fin-auth-submit">{loading?"Signing in…":"Sign in"}</button>
          </form>
          <p className="fin-auth-signup">Don't have an account? <Link href="/admin/auth/signup">Request access</Link></p>
        </div>
      </main>
    </div>
  );
}

export default function SignIn() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full space-y-8">
          <div className="bg-white rounded-xl shadow-lg p-8">
            <div className="text-center">
              <h2 className="text-3xl font-bold text-gray-900 mb-2">
                Loading...
              </h2>
              <p className="text-gray-600">
                Please wait while we prepare your sign-in page.
              </p>
            </div>
          </div>
        </div>
      </div>
    }>
      <SignInContent />
    </Suspense>
  );
}

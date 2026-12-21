"use client";

import { useState } from "react";
import { CalendarDays, Leaf, LoaderCircle, PackageCheck, Recycle, Truck } from "lucide-react";
import { api, Brand, Field, Select } from "../../shared/ui.jsx";

// Shared - Registration and login
// All users log in here. Customers and collectors can sign up too.
export default function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [role, setRole] = useState("customer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const registering = mode === "register";
  // Start with the login settings, then change them for registration.
  let loginClass = "selected";
  let registerClass = "";
  let heading = "Welcome back";
  let description = "Sign in to open your EcoCycle dashboard.";
  let passwordHint;
  let passwordType = "current-password";
  let passwordLength = 1;
  let buttonText = "Sign in";
  if (registering) {
    loginClass = "";
    registerClass = "selected";
    heading = "Create your account";
    description = "Choose how you’ll use EcoCycle.";
    passwordHint = "At least 8 characters";
    passwordType = "new-password";
    passwordLength = 8;
    buttonText = "Create account";
  }

  function changeMode(nextMode) {
    setMode(nextMode);
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      // mode is either "login" or "register", which matches the API URL.
      const fields = new FormData(event.currentTarget);
      const accountData = Object.fromEntries(fields);
      const { user } = await api(mode, "POST", accountData);
      onAuth(user);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-layout">
    <section className="auth-story">
      <Brand />
      <div className="auth-message">
        <div className="auth-leaf"><Leaf size={27} /></div>
        <h1>Recycling starts<br />at your doorstep.</h1>
        <p>Schedule a waste pickup, follow your collection, and earn points for the materials you recycle.</p>
        <div className="auth-steps"><span><CalendarDays size={18} /> Book a pickup</span>
          <span><Truck size={18} /> Track collection</span><span><PackageCheck size={18} /> Earn rewards</span></div>
      </div>
      <Recycle className="auth-art" aria-hidden="true" strokeWidth={0.75} />
    </section>
    <section className="auth-access">
      <div className="auth-card">
        <div className="auth-tabs" aria-label="Account action">
          <button type="button" className={loginClass} onClick={() => changeMode("login")}>Sign in</button>
          <button type="button" className={registerClass} onClick={() => changeMode("register")}>Create account</button>
        </div>
        <h2>{heading}</h2>
        <p className="muted">{description}</p>
        <form onSubmit={submit} className="form-grid" key={mode}>
          {registering && <>
            <Field label="Account type" full>
              <Select name="role" value={role} onChange={(event) => setRole(event.target.value)}>
                <option value="customer">Customer</option>
                <option value="collector">Waste collector</option>
              </Select>
            </Field>
            <Field label="Full name">
              <input name="name" autoComplete="name" required minLength={2} />
            </Field>
            <Field label="Phone">
              <input name="phone" type="tel" autoComplete="tel" required />
            </Field>
          </>}
          <Field label="Email address" full>
            <input name="email" type="email" required autoComplete="email" />
          </Field>
          <Field label="Password" full hint={passwordHint}>
            <input name="password" type="password" autoComplete={passwordType} minLength={passwordLength} maxLength={128} required />
          </Field>
          {registering && role === "customer" &&
            <Field label="Default pickup address" full><input name="address" autoComplete="street-address" minLength={5} required /></Field>}
          {registering && role !== "customer" && <>
              <Field label="Service area"><input name="serviceArea" minLength={2} required /></Field>
              <Field label="Vehicle information"><input name="vehicle" minLength={2} required /></Field>
              <Field label="Collector ID or permit number" full><input name="identification" minLength={3} required /></Field>
          </>}
          {error && <p role="alert" className="message error full">{error}</p>}
          <button className="button primary full" disabled={busy}>
            {busy && <LoaderCircle size={17} className="spin" />}
            {buttonText}
          </button>
        </form>
      </div>
    </section>
  </main>;
}

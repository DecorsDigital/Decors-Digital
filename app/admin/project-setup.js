"use client";

import { useEffect, useRef, useState } from "react";
import { ProjectDialog } from "./project-controls";
import styles from "./workspace.module.css";

export default function ProjectSetup({ clients, newClient, submit, busy, error, clearError, close, children }) {
  const [creating, setCreating] = useState(newClient || !clients.length);
  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [client, setClient] = useState(null);
  const [details, setDetails] = useState(false);
  const body = useRef(null);
  const choices = client && !clients.some((item) => item._id === client._id) ? [client, ...clients] : clients;
  const selected = choices.find((item) => item._id === selectedId);

  useEffect(() => {
    const modal = body.current.closest("dialog");
    modal.scrollTop = 0;
    if (details) body.current.querySelector('input[name="name"]')?.focus({ preventScroll: true });
    else body.current.querySelector("input, select")?.focus({ preventScroll: true });
  }, [details, creating]);

  useEffect(() => {
    if (error) body.current.closest("dialog").scrollTop = 0;
  }, [error]);

  function choose(create) {
    clearError();
    setCreating(create);
  }

  async function next(event) {
    event.preventDefault();
    if (busy) return;
    const saved = creating ? await submit({ action: "client", name: name.trim() }) : selected;
    if (!saved) return;
    setClient(saved);
    setSelectedId(saved._id);
    setName("");
    setCreating(false);
    setDetails(true);
    clearError();
  }

  return <ProjectDialog title="New project" close={() => { if (!busy) close(); }} wide={details}>
    <ol className={styles.setupSteps} aria-label="Project setup">
      <li aria-current={!details ? "step" : undefined}>1. Client</li>
      <li aria-current={details ? "step" : undefined}>2. Project details</li>
    </ol>
    {error && <p className={styles.alert} role="alert">{error}</p>}
    <fieldset className={styles.setupBody} ref={body} disabled={busy}>
      {!details && <form onSubmit={next} className={styles.clientStep}>
        {choices.length > 0 && <div className={styles.segment} role="group" aria-label="Client type">
          <button type="button" aria-pressed={!creating} onClick={() => choose(false)}>Existing client</button>
          <button type="button" aria-pressed={creating} onClick={() => choose(true)}>New client</button>
        </div>}
        {creating ? <label>Client name<input name="name" autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)}
          maxLength={160} required placeholder="Enter client name" /></label> :
          <label>Client<select name="client" required value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">Choose a client</option>
            {choices.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
          </select></label>}
        <button type="submit" className={styles.primary} disabled={creating ? !name.trim() : !selected}>
          {creating ? "Create client and continue" : "Continue"}
        </button>
      </form>}
      {/* Keep the project draft mounted when the user goes back to change the client. */}
      {client && <div hidden={!details}>
        <div className={styles.chosenClient}>
          <div><span>Client</span><strong>{client.name}</strong></div>
          <button type="button" onClick={() => { clearError(); setDetails(false); }}>Change client</button>
        </div>
        {children(client)}
      </div>}
    </fieldset>
  </ProjectDialog>;
}

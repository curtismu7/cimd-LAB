import { useEffect, useRef, useState } from 'react';
import FloatingDialog from './floating-dialog/FloatingDialog.jsx';
import { api } from './api.js';

// CIMD's PF-specific form in the family's standard pi.flow frame. Credentials go only to this lab's
// server (checkUsernamePassword against PF), never to a browser redirect. The password is uncontrolled
// and cleared on every submit. Cancel closes the frame; the header's Sign in reopens the same run.
export default function PfSignIn({ open, onClose, onSignedIn }) {
  const [username, setUsername] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const password = useRef(null);
  const user = useRef(null);
  const starting = useRef(null);
  const flowStarted = useRef(false);

  useEffect(() => {
    if (open) { setProblem(null); user.current?.focus(); }
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const typed = password.current?.value ?? '';
    if (password.current) password.current.value = '';
    setHasPassword(false);
    setBusy(true);
    setProblem(null);
    try {
      if (!flowStarted.current) {
        starting.current ??= api.realAuthStart();
        const started = await starting.current;
        if (!started.ok) throw new Error(started.data?.message || 'PingFederate did not open a sign-in flow. Check PF_BASE_URL.');
        flowStarted.current = true;
      }
      const done = await api.realAuthCredentials({ username, password: typed });
      if (!done.ok) {
        // A refused password or a transient reply leaves the PF run available for another submission.
        // Only a missing/expired run requires discovery and a fresh pi.flow on the next submit.
        if (done.data?.restartFlow === true) flowStarted.current = false;
        if (done.data?.error === 'credentials_refused') throw new Error('PingFederate refused the username or password. Try again.');
        throw new Error(done.data?.message || 'Sign-in could not complete. Check PingFederate and try again.');
      }
      onSignedIn(done.data);
    } catch (error) {
      setProblem(error?.message || 'The lab server did not answer. Check that it is running, then try again.');
    } finally {
      starting.current = null;
      setBusy(false);
      password.current?.focus();
    }
  };

  return (
    <FloatingDialog isOpen={open} noBackdrop onClose={onClose} title="Sign in" closeAriaLabel="Close sign-in" footer={null}
      className="signin-modal" defaultWidth={440} defaultHeight={null} defaultY={72} minHeight={240} singletonKey="cimd-signin" storageKey="cimd-signin">
      <div className="signin-modal__hero">
        <p className="signin-modal__welcome">Welcome back</p>
        <p className="signin-modal__brand">PingFederate <span>pi.flow</span></p>
      </div>
      <form id="cimd-signin-form" className="signin-modal__form" onSubmit={submit} aria-label="Sign-in form">
        <label htmlFor="cimd-signin-user">Username</label>
        <input id="cimd-signin-user" ref={user} type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required maxLength={256} />
        <label htmlFor="cimd-signin-pass">Password</label>
        <input id="cimd-signin-pass" ref={password} type="password" autoComplete="current-password" required maxLength={1024} onInput={(e) => setHasPassword(Boolean(e.currentTarget.value))} />
        {problem && <p className="signin-modal__error" role="alert">{problem}</p>}
        <p className="hint">This dialog is the lab&apos;s own: it posts to PingFederate&apos;s Authentication API. Nothing redirects to PingFederate.</p>
      </form>
      <div className="signin-modal__actions">
        <button type="submit" form="cimd-signin-form" className="primary" disabled={busy || !username || !hasPassword}>{busy ? 'Signing in' : 'Sign in'}</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </FloatingDialog>
  );
}

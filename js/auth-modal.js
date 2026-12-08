import * as fb from "./firebase.js";
import { $, esc, toast } from "./util.js";
import { modal, modalBody, showModal } from "./details.js";

// ---------- Auth modal ----------

const AUTH_ERRORS = {
  "auth/invalid-credential": "That email and password don't match an account.",
  "auth/wrong-password": "That email and password don't match an account.",
  "auth/user-not-found": "That email and password don't match an account.",
  "auth/email-already-in-use": "There's already an account with that email. Try signing in.",
  "auth/weak-password": "Please use a password with at least 6 characters.",
  "auth/invalid-email": "That doesn't look like a valid email address.",
  "auth/popup-closed-by-user": "The sign-in window was closed before finishing.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/unauthorized-domain": "This site's domain isn't authorized in Firebase Authentication settings.",
};
export const authError = (err) => AUTH_ERRORS[err.code] || err.message || "Something went wrong.";

export function openAuth(reason = "", mode = "signin") {
  if (!fb.isConfigured) return;
  const signup = mode === "signup";
  showModal(`
    <div class="modal-inner" style="max-width:420px;margin:0 auto">
      <div class="modal-head">
        <h2>${signup ? "Create your account" : "Sign in"}</h2>
        <button class="close-btn" data-close aria-label="Close">✕</button>
      </div>
      ${reason ? `<p class="muted" style="margin:0">${esc(reason)}</p>` : ""}
      <button class="btn" id="google-btn" style="justify-content:center">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continue with Google
      </button>
      <div class="divider">or use email</div>
      <form class="auth-form" id="auth-form">
        ${signup ? `<label class="field">Display name (friends will see this)<input type="text" name="name" required maxlength="40" autocomplete="nickname"></label>` : ""}
        <label class="field">Email<input type="email" name="email" required autocomplete="email"></label>
        <label class="field">Password<input type="password" name="password" required minlength="6" autocomplete="${signup ? "new-password" : "current-password"}"></label>
        <p class="error" id="auth-error" hidden></p>
        <button class="btn primary" type="submit" style="justify-content:center">${signup ? "Create account" : "Sign in"}</button>
      </form>
      <div class="row between" style="font-size:.88rem">
        ${signup
          ? `<span>Already have an account? <button class="btn link" id="switch-mode">Sign in</button></span>`
          : `<span>New here? <button class="btn link" id="switch-mode">Create an account</button></span>
             <button class="btn link" id="forgot">Forgot password?</button>`}
      </div>
    </div>`);

  const form = $("#auth-form", modalBody);
  const errorEl = $("#auth-error", modalBody);
  const showError = (err) => {
    errorEl.textContent = typeof err === "string" ? err : authError(err);
    errorEl.hidden = false;
  };

  $("#google-btn", modalBody).onclick = () =>
    fb.signInGoogle().then(() => modal.close()).catch(showError);
  $("#switch-mode", modalBody).onclick = () => openAuth(reason, signup ? "signin" : "signup");
  const forgot = $("#forgot", modalBody);
  if (forgot)
    forgot.onclick = () => {
      const email = form.elements.email.value.trim();
      if (!email) return showError("Enter your email above, then click “Forgot password?” again.");
      fb.resetPassword(email)
        .then(() => toast("Password reset email sent"))
        .catch(showError);
    };

  form.onsubmit = async (e) => {
    e.preventDefault();
    errorEl.hidden = true;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    const { email, password } = form.elements;
    try {
      if (signup) await fb.signUpEmail(form.elements.name.value.trim(), email.value.trim(), password.value);
      else await fb.signInEmail(email.value.trim(), password.value);
      modal.close();
    } catch (err) {
      showError(err);
    } finally {
      btn.disabled = false;
    }
  };
}


/**
 * ============================================================
 * auth.js — Firebase Authentication Logic
 * Smart IoT-Based Ginger Cultivation Dashboard
 *
 * Responsibilities:
 *   • login.html  — Google Sign-In, Email/Password sign-in
 *   • index.html  — Auth guard (redirect to login if not signed in)
 *                   Display user info, Logout button
 *
 * Depends on: firebase_config.js (must be loaded first)
 * ============================================================
 */

// ============================================================
// HELPERS — safe DOM element getter + message display
// ============================================================

function getEl(id) {
    return document.getElementById(id);
}

/**
 * Show an error or success message box on login.html.
 * @param {string} text  - Message to display
 * @param {'error'|'success'} type
 */
function showAuthMessage(text, type = 'error') {
    const box = getEl('auth-message');
    const msg = getEl('auth-msg-text');
    const icon = getEl('auth-msg-icon');
    if (!box || !msg) return;

    box.className = `auth-message show ${type}`;
    msg.textContent = text;
    icon.className = type === 'error'
        ? 'fa-solid fa-circle-exclamation'
        : 'fa-solid fa-circle-check';
}

function hideAuthMessage() {
    const box = getEl('auth-message');
    if (box) box.className = 'auth-message';
}

/**
 * Map Firebase Auth error codes to user-friendly messages.
 * @param {string} code - Firebase error code
 * @returns {string}
 */
function friendlyError(code) {
    const map = {
        'auth/user-not-found': 'No account found with that email address.',
        'auth/wrong-password': 'Incorrect password. Please try again.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/too-many-requests': 'Too many failed attempts. Please wait a moment and try again.',
        'auth/network-request-failed': 'Network error. Check your internet connection.',
        'auth/popup-closed-by-user': 'Sign-in popup was closed. Please try again.',
        'auth/popup-blocked': 'Popup blocked by your browser. Please allow popups for this site.',
        'auth/cancelled-popup-request': 'Another sign-in is in progress.',
        'auth/invalid-credential': 'Invalid credentials. Please check your email and password.',
        'auth/invalid-login-credentials': 'Invalid email or password. Please try again.',
        'auth/user-disabled': 'This account has been disabled. Contact the administrator.',
        'auth/email-already-in-use': 'This email is already registered.',
        'auth/weak-password': 'Password must be at least 6 characters.',
        'auth/operation-not-allowed': 'This sign-in method is not enabled. Contact the administrator.',
    };
    return map[code] || 'Authentication failed. Please try again.';
}

// ============================================================
// BUTTON LOADING STATE HELPERS
// ============================================================

function setGoogleBtnLoading(loading) {
    const btn = getEl('btn-google');
    const text = getEl('google-btn-text');
    const spinner = getEl('google-spinner');
    if (!btn) return;
    btn.disabled = loading;
    if (text) text.textContent = loading ? 'Signing in...' : 'Continue with Google';
    if (spinner) spinner.style.display = loading ? 'block' : 'none';
}

function setEmailBtnLoading(loading) {
    const btn = getEl('btn-signin');
    const text = getEl('signin-text');
    const icon = getEl('signin-icon');
    const spinner = getEl('signin-spinner');
    if (!btn) return;
    btn.disabled = loading;
    if (text) text.textContent = loading ? 'Signing in...' : 'Sign In';
    if (icon) icon.style.display = loading ? 'none' : 'inline-block';
    if (spinner) spinner.style.display = loading ? 'block' : 'none';
}

// ============================================================
// PASSWORD VISIBILITY TOGGLE (login.html)
// ============================================================

function togglePassword() {
    const input = getEl('password');
    const eye = getEl('pwd-eye');
    if (!input) return;
    if (input.type === 'password') {
        input.type = 'text';
        if (eye) eye.className = 'fa-solid fa-eye-slash';
    } else {
        input.type = 'password';
        if (eye) eye.className = 'fa-solid fa-eye';
    }
}

// ============================================================
// GOOGLE SIGN-IN — uses redirect (works on all browsers & mobile)
// signInWithPopup is unreliable: blocked by mobile browsers,
// Firefox, Safari, and strict Content-Security-Policies.
// signInWithRedirect + getRedirectResult is the correct approach.
// ============================================================

function signInWithGoogle() {
    if (typeof auth === 'undefined') {
        showAuthMessage('Firebase Auth not initialized. Check firebase_config.js.', 'error');
        return;
    }

    hideAuthMessage();
    setGoogleBtnLoading(true);

    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    // Redirect to Google — result is handled by getRedirectResult() on page load
    auth.signInWithRedirect(provider).catch((err) => {
        setGoogleBtnLoading(false);
        showAuthMessage(friendlyError(err.code), 'error');
        console.error('[Auth] Google redirect error:', err.code, err.message);
    });
}

// ============================================================
// EMAIL / PASSWORD SIGN-IN (login.html)
// ============================================================

function signInWithEmail(event) {
    event.preventDefault();
    if (typeof auth === 'undefined') {
        showAuthMessage('Firebase Auth not initialized. Check firebase_config.js.', 'error');
        return;
    }

    const emailInput = getEl('email');
    const passwordInput = getEl('password');

    const email = emailInput ? emailInput.value.trim() : '';
    const password = passwordInput ? passwordInput.value.trim() : '';

    if (!email || !password) {
        showAuthMessage('Please enter both email and password.', 'error');
        return;
    }

    hideAuthMessage();
    setEmailBtnLoading(true);

    // Remove any previous error styling
    if (emailInput) emailInput.classList.remove('input-error');
    if (passwordInput) passwordInput.classList.remove('input-error');

    auth.signInWithEmailAndPassword(email, password)
        .then((result) => {
            showAuthMessage(`Welcome back, ${result.user.email}! Redirecting...`, 'success');
            setTimeout(() => { window.location.href = 'index.html'; }, 800);
        })
        .catch((err) => {
            setEmailBtnLoading(false);
            showAuthMessage(friendlyError(err.code), 'error');

            // Highlight the relevant field
            if (err.code === 'auth/invalid-email') {
                if (emailInput) emailInput.classList.add('input-error');
            } else if (
                err.code === 'auth/wrong-password' ||
                err.code === 'auth/invalid-credential' ||
                err.code === 'auth/invalid-login-credentials'
            ) {
                if (passwordInput) passwordInput.classList.add('input-error');
            }

            console.error('[Auth] Email sign-in error:', err.code, err.message);
        });
}

// ============================================================
// LOGOUT (index.html)
// ============================================================

function signOut() {
    if (typeof auth === 'undefined') return;
    auth.signOut()
        .then(() => { window.location.href = 'login.html'; })
        .catch((err) => console.error('[Auth] Sign-out error:', err));
}

// ============================================================
// AUTH GUARD (index.html) + USER INFO DISPLAY
// Runs on every page. Determines which page this is by checking
// for the presence of the #firebase-badge element (dashboard)
// vs the #login-form element (login page).
// ============================================================

(function initAuthListener() {
    if (typeof auth === 'undefined') return;

    const isDashboard = !!document.getElementById('firebase-badge');
    const isLoginPage = !!document.getElementById('login-form');

    // ── Handle result after Google redirect returns to login.html
    // This MUST run before onAuthStateChanged so the user session
    // is established before the auth state fires.
    if (isLoginPage) {
        auth.getRedirectResult()
            .then((result) => {
                if (result && result.user) {
                    // Google redirect succeeded — go to dashboard
                    showAuthMessage(`Welcome, ${result.user.displayName || 'User'}! Redirecting...`, 'success');
                    setTimeout(() => { window.location.replace('index.html'); }, 600);
                }
            })
            .catch((err) => {
                if (err.code) {
                    showAuthMessage(friendlyError(err.code), 'error');
                    console.error('[Auth] Google redirect result error:', err.code, err.message);
                }
                setGoogleBtnLoading(false);
            });
    }

    auth.onAuthStateChanged((user) => {

        if (isDashboard) {
            if (!user) {
                // Not logged in → send to login
                window.location.replace('login.html');
                return;
            }

            // ── Populate user info in header
            const nameEl = document.getElementById('user-display-name');
            const avatarEl = document.getElementById('user-avatar');

            if (nameEl) {
                nameEl.textContent = user.displayName || user.email || 'User';
            }

            if (avatarEl) {
                if (user.photoURL) {
                    avatarEl.innerHTML = `<img src="${user.photoURL}" alt="avatar" class="avatar-img" referrerpolicy="no-referrer">`;
                } else {
                    // Fallback: first letter of name/email
                    const initial = (user.displayName || user.email || 'U')[0].toUpperCase();
                    avatarEl.innerHTML = `<span class="avatar-initial">${initial}</span>`;
                }
            }
        }

        if (isLoginPage && user) {
            // Already logged in → redirect straight to dashboard
            window.location.replace('index.html');
        }
    });
})();


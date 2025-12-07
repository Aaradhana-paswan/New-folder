// auth.js
import {
  auth,
  createUser,
  signInUser,
  resetPassword,
  guestSignIn
} from "./firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";

const loginTab = document.getElementById("tab-login");
const signupTab = document.getElementById("tab-signup");
const loginForm = document.getElementById("login-form");
const signupForm = document.getElementById("signup-form");

const loginEmail = document.getElementById("login-email");
const loginPass = document.getElementById("login-pass");
const btnLogin = document.getElementById("btn-login");
const btnReset = document.getElementById("btn-reset");

const signupName = document.getElementById("signup-name");
const signupEmail = document.getElementById("signup-email");
const signupPass = document.getElementById("signup-pass");
const btnSignup = document.getElementById("btn-signup");

const btnGuest = document.getElementById("btn-guest");
const errorEl = document.getElementById("auth-error");

/* Tab switching */
function showLogin() {
  loginTab.classList.add("active");
  signupTab.classList.remove("active");
  loginForm.classList.add("active");
  signupForm.classList.remove("active");
  errorEl.textContent = "";
}
function showSignup() {
  signupTab.classList.add("active");
  loginTab.classList.remove("active");
  signupForm.classList.add("active");
  loginForm.classList.remove("active");
  errorEl.textContent = "";
}

loginTab.addEventListener("click", showLogin);
signupTab.addEventListener("click", showSignup);

/* LOGIN */
btnLogin.addEventListener("click", async () => {
  errorEl.textContent = "";
  const email = loginEmail.value.trim();
  const pass = loginPass.value;

  if (!email || !pass) {
    errorEl.textContent = "Please enter email and password.";
    return;
  }
  try {
    await signInUser(email, pass);
    window.location.href = "main.html";
  } catch (e) {
    console.error(e);
    errorEl.textContent = e.message || "Login failed.";
  }
});

/* RESET PASSWORD */
btnReset.addEventListener("click", async () => {
  const email = loginEmail.value.trim();
  if (!email) {
    errorEl.textContent = "Enter your email first, then click reset.";
    return;
  }
  try {
    await resetPassword(email);
    errorEl.style.color = "#16a34a";
    errorEl.textContent = "Password reset link sent (if email exists).";
    setTimeout(() => {
      errorEl.style.color = "#b91c1c";
      errorEl.textContent = "";
    }, 4000);
  } catch (e) {
    console.error(e);
    errorEl.textContent = e.message || "Reset failed.";
  }
});

/* SIGNUP */
btnSignup.addEventListener("click", async () => {
  errorEl.textContent = "";
  const name = signupName.value.trim();
  const email = signupEmail.value.trim();
  const pass = signupPass.value;

  if (!name || !email || pass.length < 6) {
    errorEl.textContent = "Enter name, email and password (min 6 chars).";
    return;
  }
  try {
    await createUser(name, email, pass);
    window.location.href = "main.html";
  } catch (e) {
    console.error(e);
    errorEl.textContent = e.message || "Sign up failed.";
  }
});

/* GUEST SIGN IN */
btnGuest.addEventListener("click", async () => {
  errorEl.textContent = "";
  try {
    await guestSignIn();
    window.location.href = "main.html";
  } catch (e) {
    console.error(e);
    errorEl.textContent = e.message || "Guest sign-in failed.";
  }
});

/* If already logged in, go to main page */
onAuthStateChanged(auth, (user) => {
  if (user) {
    window.location.href = "main.html";
  }
});

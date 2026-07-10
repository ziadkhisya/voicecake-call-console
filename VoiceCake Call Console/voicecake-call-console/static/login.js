(() => {
  const form = document.querySelector("#loginForm");
  const username = document.querySelector("#loginUsername");
  const password = document.querySelector("#loginPassword");
  const submit = document.querySelector("#loginSubmit");
  const error = document.querySelector("#loginError");

  function showError(message = "") {
    error.textContent = message;
    error.classList.toggle("hidden", !message);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError();
    submit.disabled = true;
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.value, password: password.value }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Sign-in failed.");
      password.value = "";
      window.location.replace("/");
    } catch (requestError) {
      showError(requestError.message || "Sign-in failed.");
    } finally {
      submit.disabled = false;
    }
  });
})();

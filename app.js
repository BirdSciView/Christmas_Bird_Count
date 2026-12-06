const app = document.getElementById("app");
const nav = document.getElementById("main-nav");
const menuToggle = document.getElementById("menu-toggle");

const sampleSpecies = [
  ["Black-capped Chickadee", 126], ["Blue Jay", 84], ["Northern Cardinal", 63],
  ["Downy Woodpecker", 31], ["Mourning Dove", 28], ["American Goldfinch", 24]
];

function resultsPage() {
  return `
    <section class="page-head">
      <div><div class="eyebrow">Circle overview · 2026 season</div><h1>Winter birds, counted together.</h1><p class="lede">A shared record of the birds, people, and effort that make this annual count possible.</p></div>
      <span class="pill"><span class="dot"></span> Public results preview</span>
    </section>
    <section class="grid">
      <article class="card span-12">
        <div class="section-title"><div><div class="eyebrow">The count at a glance</div><h2 style="margin-top:6px">2026 circle totals</h2></div><span class="helper">Illustrative sample figures</span></div>
        <div class="stat-row">
          <div class="stat"><div class="metric">1,248</div><div class="metric-label">Birds recorded</div><div class="metric-note">Across approved sample records</div></div>
          <div class="stat"><div class="metric">42</div><div class="metric-label">Species observed</div><div class="metric-note">Count-day species</div></div>
          <div class="stat"><div class="metric">18</div><div class="metric-label">Participants</div><div class="metric-note">Field and feeder observers</div></div>
          <div class="stat"><div class="metric">7</div><div class="metric-label">Areas reporting</div><div class="metric-note">Of 9 configured areas</div></div>
        </div>
      </article>
      <article class="card span-7">
        <div class="section-title"><h2>Most-reported species</h2><a href="#/results">View species list</a></div>
        <div class="bar-list">${sampleSpecies.map(([name,count])=>`<div><div class="bar-top"><span>${name}</span><strong>${count}</strong></div><div class="bar-track"><div class="bar-fill" style="width:${count/126*100}%"></div></div></div>`).join("")}</div>
      </article>
      <article class="card span-5">
        <div class="eyebrow">Participation</div><h2 style="margin-top:7px">Every observation adds up.</h2>
        <p class="empty-note">Field parties, feeder watchers, and nocturnal observers each contribute a different part of the circle's picture. Effort is tracked separately so the final report stays meaningful.</p>
        <div class="callout">Count-day totals, count-week records, and presence-only observations will remain distinct in the compiler and public report.</div>
        <div class="actions"><a class="button" href="#/submit">Submit observations</a></div>
      </article>
      <article class="card span-12">
        <div class="section-title"><h2>Area summary</h2><span class="helper">Sample layout · not official results</span></div>
        <div class="table-wrap"><table><thead><tr><th>Area</th><th>Species</th><th>Birds</th><th>Reports</th></tr></thead><tbody>
          <tr><td><strong>North Woods</strong></td><td>28</td><td>416</td><td>3</td></tr>
          <tr><td><strong>River Corridor</strong></td><td>31</td><td>382</td><td>2</td></tr>
          <tr><td><strong>Village & Fields</strong></td><td>24</td><td>297</td><td>2</td></tr>
        </tbody></table></div>
      </article>
    </section>`;
}

function submitPage() {
  return `
    <section class="page-head">
      <div><div class="eyebrow">Participant portal</div><h1>Your count starts here.</h1>
      <p class="lede">Sign in to continue a saved submission, or create an account to take part in the Cambridge Christmas Bird Count.</p></div>
      <span class="pill"><span class="dot"></span> Participant access</span>
    </section>
    <section class="grid">
      <article class="card span-6">
        <div class="eyebrow">Welcome back</div><h2 style="margin-top:7px">Sign in</h2>
        <form id="signin-form" class="auth-form">
          <div class="field"><label for="signin-email">Email address</label><input id="signin-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="signin-password">Password</label><input id="signin-password" name="password" type="password" autocomplete="current-password" required></div>
          <button class="button" type="submit">Sign in</button>
          <p class="helper" id="signin-message" role="status" aria-live="polite"></p>
        </form>
        <form id="reset-form" class="auth-form reset-form">
          <div class="field"><label for="reset-email">Forgot your password?</label><input id="reset-email" name="email" type="email" autocomplete="email" placeholder="Enter your account email" required></div>
          <button class="text-button" type="submit">Email me a password reset link</button>
          <p class="helper" id="reset-message" role="status" aria-live="polite"></p>
        </form>
      </article>
      <article class="card span-6">
        <div class="eyebrow">New to the count?</div><h2 style="margin-top:7px">Create an account</h2>
        <form id="signup-form" class="auth-form">
          <div class="field"><label for="signup-name">Your name</label><input id="signup-name" name="name" autocomplete="name" required></div>
          <div class="field"><label for="signup-email">Email address</label><input id="signup-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="signup-password">Create a password</label><input id="signup-password" name="password" type="password" autocomplete="new-password" minlength="8" required><span class="helper">Use at least 8 characters.</span></div>
          <button class="button" type="submit">Create account</button>
          <p class="helper" id="signup-message" role="status" aria-live="polite"></p>
        </form>
      </article>
      <article class="card span-12">
        <div class="callout">Your account lets you save drafts and return later. Your observations are only visible to you and authorized count compilers; public results will show approved count data, not private account details.</div>
      </article>
    </section>`;
}

function participantSignedIn(session) {
  const email = session?.user?.email || "your account";
  return `
    <section class="page-head"><div><div class="eyebrow">Participant portal</div><h1>Welcome to the count.</h1><p class="lede">You're signed in as ${escapeHtml(email)}.</p></div><span class="pill"><span class="dot"></span> Signed in</span></section>
    <section class="grid">
      <article class="card span-8">
        <h2>Your submissions</h2>
        <p class="empty-note">Your participant account is connected. The next step is to connect the area selector, party details, observations, and effort form to your saved drafts.</p>
        <div class="callout">You can safely sign out for now. No observations have been submitted.</div>
      </article>
      <article class="card span-4">
        <div class="eyebrow">Account</div><h2 style="margin-top:7px">You're signed in</h2>
        <p class="helper">${escapeHtml(email)}</p>
        <button class="button secondary" id="signout-button" type="button">Sign out</button>
        <p class="helper" id="signout-message" role="status" aria-live="polite"></p>
      </article>
    </section>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

let authListenerInstalled = false;

async function setupParticipantPortal() {
  if (!window.cbcSupabase) return;
  const { data: { session } } = await window.cbcSupabase.auth.getSession();
  if (session) {
    app.innerHTML = participantSignedIn(session);
    document.getElementById("signout-button")?.addEventListener("click", async () => {
      const { error } = await window.cbcSupabase.auth.signOut();
      const message = document.getElementById("signout-message");
      if (error) message.textContent = error.message;
      else setupParticipantPortal();
    });
  } else {
    app.innerHTML = submitPage();
    document.getElementById("signin-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = document.getElementById("signin-message");
      const values = new FormData(form);
      message.textContent = "Signing in…";
      const { error } = await window.cbcSupabase.auth.signInWithPassword({
        email: values.get("email"),
        password: values.get("password")
      });
      message.textContent = error ? error.message : "Signed in successfully.";
      if (!error) setupParticipantPortal();
    });
    document.getElementById("signup-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = document.getElementById("signup-message");
      const values = new FormData(form);
      message.textContent = "Creating your account…";
      const { data, error } = await window.cbcSupabase.auth.signUp({
        email: values.get("email"),
        password: values.get("password"),
        options: { data: { display_name: values.get("name").trim() } }
      });
      if (error) {
        message.textContent = error.message;
      } else if (data.session) {
        message.textContent = "Account created. You're signed in.";
        setupParticipantPortal();
      } else {
        message.textContent = "Account created. Check your email for a confirmation link, then return here to sign in.";
      }
    });
    document.getElementById("reset-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const message = document.getElementById("reset-message");
      message.textContent = "Sending reset link…";
      const { error } = await window.cbcSupabase.auth.resetPasswordForEmail(values.get("email"), {
        redirectTo: window.location.origin + window.location.pathname + "#/submit"
      });
      message.textContent = error ? error.message : "If an account exists for that email, a password reset link has been sent.";
    });
  }
  if (!authListenerInstalled) {
    window.cbcSupabase.auth.onAuthStateChange((_event, session) => {
      if ((location.hash.replace(/^#\\/?/, "") || "results") === "submit") {
        if (session) {
          app.innerHTML = participantSignedIn(session);
          document.getElementById("signout-button")?.addEventListener("click", async () => {
            await window.cbcSupabase.auth.signOut();
            setupParticipantPortal();
          });
        } else {
          setupParticipantPortal();
        }
      }
    });
    authListenerInstalled = true;
  }
}

function adminPage() {
  return `
    <section class="page-head"><div><div class="eyebrow">Compiler workspace</div><h1>Count review.</h1><p class="lede">A clear queue for checking submissions, reconciling species, and preparing the circle-wide tally.</p></div><span class="pill">Admin preview · not authenticated</span></section>
    <section class="grid">
      <article class="card span-12"><div class="stat-row">
        <div class="stat"><div class="metric">12</div><div class="metric-label">Submissions received</div></div>
        <div class="stat"><div class="metric">8</div><div class="metric-label">Ready for review</div></div>
        <div class="stat"><div class="metric">3</div><div class="metric-label">Need clarification</div></div>
        <div class="stat"><div class="metric">1</div><div class="metric-label">Approved</div></div>
      </div></article>
      <article class="card span-8"><div class="section-title"><h2>Submission review queue</h2><span class="status review">Sample queue</span></div>
        <div class="table-wrap"><table><thead><tr><th>Party</th><th>Area</th><th>Source</th><th>Status</th></tr></thead><tbody>
          <tr><td><strong>North Woods team</strong></td><td>North Woods</td><td>eBird link</td><td><span class="status">Pending</span></td></tr>
          <tr><td><strong>River group</strong></td><td>River Corridor</td><td>CSV upload</td><td><span class="status review">Check overlap</span></td></tr>
          <tr><td><strong>Village feeders</strong></td><td>Village & Fields</td><td>Manual</td><td><span class="status">Pending</span></td></tr>
          <tr><td><strong>Evening owls</strong></td><td>North Woods</td><td>Manual</td><td><span class="status ok">Approved</span></td></tr>
        </tbody></table></div>
      </article>
      <article class="card span-4"><div class="eyebrow">Compiler tools</div><h2 style="margin-top:7px">Keep the record clean.</h2><div class="bar-list"><div class="callout">Species reconciliation · standard names and aliases</div><div class="callout">Duplicate detection · flag, never silently merge</div><div class="callout">Effort aggregation · party and circle-level fields</div><div class="callout">Area management · preserve historical assignments</div></div></article>
      <article class="card span-12"><h2>Species tally preview</h2><div class="table-wrap"><table><thead><tr><th>Species</th><th>North Woods</th><th>River Corridor</th><th>Village & Fields</th><th>Circle total</th><th>Review</th></tr></thead><tbody>
        <tr><td><strong>Black-capped Chickadee</strong></td><td>44</td><td>51</td><td>31</td><td>126</td><td><span class="status ok">Checked</span></td></tr>
        <tr><td><strong>Blue Jay</strong></td><td>28</td><td>32</td><td>24</td><td>84</td><td><span class="status">Pending</span></td></tr>
        <tr><td><strong>Northern Cardinal</strong></td><td>12</td><td>27</td><td>24</td><td>63</td><td><span class="status">Pending</span></td></tr>
      </tbody></table></div><p class="helper">Future controls will open source records, allow corrections and compiler notes, and record every approval in an audit log.</p></article>
    </section>`;
}

function render() {
  const route = location.hash.replace(/^#\/?/, "") || "results";
  const pages = {results:resultsPage, submit:submitPage, admin:adminPage};
  const selected = pages[route] ? route : "results";
  app.innerHTML = pages[selected]();
  document.querySelectorAll("[data-route]").forEach(link => {
    link.classList.toggle("active", link.dataset.route === selected);
  });
  nav.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
  if (selected === "submit") setupParticipantPortal();
}


async function checkDatabaseConnection() {
  const status = document.getElementById("connection-status");
  if (!status) return;
  if (!window.cbcSupabase) {
    status.textContent = "Database connection unavailable";
    status.setAttribute("data-state", "error");
    return;
  }
  status.textContent = "Checking database…";
  try {
    const { data, error } = await window.cbcSupabase
      .from("count_years")
      .select("year,count_name")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    status.textContent = data
      ? `Database connected · ${data.count_name || data.year}`
      : "Database connected · no active count year found";
    status.setAttribute("data-state", "ok");
  } catch (error) {
    console.error("CBC database connection check failed:", error);
    status.textContent = "Database check failed · review Supabase access settings";
    status.setAttribute("data-state", "error");
  }
}

window.addEventListener("hashchange", render);
menuToggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
});
render();

checkDatabaseConnection();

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
    <section class="page-head"><div><div class="eyebrow">Participant portal</div><h1>Submit your count.</h1><p class="lede">Send in your party's observations and effort. You can start with a checklist link or enter records manually.</p></div><span class="pill"><span class="dot"></span> Submission preview</span></section>
    <div class="subnav"><span class="current">1 · Party details</span><span>2 · Observations</span><span>3 · Effort</span><span>4 · Review</span></div>
    <section class="grid">
      <article class="card span-8">
        <h2>Party details</h2>
        <form id="submission-form">
          <div class="form-grid">
            <div class="field"><label for="leader">Party leader</label><input id="leader" name="leader" placeholder="Your name" required></div>
            <div class="field"><label for="party">Party name or number</label><input id="party" name="party" placeholder="e.g. North Woods team"></div>
            <div class="field"><label for="area">Count area</label><select id="area" name="area" required><option value="">Choose an area</option><option>North Woods</option><option>River Corridor</option><option>Village & Fields</option><option>Other / unassigned</option></select></div>
            <div class="field"><label for="date">Observation date</label><input id="date" name="date" type="date" required></div>
            <div class="field full"><label for="ebird">eBird checklist or Trip Report URL</label><input id="ebird" name="ebird" type="url" placeholder="https://ebird.org/..."><span class="helper">Paste a checklist or Trip Report link. Import support will be connected after the data model and secure backend are in place.</span></div>
            <div class="field full"><label for="notes">Notes for the compiler (optional)</label><textarea id="notes" name="notes" placeholder="Unusual sightings, access notes, shared routes, or context..."></textarea></div>
          </div>
          <div class="actions"><button class="button" type="submit">Save draft preview</button><a class="button secondary" href="#/submit">Clear</a></div>
          <p id="form-message" class="helper" role="status" aria-live="polite"></p>
        </form>
      </article>
      <aside class="card span-4"><div class="eyebrow">Before you submit</div><h2 style="margin-top:7px">A few helpful reminders</h2><ul class="empty-note" style="padding-left:18px;line-height:1.9"><li>Submit one report per party.</li><li>Keep count-day and count-week records separate.</li><li>Feeder totals should reflect the maximum present at one time.</li><li>Report effort for the party, not for each observer individually.</li></ul><div class="callout">This is an interface prototype. Drafts are not yet saved to a database or sent to a compiler.</div></aside>
      <article class="card span-12"><h2>Next: observations and effort</h2><p class="empty-note">The next build step adds CSV import, manual species rows, checklist source tracking, transport effort, feeder watching, nocturnal effort, and weather.</p></article>
    </section>`;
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
  const form = document.getElementById("submission-form");
  if (form) form.addEventListener("submit", event => {
    event.preventDefault();
    document.getElementById("form-message").textContent = "Preview only — no information has been saved. Database-backed drafts will be added in the next phase.";
  });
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
\nwindow.addEventListener("hashchange", render);
menuToggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
});
render();

checkDatabaseConnection();

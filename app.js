const app = document.getElementById("app");
const nav = document.getElementById("main-nav");
const menuToggle = document.getElementById("menu-toggle");

function cbcExtractChecklistCoordinates(...sources) {
  const validPair = (latitude, longitude) => {
    const lat = Number(latitude), lon = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { latitude: lat, longitude: lon };
  };
  const seen = new Set();
  const inspect = value => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") {
      const pair = value.trim().match(/(-?\d{1,2}(?:\.\d+)?)\s*[,;/]\s*(-?\d{1,3}(?:\.\d+)?)/);
      return pair ? validPair(pair[1], pair[2]) : null;
    }
    if (typeof value !== "object" || seen.has(value)) return null;
    seen.add(value);
    if (!Array.isArray(value)) {
      const entries = Object.entries(value);
      const lat = entries.find(([key, item]) => /^(lat|latitude)$/i.test(key) && item !== null && item !== "");
      const lon = entries.find(([key, item]) => /^(lon|lng|long|longitude)$/i.test(key) && item !== null && item !== "");
      if (lat && lon) {
        const pair = validPair(lat[1], lon[1]);
        if (pair) return { ...pair, source: "eBird coordinates" };
      }
      for (const [key, item] of entries) if (/title|name|address|location|loc|coord|geo/i.test(key)) {
        const found = inspect(item);
        if (found) return found;
      }
      return null;
    }
    for (const item of value) {
      const found = inspect(item);
      if (found) return found;
    }
    return null;
  };
  for (const source of sources) {
    const found = inspect(source);
    if (!found) continue;
    const inRegion = found.latitude >= 42.5 && found.latitude <= 44.5 && found.longitude >= -82 && found.longitude <= -78.5;
    return { latitude: found.latitude, longitude: found.longitude,
      coordinate_source: found.source || "coordinates in location text",
      coordinate_status: inRegion ? "detected" : "needs_review" };
  }
  return { latitude: null, longitude: null, coordinate_source: null, coordinate_status: null };
}



function resultsPage() {
  return `
    <section class="page-head results-heading">
      <div><div class="eyebrow">Cambridge Christmas Bird Count</div><h1>Count results.</h1><p class="lede">A shared record of the birds and count effort across our circle.</p></div>
      <span class="pill"><span class="dot"></span> Live count results</span>
    </section>
    <section class="grid results-grid" id="public-results">
      <article class="card span-12"><p class="empty-note">Loading approved count results…</p></article>
    </section>`;
}

async function setupPublicResults() {
  const host = document.getElementById("public-results");
  const supabase = window.cbcSupabase;
  if (!host) return;
  if (!supabase) {
    host.innerHTML = '<article class="card span-12"><p class="empty-note">The results database is currently unavailable.</p></article>';
    return;
  }
  const fail = message => {
    host.innerHTML = `<article class="card span-12"><h2>Results temporarily unavailable</h2><p class="empty-note">${escapeHtml(message)}</p><button class="button secondary" id="results-retry" type="button">Try again</button></article>`;
    document.getElementById("results-retry")?.addEventListener("click", setupPublicResults);
  };
  const yearResult = await supabase.from("count_years")
    .select("id,year,count_name").eq("is_active", true).maybeSingle();
  if (yearResult.error) return fail(yearResult.error.message);
  if (!yearResult.data) {
    host.innerHTML = '<article class="card span-12"><p class="empty-note">No active count year is configured yet.</p></article>';
    return;
  }
  const year = yearResult.data;
  const [areaResult, submissionResult] = await Promise.all([
    supabase.from("areas").select("id,name").eq("count_year_id", year.id).order("sort_order"),
    supabase.from("submissions").select("id,party_id").eq("status", "approved")
  ]);
  if (areaResult.error || submissionResult.error) return fail((areaResult.error || submissionResult.error).message);
  const areas = areaResult.data || [];
  const submissions = submissionResult.data || [];
  const partyIds = [...new Set(submissions.map(item => item.party_id).filter(Boolean))];
  let parties = [];
  if (partyIds.length) {
    const result = await supabase.from("parties").select("id,area_id").in("id", partyIds);
    if (result.error) return fail(result.error.message);
    parties = result.data || [];
  }
  const currentAreaIds = new Set(areas.map(item => item.id));
  const partyMap = new Map(parties.filter(item => currentAreaIds.has(item.area_id)).map(item => [item.id, item]));
  const approvedSubmissionIds = submissions.filter(item => partyMap.has(item.party_id)).map(item => item.id);
  let effortRows = [];
  if (approvedSubmissionIds.length) {
    const result = await supabase.from("effort")
      .select("submission_id,start_time,stop_time,field_observers,feeder_watchers,foot_hours,foot_distance_km,vehicle_hours,vehicle_distance_km,other_hours,other_distance_km,feeder_hours,nocturnal_hours,nocturnal_distance_km")
      .in("submission_id", approvedSubmissionIds);
    if (result.error) return fail(result.error.message);
    effortRows = result.data || [];
  }
  const subareasResult = areas.length
    ? await supabase.from("subareas").select("id,area_id").in("area_id", areas.map(item => item.id))
    : {data:[],error:null};
  if (subareasResult.error) return fail(subareasResult.error.message);
  const subareaMap = new Map((subareasResult.data || []).map(item => [item.id, item.area_id]));
  const submissionPartyCountsResult = approvedSubmissionIds.length
    ? await supabase.from("submission_party_counts")
        .select("submission_id,minimum_parties,maximum_parties")
        .in("submission_id", approvedSubmissionIds)
    : {data:[],error:null};
  if (submissionPartyCountsResult.error) return fail(submissionPartyCountsResult.error.message);
  const submissionPartyCountRows = submissionPartyCountsResult.data || [];
  const sumEffort = field => effortRows.reduce((sum, row) => sum + (Number(row[field]) || 0), 0);
  const formatHours = value => {
    const minutes = Math.round(value * 60);
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  };
  const earliestStart = effortRows.map(row => row.start_time).filter(Boolean).sort()[0] || null;
  const latestStop = effortRows.map(row => row.stop_time).filter(Boolean).sort().slice(-1)[0] || null;
  const sumSubmissionParties = field => submissionPartyCountRows.reduce((sum, row) => sum + (row[field] === null ? 0 : Number(row[field]) || 0), 0);
  const effortStats = {
    fieldObservers: sumEffort("field_observers"), feederWatchers: sumEffort("feeder_watchers"),
    footHours: sumEffort("foot_hours"), footDistance: sumEffort("foot_distance_km"),
    vehicleHours: sumEffort("vehicle_hours"), vehicleDistance: sumEffort("vehicle_distance_km"),
    otherHours: sumEffort("other_hours"), otherDistance: sumEffort("other_distance_km"),
    feederHours: sumEffort("feeder_hours"), nocturnalHours: sumEffort("nocturnal_hours"),
    nocturnalDistance: sumEffort("nocturnal_distance_km"),
    minimumParties: sumSubmissionParties("minimum_parties"), maximumParties: sumSubmissionParties("maximum_parties")
  };
  const effortTime = earliestStart || latestStop ? `${earliestStart || "—"} – ${latestStop || "—"}` : "—";
  const submissionIds = submissions.filter(item => partyMap.has(item.party_id)).map(item => item.id);
  let checklists = [];
  if (submissionIds.length) {
    const result = await supabase.from("checklists").select("id,submission_id,count_period,include_checklist_effort,travel_method,duration_hours,distance_km").in("submission_id", submissionIds);
    if (result.error) return fail(result.error.message);
    checklists = result.data || [];
  }
  const includedCountDayChecklists = checklists.filter(item =>
    item.count_period === "count_day" && item.include_checklist_effort
  );
  const includedNocturnalChecklists = checklists.filter(item =>
    item.count_period === "nocturnal" && item.include_checklist_effort
  );
  includedCountDayChecklists.forEach(item => {
    const hours = Number(item.duration_hours) || 0;
    const distance = Number(item.distance_km) || 0;
    if (item.travel_method === "foot") {
      effortStats.footHours += hours; effortStats.footDistance += distance;
    } else if (item.travel_method === "vehicle") {
      effortStats.vehicleHours += hours; effortStats.vehicleDistance += distance;
    } else if (item.travel_method === "other") {
      effortStats.otherHours += hours; effortStats.otherDistance += distance;
    }
  });
  includedNocturnalChecklists.forEach(item => {
    effortStats.nocturnalHours += Number(item.duration_hours) || 0;
    effortStats.nocturnalDistance += Number(item.distance_km) || 0;
  });
  const countDayChecklists = checklists.filter(item => item.count_period === "count_day");
  const nocturnalChecklists = checklists.filter(item => item.count_period === "nocturnal");
  const checklistIds = [...countDayChecklists, ...nocturnalChecklists].map(item => item.id);
  let observations = [];
  if (checklistIds.length) {
    const result = await supabase.from("observations")
      .select("checklist_id,species_id,quantity,presence_only,feeder_observation")
      .in("checklist_id", checklistIds);
    if (result.error) return fail(result.error.message);
    observations = result.data || [];
  }
  const countDayChecklistIdSet = new Set(countDayChecklists.map(item => item.id));
  const nocturnalChecklistIdSet = new Set(nocturnalChecklists.map(item => item.id));
  const countDayObservations = observations.filter(item => countDayChecklistIdSet.has(item.checklist_id));
  const nocturnalObservations = observations.filter(item => nocturnalChecklistIdSet.has(item.checklist_id));
  const speciesIds = [...new Set(observations.map(item => item.species_id))];
  let species = [];
  if (speciesIds.length) {
    const result = await supabase.from("species").select("id,common_name,scientific_name").in("id", speciesIds);
    if (result.error) return fail(result.error.message);
    species = result.data || [];
  }
  const speciesMap = new Map(species.map(item => [item.id, item.common_name]));
  // "sp." records remain visible in the species list but are not full species for CBC tallies.
  const fullSpeciesIds = new Set(species
    .filter(item => !/\bsp\.?\s*$/i.test(String(item.scientific_name || "").trim()) &&
                    !/\bsp\.?\s*$/i.test(String(item.common_name || "").trim()))
    .map(item => item.id));
  const checklistSubmission = new Map(checklists.map(item => [item.id, item.submission_id]));
  const submissionParty = new Map(submissions.map(item => [item.id, item.party_id]));
  const areaStats = new Map(areas.map(area => [area.id, {name:area.name, species:new Set(), birds:0, parties:new Set(), fieldObservers:0, feederWatchers:0, footHours:0, vehicleHours:0, otherHours:0, feederHours:0, nocturnalHours:0, nocturnalDistance:0, distance:0, minimumParties:0, maximumParties:0}]));
  effortRows.forEach(row => {
    const partyId = submissionParty.get(row.submission_id);
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    if (!stats) return;
    stats.fieldObservers += Number(row.field_observers) || 0;
    stats.feederWatchers += Number(row.feeder_watchers) || 0;
    stats.footHours += Number(row.foot_hours) || 0;
    stats.vehicleHours += Number(row.vehicle_hours) || 0;
    stats.otherHours += Number(row.other_hours) || 0;
    stats.feederHours += Number(row.feeder_hours) || 0;
    stats.nocturnalHours += Number(row.nocturnal_hours) || 0;
    stats.distance += Number(row.foot_distance_km) || 0;
    stats.distance += Number(row.vehicle_distance_km) || 0;
    stats.distance += Number(row.other_distance_km) || 0;
    stats.nocturnalDistance += Number(row.nocturnal_distance_km) || 0;
  });
  includedCountDayChecklists.forEach(item => {
    const partyId = submissionParty.get(item.submission_id);
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    if (!stats) return;
    const hours = Number(item.duration_hours) || 0;
    const distance = Number(item.distance_km) || 0;
    if (item.travel_method === "foot") {
      stats.footHours += hours;
      stats.distance += distance;
    } else if (item.travel_method === "vehicle") {
      stats.vehicleHours += hours;
      stats.distance += distance;
    } else if (item.travel_method === "other") {
      stats.otherHours += hours;
      stats.distance += distance;
    }
  });
  includedNocturnalChecklists.forEach(item => {
    const partyId = submissionParty.get(item.submission_id);
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    if (!stats) return;
    stats.nocturnalHours += Number(item.duration_hours) || 0;
    stats.nocturnalDistance += Number(item.distance_km) || 0;
  });
  submissionPartyCountRows.forEach(row => {
    const partyId = submissionParty.get(row.submission_id);
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    if (!stats) return;
    stats.minimumParties += Number(row.minimum_parties) || 0;
    stats.maximumParties += Number(row.maximum_parties) || 0;
  });
  const speciesTotals = new Map();
  const feederMax = new Map();
  let presenceOnlyRecords = 0;
  countDayObservations.forEach(item => {
    const partyId = submissionParty.get(checklistSubmission.get(item.checklist_id));
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    const name = speciesMap.get(item.species_id) || "Unknown species";
    if (stats) {
      if (fullSpeciesIds.has(item.species_id)) stats.species.add(item.species_id);
      stats.parties.add(partyId);
    }
    if (item.presence_only) {
      presenceOnlyRecords++;
      return;
    }
    const quantity = Math.max(0, Number(item.quantity) || 0);
    if (item.feeder_observation) {
      const key = `${partyId}|${item.species_id}`;
      feederMax.set(key, Math.max(feederMax.get(key) || 0, quantity));
    } else {
      speciesTotals.set(item.species_id, (speciesTotals.get(item.species_id) || 0) + quantity);
      if (stats) stats.birds += quantity;
    }
  });
  feederMax.forEach((quantity, key) => {
    const [partyId, speciesId] = key.split("|");
    speciesTotals.set(speciesId, (speciesTotals.get(speciesId) || 0) + quantity);
    const party = partyMap.get(partyId);
    const stats = party ? areaStats.get(party.area_id) : null;
    if (stats) stats.birds += quantity;
  });
  const nocturnalSpeciesTotals = new Map();
  const nocturnalFeederMax = new Map();
  let nocturnalPresenceOnlyRecords = 0;
  nocturnalObservations.forEach(item => {
    const partyId = submissionParty.get(checklistSubmission.get(item.checklist_id));
    if (item.presence_only) {
      nocturnalPresenceOnlyRecords++;
      return;
    }
    const quantity = Math.max(0, Number(item.quantity) || 0);
    if (item.feeder_observation) {
      const key = `${partyId}|${item.species_id}`;
      nocturnalFeederMax.set(key, Math.max(nocturnalFeederMax.get(key) || 0, quantity));
    } else {
      nocturnalSpeciesTotals.set(item.species_id, (nocturnalSpeciesTotals.get(item.species_id) || 0) + quantity);
    }
  });
  nocturnalFeederMax.forEach((quantity, key) => {
    const [, speciesId] = key.split("|");
    nocturnalSpeciesTotals.set(speciesId, (nocturnalSpeciesTotals.get(speciesId) || 0) + quantity);
  });
  const nocturnalBirdTotal = [...nocturnalSpeciesTotals.values()].reduce((sum, value) => sum + value, 0);
  const nocturnalSpeciesTotal = new Set(nocturnalObservations.map(item => item.species_id)).size;
  const birdTotal = [...speciesTotals.values()].reduce((sum, value) => sum + value, 0);
  const speciesTotal = new Set(countDayObservations
    .map(item => item.species_id)
    .filter(id => fullSpeciesIds.has(id))).size;
  const reportingParties = new Set(submissions.filter(item => partyMap.has(item.party_id)).map(item => item.party_id)).size;
  const reportingAreas = [...areaStats.values()].filter(item => item.parties.size).length;
  const allSpecies = [...new Set(countDayObservations.map(item => item.species_id))]
    .map(id => ({id, name:speciesMap.get(id) || "Unknown species", count:speciesTotals.get(id) || 0}));
  const topSpecies = [...allSpecies].sort((a,b) => b.count-a.count || a.name.localeCompare(b.name)).slice(0,8);
  const maxSpeciesCount = Math.max(1, ...topSpecies.map(item => item.count));
  const speciesHtml = topSpecies.length ? topSpecies.map(item => `
    <div><div class="bar-top"><span>${escapeHtml(item.name)}</span><strong>${item.count.toLocaleString()}</strong></div>
    <div class="bar-track"><div class="bar-fill" style="width:${item.count/maxSpeciesCount*100}%"></div></div></div>`).join("") : '<p class="empty-note">No count-day species have been approved yet.</p>';
  const areaSummaryTotals = [...areaStats.values()].reduce((total, item) => ({
    birds: total.birds + item.birds,
    fieldObservers: total.fieldObservers + item.fieldObservers,
    dayHours: total.dayHours + item.footHours + item.vehicleHours + item.otherHours + item.feederHours,
    nocturnalHours: total.nocturnalHours + item.nocturnalHours,
    dayDistance: total.dayDistance + item.distance,
    nocturnalDistance: total.nocturnalDistance + item.nocturnalDistance,
    minimumParties: total.minimumParties + item.minimumParties,
    maximumParties: total.maximumParties + item.maximumParties
  }), {birds:0,fieldObservers:0,dayHours:0,nocturnalHours:0,dayDistance:0,nocturnalDistance:0,minimumParties:0,maximumParties:0});
  const areaRows = [...areaStats.values()].map(item => `
    <tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${item.species.size}</td><td>${item.birds.toLocaleString()}</td><td>${item.parties.size}</td><td>${item.fieldObservers.toLocaleString()}</td><td>${formatHours(item.footHours + item.vehicleHours + item.otherHours + item.feederHours)}</td><td>${formatHours(item.nocturnalHours)}</td><td>${item.distance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td><td>${item.nocturnalDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td><td>${item.minimumParties.toLocaleString()}–${item.maximumParties.toLocaleString()}</td></tr>`).join("") + `
    <tr class="total-row"><th scope="row">Total</th><td>${speciesTotal.toLocaleString()}</td><td>${areaSummaryTotals.birds.toLocaleString()}</td><td>${reportingParties.toLocaleString()}</td><td>${areaSummaryTotals.fieldObservers.toLocaleString()}</td><td>${formatHours(areaSummaryTotals.dayHours)}</td><td>${formatHours(areaSummaryTotals.nocturnalHours)}</td><td>${areaSummaryTotals.dayDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td><td>${areaSummaryTotals.nocturnalDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td><td>${areaSummaryTotals.minimumParties.toLocaleString()}–${areaSummaryTotals.maximumParties.toLocaleString()}</td></tr>`;
  const countWeekRecords = checklists.filter(item => item.count_period === "count_week").length;
  const nocturnalChecklistCount = nocturnalChecklists.length;
  host.innerHTML = `
    <article class="card span-12">
      <div class="section-title"><div><div class="eyebrow">The count at a glance</div><h2 style="margin-top:6px">${escapeHtml(year.count_name || String(year.year))} totals</h2></div><span class="helper">Approved records only</span></div>
      <div class="stat-row results-stats">
        <div class="stat"><div class="metric">${birdTotal.toLocaleString()}</div><div class="metric-label">Birds recorded</div><div class="metric-note">Count-day numeric totals</div></div>
        <div class="stat"><div class="metric">${speciesTotal}</div><div class="metric-label">Species observed</div><div class="metric-note">Includes presence-only records</div></div>
        <div class="stat"><div class="metric">${reportingParties}</div><div class="metric-label">Reporting parties</div><div class="metric-note">With approved submissions</div></div>
        <div class="stat"><div class="metric">${reportingAreas}</div><div class="metric-label">Areas reporting</div><div class="metric-note">Of ${areas.length} configured areas</div></div>
      </div>
      ${presenceOnlyRecords ? `<p class="helper">${presenceOnlyRecords} presence-only record(s) are included in species totals but not bird totals.</p>` : ""}
    </article>
    <article class="card span-12 results-effort">
      <div class="section-title"><div><div class="eyebrow">Participation and coverage</div><h2 style="margin-top:6px">Count effort</h2></div><span class="helper">Approved reporting parties</span></div>
      <div class="stat-row results-stats">
        <div class="stat"><div class="metric">${effortStats.fieldObservers.toLocaleString()}</div><div class="metric-label">Field observers</div></div>
        <div class="stat"><div class="metric">${effortStats.feederWatchers.toLocaleString()}</div><div class="metric-label">Feeder watchers</div></div>
        <div class="stat"><div class="metric">${effortStats.minimumParties.toLocaleString()}–${effortStats.maximumParties.toLocaleString()}</div><div class="metric-label">Simultaneous parties</div><div class="metric-note">Minimum–maximum across subareas</div></div>
        <div class="stat"><div class="metric">${escapeHtml(effortTime)}</div><div class="metric-label">Count-day coverage</div><div class="metric-note">Earliest start – latest finish</div></div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Activity</th><th>Hours</th><th>Distance</th></tr></thead><tbody>
        <tr><td><strong>On foot</strong></td><td>${formatHours(effortStats.footHours)}</td><td>${effortStats.footDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td></tr>
        <tr><td><strong>By car</strong></td><td>${formatHours(effortStats.vehicleHours)}</td><td>${effortStats.vehicleDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td></tr>
        <tr><td><strong>Other transport</strong></td><td>${formatHours(effortStats.otherHours)}</td><td>${effortStats.otherDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td></tr>
        <tr><td><strong>At feeders</strong></td><td>${formatHours(effortStats.feederHours)}</td><td>—</td></tr>
        <tr><td><strong>Nocturnal</strong></td><td>${formatHours(effortStats.nocturnalHours)}</td><td>${effortStats.nocturnalDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km</td></tr>
      </tbody></table></div>
    </article>
    <article class="card span-12 results-effort">
      <div class="section-title"><div><div class="eyebrow">Separate reporting category</div><h2 style="margin-top:6px">Nocturnal birding (owling)</h2></div><span class="helper">Approved nocturnal checklists only</span></div>
      <div class="stat-row results-stats">
        <div class="stat"><div class="metric">${nocturnalChecklistCount.toLocaleString()}</div><div class="metric-label">Nocturnal checklists</div></div>
        <div class="stat"><div class="metric">${nocturnalSpeciesTotal}</div><div class="metric-label">Species observed</div></div>
        <div class="stat"><div class="metric">${nocturnalBirdTotal.toLocaleString()}</div><div class="metric-label">Birds recorded</div></div>
        <div class="stat"><div class="metric">${formatHours(effortStats.nocturnalHours)}</div><div class="metric-label">Nocturnal effort hours</div><div class="metric-note">${effortStats.nocturnalDistance.toLocaleString(undefined,{maximumFractionDigits:1})} km travelled</div></div>
      </div>
      ${nocturnalPresenceOnlyRecords ? `<p class="helper">${nocturnalPresenceOnlyRecords} presence-only nocturnal record(s) are included in species totals but not bird totals.</p>` : ""}
      <p class="empty-note">Nocturnal observations and effort are reported separately from count-day totals.</p>
    </article>
    <article class="card span-12 results-leaderboard">
      <div class="section-title"><h2>Most-reported species</h2><span class="helper">Count-day totals · Top 8</span></div>
      <div class="grid" style="grid-template-columns:minmax(0,2fr) minmax(180px,1fr);gap:10px;margin:12px 0">
        <div class="field"><label for="species-search">Search species</label><input id="species-search" type="search" placeholder="Type a species name…"></div>
        <div class="field"><label for="species-sort">Sort by</label><select id="species-sort"><option value="number">Number (most to fewest)</option><option value="species">Species (A–Z)</option><option value="number-asc">Number (fewest to most)</option></select></div>
      </div>
      ${allSpecies.length > 8 ? '<div class="actions" style="margin:0 0 14px"><button class="button secondary" id="species-see-all" type="button">See all species</button></div>' : ""}
      <div class="bar-list" id="species-main-list">${speciesHtml}</div>
      <p class="helper" id="species-directory-count" style="margin-top:10px">Showing top 8 of ${allSpecies.length} species</p>
    </article>
    <article class="card span-12 results-notes">
      <div class="eyebrow">Count notes</div><h2 style="margin-top:7px">Every observation adds up.</h2>
      <p class="empty-note">Only compiler-approved count-day records contribute to daytime totals. Nocturnal checklists are reported separately, and count-week checklists are excluded from both.</p>
      <div class="callout">${countWeekRecords} count-week checklist(s) are on file and excluded from count-day and nocturnal figures. ${nocturnalChecklistCount} nocturnal checklist(s) are reported separately. Feeder counts use the highest recorded count per species and party.</div>
      <div class="actions"><a class="button" href="#/submit">Submit observations</a></div>
    </article>
    <article class="card span-12 results-area-summary">
      <div class="section-title"><h2>Area summary</h2><span class="helper">Approved count-day records</span></div>
      <div class="table-wrap"><table><thead><tr><th>Area</th><th>Species</th><th>Birds</th><th>Reporting parties</th><th>Field observers</th><th>Day effort hours</th><th>Nocturnal hours</th><th>Day distance</th><th>Nocturnal distance</th><th>Min–max parties</th></tr></thead><tbody>${areaRows || '<tr><td colspan="10" class="empty-note">No areas are configured.</td></tr>'}</tbody></table></div>
    </article>`;
  const seeAllButton = document.getElementById("species-see-all");
  const searchInput = document.getElementById("species-search");
  const sortSelect = document.getElementById("species-sort");
  const speciesList = document.getElementById("species-main-list");
  const directoryCount = document.getElementById("species-directory-count");
  let showAllSpecies = false;
  const renderSpeciesDirectory = () => {
    if (!speciesList || !searchInput || !sortSelect) return;
    const query = searchInput.value.trim().toLocaleLowerCase();
    const sorted = [...allSpecies].filter(item => item.name.toLocaleLowerCase().includes(query));
    if (sortSelect.value === "species") sorted.sort((a,b) => a.name.localeCompare(b.name));
    else if (sortSelect.value === "number-asc") sorted.sort((a,b) => a.count-b.count || a.name.localeCompare(b.name));
    else sorted.sort((a,b) => b.count-a.count || a.name.localeCompare(b.name));
    const visible = showAllSpecies || query ? sorted : sorted.slice(0,8);
    const maxCount = Math.max(1, ...visible.map(item => item.count));
    speciesList.innerHTML = visible.length ? visible.map(item => `
      <div><div class="bar-top"><span>${escapeHtml(item.name)}</span><strong>${item.count.toLocaleString()}</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${item.count/maxCount*100}%"></div></div></div>`).join("")
      : '<p class="empty-note">No species match your search.</p>';
    if (directoryCount) {
      directoryCount.textContent = query
        ? "Showing " + visible.length + " matching species"
        : showAllSpecies ? "Showing all " + visible.length + " species" : "Showing top " + visible.length + " of " + allSpecies.length + " species";
    }
    if (seeAllButton) seeAllButton.textContent = showAllSpecies ? "Show top 8" : "See all species";
  };
  seeAllButton?.addEventListener("click", () => {
    showAllSpecies = !showAllSpecies;
    renderSpeciesDirectory();
  });
  searchInput?.addEventListener("input", renderSpeciesDirectory);
  sortSelect?.addEventListener("change", () => {
    showAllSpecies = true;
    renderSpeciesDirectory();
  });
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

function participantSignedIn(session, profile, countYear, areas, subareas, submissions, parties) {
  const email = session?.user?.email || "your account";
  const areaOptions = areas.map(area => `<option value="${area.id}">${escapeHtml(area.name)}</option>`).join("");
  const partyMap = new Map(parties.map(party => [party.id, party]));
  const areaMap = new Map(areas.map(area => [area.id, area.name]));
  const subareaMap = new Map(subareas.map(subarea => [subarea.id, subarea.name]));
  const submissionRows = submissions.length ? submissions.map(item => {
    const party = partyMap.get(item.party_id);
    const location = party ? [areaMap.get(party.area_id), subareaMap.get(party.subarea_id)].filter(Boolean).join(" · ") : "Count area";
    const label = party?.party_name || location || "Count submission";
    return `<tr><td><strong>${escapeHtml(label)}</strong><div class="helper">${escapeHtml(location)}</div></td><td>${escapeHtml(item.submission_type.replace("_", " "))}</td><td><span class="status">${escapeHtml(item.status)}</span></td><td>${new Date(item.created_at).toLocaleDateString()}</td><td>${item.status === "draft" ? `<div class="actions"><button class="button small secondary open-observations" data-submission-id="${item.id}" type="button">Enter observations</button><button class="button small submit-review" data-submission-id="${item.id}" type="button">Submit for review</button><button class="button small danger participant-delete-submission" data-submission-id="${item.id}" type="button">Delete draft</button></div><span class="helper" id="submit-message-${item.id}" role="status" aria-live="polite"></span>` : item.status === "approved" ? `<button class="button small secondary review-approved" data-submission-id="${item.id}" type="button">Review</button>` : `<span class="helper">Editing locked while under review</span>`}</td></tr>`;
  }).join("") : `<tr><td colspan="4" class="empty-note">You don't have any submissions yet. Start one below.</td></tr>`;
  return `
    <section class="page-head"><div><div class="eyebrow">Participant portal</div><h1>Welcome to the count.</h1><p class="lede">You're signed in as ${escapeHtml(email)}.</p></div><span class="pill"><span class="dot"></span> Signed in</span></section>
    <section class="grid">
      <article class="card span-8">
        <div class="section-title"><h2>Your submissions</h2><span class="helper">${submissions.length} saved</span></div>
        <div class="table-wrap participant-submissions-wrap"><table class="participant-submissions-table"><thead><tr><th>Party / area</th><th>Type</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>${submissionRows}</tbody></table></div>
        <div class="callout">Drafts are private to your account and can be completed later. They are not included in public results.</div>
      </article>
      <article class="card span-4">
        <div class="eyebrow">Account</div><h2 style="margin-top:7px">${escapeHtml(profile?.display_name || "Participant")}</h2>
        <p class="helper">${escapeHtml(email)}</p>
        <button class="button secondary" id="signout-button" type="button">Sign out</button>
        <p class="helper" id="signout-message" role="status" aria-live="polite"></p>
      </article>
      <article class="card span-12">
        <div class="eyebrow">New submission</div><h2 style="margin-top:7px">Start a count submission</h2>
        <p class="empty-note">${countYear ? `For ${escapeHtml(countYear.count_name || String(countYear.year))}. Choose the area and subarea where your party counted.` : "There is no active count year configured yet."}</p>
        <form id="new-submission-form" class="auth-form">
          <div class="field"><label for="party-name">Party name (optional)</label><input id="party-name" name="party_name" placeholder="e.g. Riverside morning team"></div>
          <div class="field"><label for="area-select">Count area</label><select id="area-select" name="area_id" required><option value="">Choose an area</option>${areaOptions}</select></div>
          <div class="field"><label for="subarea-select">Subarea</label><select id="subarea-select" name="subarea_id" required disabled><option value="">Choose an area first</option></select></div>
          <button class="button" type="submit" ${!countYear || !areas.length || !profile ? "disabled" : ""}>Create saved draft</button>
          <p class="helper" id="new-submission-message" role="status" aria-live="polite"></p>
        </form>
      </article>
    </section>`;
}


async function openObservationEditor(submissionId, countYear) {
  const supabase = window.cbcSupabase;
  app.innerHTML = '<section class="card"><p class="empty-note">Loading your checklist…</p></section>';
  const [submissionResult, checklistResult] = await Promise.all([
    supabase.from("submissions").select("id,status,submission_type,party_id").eq("id", submissionId).single(),
    supabase.from("checklists").select("id,observation_date,count_period,location_name,source_url,created_at").eq("submission_id", submissionId).order("created_at")
  ]);
  const failure = [submissionResult, checklistResult].find(result => result.error);
  if (failure) {
    app.innerHTML = `<section class="card"><h2>Couldn't open observations</h2><p class="empty-note">${escapeHtml(failure.error.message)}</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>`;
    if (readOnlyApproved) {
    document.querySelectorAll("#app input, #app select, #app textarea").forEach(control => { control.disabled = true; });
    document.querySelectorAll("#app button:not(#back-dashboard):not(.view-checklist)").forEach(button => { button.disabled = true; });
    document.querySelectorAll("#app .participant-delete-checklist").forEach(button => button.remove());
  }
  document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const submission = submissionResult.data;
  const partyResult = await supabase.from("parties")
    .select("id,subarea_id,count_year_id").eq("id", submission.party_id).single();
  if (partyResult.error) {
    app.innerHTML = `<section class="card"><h2>Could not load your count subarea</h2><p class="empty-note">${escapeHtml(partyResult.error.message)}</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>`;
    document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const party = partyResult.data;
  const partyEffortResult = await supabase.from("submission_party_counts")
    .select("minimum_parties,maximum_parties")
    .eq("submission_id", submissionId).maybeSingle();
  if (partyEffortResult.error) {
    app.innerHTML = `<section class="card"><h2>Could not load party counts</h2><p class="empty-note">${escapeHtml(partyEffortResult.error.message)}</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>`;
    document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const partyEffort = partyEffortResult.data;
  const [participantsResult, weatherResult] = await Promise.all([
    supabase.from("submission_participants").select("id,name,email,receive_final_report,sort_order").eq("submission_id", submissionId).order("sort_order"),
    supabase.from("submission_weather").select("*").eq("submission_id", submissionId).maybeSingle()
  ]);
  const extraFailure = participantsResult.error || weatherResult.error;
  if (extraFailure) {
    app.innerHTML = `<section class="card"><h2>Could not load participants or weather</h2><p class="empty-note">${escapeHtml(extraFailure.message)}</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>`;
    document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const additionalParticipants = participantsResult.data || [];
  const weather = weatherResult.data || {};
  const readOnlyApproved = submission.status === "approved";
  if (submission.status !== "draft" && !readOnlyApproved) {
    app.innerHTML = '<section class="card"><h2>This submission is read-only</h2><p class="empty-note">This submission is currently under review. You can review it again once it has been approved or returned to you.</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>';
    document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const checklists = checklistResult.data || [];
  const effortResult = await supabase.from("effort").select("*").eq("submission_id", submissionId).maybeSingle();
  if (effortResult.error) {
    app.innerHTML = `<section class="card"><h2>Could not load submission effort</h2><p class="empty-note">${escapeHtml(effortResult.error.message)}</p><button class="button secondary" id="back-dashboard" type="button">Back to submissions</button></section>`;
    document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
    return;
  }
  const effort = effortResult.data;
  const durationToInput = value => {
    if (value === null || value === undefined || value === "") return "";
    const minutes = Math.round(Number(value) * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };
  const durationFromInput = value => {
    if (!value) return null;
    const match = String(value).trim().match(/^(\d{1,3}):([0-5]\d)$/);
    return match ? Number(match[1]) + Number(match[2]) / 60 : NaN;
  };
   app.innerHTML = `
    <div class="section-title"><button class="button secondary" id="back-dashboard" type="button">← Back to submissions</button><span class="helper">Your progress is saved as you go.</span></div>
    <section class="page-head"><div><div class="eyebrow">Participant portal · ${readOnlyApproved ? "approved submission" : "draft"}</div><h1>${readOnlyApproved ? "Review your submission." : "Enter observations."}</h1><p class="lede">Keep count-day and count-week records separate. Presence-only records are saved without a numeric count.</p></div><span class="pill">${readOnlyApproved ? "Approved" : "Draft submission"}</span></section>
    ${readOnlyApproved ? '<div class="callout"><strong>This submission has been approved.</strong> You can review your observations and effort below. Approved records cannot be edited.</div>' : ""}
    <section class="grid">
      <details class="card span-12 collapse-card"><summary>Additional participants</summary>
        <div class="eyebrow">Count participants</div><h2 style="margin-top:7px">Other people who took part</h2>
        <p class="helper">Add everyone who participated in this submission. Email is optional. Select whether each person would like to receive the final count report.</p>
        <div id="additional-participant-rows">
          ${additionalParticipants.map((person,index) => `<div class="additional-participant-row card" data-participant-row style="margin:10px 0;padding:14px">
            <div class="field"><label>Name</label><input name="participant_name" type="text" maxlength="160" value="${escapeHtml(person.name)}" required></div>
            <div class="field"><label>Email (optional)</label><input name="participant_email" type="email" maxlength="254" value="${escapeHtml(person.email || "")}"></div>
            <fieldset class="field"><legend>Receive the final report?</legend><label class="check-row"><input type="radio" name="participant_report_${index}" value="yes" ${person.receive_final_report ? "checked" : ""}> Yes</label><label class="check-row"><input type="radio" name="participant_report_${index}" value="no" ${!person.receive_final_report ? "checked" : ""}> No</label></fieldset>
            <button class="button small secondary remove-additional-participant" type="button">Remove person</button>
          </div>`).join("")}
        </div>
        <div class="actions"><button class="button secondary" id="add-additional-participant" type="button">Add another participant</button><button class="button" id="save-additional-participants" type="button">Save additional participants</button><span class="helper" id="additional-participants-message" role="status" aria-live="polite"></span></div>
      </details>
      <details class="card span-12 collapse-card"><summary>Weather observations (optional)</summary>
        <div class="eyebrow">Subarea weather</div><h2 style="margin-top:7px">Weather conditions</h2>
        <p class="helper">Record conditions observed in your subarea. Leave fields blank if you do not have information. Temperatures are in °C, wind speed in km/h, and snow depth in cm.</p>
        <form id="participant-weather-form" class="auth-form">
          <div class="field"><label>Low temperature (°C)</label><input name="low_temperature_c" type="number" step="0.1" value="${weather.low_temperature_c ?? ""}"></div>
          <div class="field"><label>High temperature (°C)</label><input name="high_temperature_c" type="number" step="0.1" value="${weather.high_temperature_c ?? ""}"></div>
          <div class="field"><label>Notable temperature shifts during the day</label><textarea name="temperature_changes" rows="2">${escapeHtml(weather.temperature_changes || "")}</textarea></div>
          <div class="field"><label>Wind speed (km/h)</label><input name="wind_speed_kmh" type="number" min="0" step="0.1" value="${weather.wind_speed_kmh ?? ""}"></div>
          <div class="field"><label>Wind direction</label><input name="wind_direction" type="text" maxlength="80" placeholder="e.g. NW, shifting from W to N" value="${escapeHtml(weather.wind_direction || "")}"></div>
          <div class="field"><label>Beaufort wind scale (0–12)</label><select name="beaufort_scale"><option value="">Not recorded</option>${Array.from({length:13},(_,i)=>`<option value="${i}" ${String(weather.beaufort_scale ?? "")===String(i)?"selected":""}>${i}${[" – Calm"," – Light air"," – Light breeze"," – Gentle breeze"," – Moderate breeze"," – Fresh breeze"," – Strong breeze"," – Near gale"," – Gale"," – Strong gale"," – Storm"," – Violent storm"," – Hurricane force"][i]}</option>`).join("")}</select></div>
          <div class="field"><label>Wind notes</label><textarea name="wind_notes" rows="2" placeholder="e.g. leaves rustling, gusty in exposed areas">${escapeHtml(weather.wind_notes || "")}</textarea></div>
          <div class="field"><label>Sky and cloud cover</label><select name="sky_conditions"><option value="">Not recorded</option>${["Clear","Partly cloudy","Mostly cloudy","Overcast","Fog","Variable"].map(v=>`<option value="${v}" ${weather.sky_conditions===v?"selected":""}>${v}</option>`).join("")}</select></div>
          <div class="field"><label>Precipitation type</label><select name="precipitation_type"><option value="">None / not recorded</option>${["Rain","Snow","Sleet","Freezing rain","Mixed"].map(v=>`<option value="${v}" ${weather.precipitation_type===v?"selected":""}>${v}</option>`).join("")}</select></div>
          <div class="field"><label>Precipitation pattern</label><input name="precipitation_pattern" type="text" maxlength="160" placeholder="e.g. steady, intermittent, brief showers" value="${escapeHtml(weather.precipitation_pattern || "")}"></div>
          <div class="field"><label>Snow depth (cm)</label><input name="snow_depth_cm" type="number" min="0" step="0.5" value="${weather.snow_depth_cm ?? ""}"></div>
          <div class="field"><label>Ground cover</label><input name="ground_cover" type="text" maxlength="160" placeholder="e.g. bare, patchy snow, snow-covered, icy" value="${escapeHtml(weather.ground_cover || "")}"></div>
          <div class="field"><label>Water conditions</label><select name="water_conditions"><option value="">Not recorded</option>${["Mostly open","Partly frozen","Mostly frozen","Completely frozen","Varies by waterbody"].map(v=>`<option value="${v}" ${weather.water_conditions===v?"selected":""}>${v}</option>`).join("")}</select></div>
          <div class="field"><label>Water notes</label><textarea name="water_notes" rows="2" placeholder="Describe lakes, rivers, ponds, and wetlands">${escapeHtml(weather.water_notes || "")}</textarea></div>
          <div class="field"><label>Other weather notes</label><textarea name="additional_notes" rows="2">${escapeHtml(weather.additional_notes || "")}</textarea></div>
          <div class="actions"><button class="button" type="submit">Save weather observations</button><span class="helper" id="participant-weather-message" role="status" aria-live="polite"></span></div>
        </form>
      </details>
      <details class="card span-12 collapse-card"><summary>Effort for this submission (excluding checklist effort)</summary>
        <div class="eyebrow">Count effort</div><h2 style="margin-top:7px">Effort for this submission</h2>
        <p class="helper"><strong>Important:</strong> Do not include time or distance already entered on any checklist. Enter only additional effort for this submission. Durations use HH:MM; distances are in kilometres.</p>
        <form id="participant-party-effort-form" class="auth-form">
          <div class="field"><label for="participant-minimum-parties">Minimum simultaneous parties</label><input id="participant-minimum-parties" name="minimum_parties" type="number" min="0" step="1" value="${partyEffort?.minimum_parties ?? ""}" required></div>
          <div class="field"><label for="participant-maximum-parties">Maximum simultaneous parties</label><input id="participant-maximum-parties" name="maximum_parties" type="number" min="0" step="1" value="${partyEffort?.maximum_parties ?? ""}" required></div>
          <div class="actions"><button class="button" type="submit">Save simultaneous party counts</button><span class="helper" id="participant-party-effort-message" role="status" aria-live="polite"></span></div>
        </form>
        <form id="participant-effort-form" class="auth-form">
          <div class="field"><label>Start time</label><input name="start_time" type="time" value="${escapeHtml(effort?.start_time || "")}" required></div>
          <div class="field"><label>Stop time</label><input name="stop_time" type="time" value="${escapeHtml(effort?.stop_time || "")}" required></div>
          <div class="field"><label>Total field observers</label><input name="field_observers" type="number" min="0" step="1" value="${effort?.field_observers ?? ""}"></div>
          <div class="field"><label>Observers at feeders</label><input name="feeder_watchers" type="number" min="0" step="1" value="${effort?.feeder_watchers ?? ""}"></div>
          <div class="field"><label>Additional foot hours (HH:MM)</label><input name="foot_hours" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.foot_hours)}"></div>
          <div class="field"><label>Additional foot distance (km)</label><input name="foot_distance_km" type="number" min="0" step="0.1" value="${effort?.foot_distance_km ?? ""}"></div>
          <div class="field"><label>Additional vehicle hours (HH:MM)</label><input name="vehicle_hours" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.vehicle_hours)}"></div>
          <div class="field"><label>Additional vehicle distance (km)</label><input name="vehicle_distance_km" type="number" min="0" step="0.1" value="${effort?.vehicle_distance_km ?? ""}"></div>
          <div class="field"><label>Additional other-transport hours (HH:MM)</label><input name="other_hours" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.other_hours)}"></div>
          <div class="field"><label>Additional other-transport distance (km)</label><input name="other_distance_km" type="number" min="0" step="0.1" value="${effort?.other_distance_km ?? ""}"></div>
          <div class="field"><label>Additional feeder hours (HH:MM)</label><input name="feeder_hours" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.feeder_hours)}"></div>
          <div class="field"><label>Nocturnal hours (HH:MM)</label><input name="nocturnal_hours" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.nocturnal_hours)}"></div>
          <div class="field"><label>Nocturnal distance (km)</label><input name="nocturnal_distance_km" type="number" min="0" step="0.1" value="${effort?.nocturnal_distance_km ?? ""}"></div>
          <div class="actions"><button class="button" type="submit">Save additional effort</button><span class="helper" id="participant-effort-message" role="status" aria-live="polite"></span></div>
        </form>
      </details>
      <details class="card span-12 collapse-card"><summary>Your checklists</summary>
        <div class="table-wrap"><table><thead><tr><th>Location/Name</th><th>Date</th><th>Period</th><th>Observations</th><th></th></tr></thead><tbody id="checklist-rows">${checklists.length ? checklists.map(item => `<tr><td><strong>${escapeHtml(item.location_name || "—")}</strong></td><td>${escapeHtml(item.observation_date)}</td><td>${escapeHtml(item.count_period.replace("_"," "))}</td><td>Checklist</td><td><div class="actions"><button class="button small secondary view-checklist" data-checklist-id="${item.id}" type="button">Open</button><button class="button small secondary participant-delete-checklist" data-checklist-id="${item.id}" data-checklist-label="${escapeHtml(item.observation_date + " " + item.count_period.replace("_"," "))}" type="button">Delete</button></div></td></tr>`).join("") : '<tr><td colspan="5" class="empty-note">No checklists yet. Create one below.</td></tr>'}</tbody></table></div>
      </details>
      <details class="card span-12 collapse-card"><summary>Create a checklist</summary><div class="eyebrow">New checklist</div><h2 style="margin-top:7px">Start a list of birds</h2>
        <form id="new-checklist-form" class="auth-form">
          <div class="field"><label for="checklist-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="checklist-period" name="count_period" required><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="checklist-date">Observation date</label><input id="checklist-date" name="observation_date" type="date" value="${escapeHtml(countYear?.count_date || "")}" required></div>
          <div class="field"><label for="checklist-location">Location/Name</label><input id="checklist-location" name="location_name" type="text" maxlength="160" placeholder="e.g. Pinehurst Lake or Home feeder" required></div>
          <div class="field"><label>Duration (HH:MM)</label><input name="duration" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" required></div>
          <div class="field"><label>Distance (km)</label><input name="distance_km" type="number" min="0" step="0.1" required></div>
          <div class="field"><label>Number of observers</label><input name="observer_count" type="number" min="1" step="1" required></div>
          <div class="field"><label>Travel method</label><select name="travel_method" required><option value="">Choose a method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <div class="field"><label>Protocol (optional)</label><input name="protocol_id" type="text" placeholder="e.g. P22"></div>
          <button class="button" type="submit">Create checklist</button><p class="helper" id="checklist-message" role="status" aria-live="polite"></p>
        </form>
      </details>
      <details class="card span-12 collapse-card"><summary>Import an eBird Trip Report</summary>
        <div class="eyebrow">eBird Trip Report</div><h2 style="margin-top:7px">Import an eBird Trip Report</h2>
        <p class="helper">Paste a public or link-only eBird Trip Report URL. Every checklist will be imported separately with its own observation date and eBird location. Choose the count period and travel method that apply to this report.</p>
        <form id="participant-ebird-trip-form" class="auth-form">
          <div class="field"><label for="participant-ebird-trip-url">Trip Report URL</label><input id="participant-ebird-trip-url" name="trip_report_url" type="url" placeholder="https://ebird.org/tripreport/442051" required></div>
          <div class="field"><label for="participant-ebird-trip-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="participant-ebird-trip-period" name="count_period" required><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="participant-ebird-trip-transport">Travel method for these checklists</label><select id="participant-ebird-trip-transport" name="travel_method" required><option value="">Choose a travel method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <button class="button" type="submit">Import all report checklists</button>
          <p class="helper" id="participant-ebird-trip-message" role="status" aria-live="polite"></p>
        </form>
      </details>
      <details class="card span-12 collapse-card"><summary>Import an eBird checklist</summary>
        <div class="eyebrow">eBird import</div><h2 style="margin-top:7px">Import an eBird checklist</h2>
        <p class="helper">Enter the checklist ID from its eBird URL. The imported checklist will be added to this draft for review. Unmatched species will be reported.</p>
        <form id="participant-ebird-import-form" class="auth-form">
          <div class="field"><label for="participant-ebird-id">eBird checklist ID</label><input id="participant-ebird-id" name="checklist_id" type="text" placeholder="S123456789" pattern="S[0-9]{5,15}" required></div>
          <div class="field"><label for="participant-ebird-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="participant-ebird-period" name="count_period" required><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="participant-ebird-transport">How was this checklist recorded?</label><select id="participant-ebird-transport" name="ebird_transport_method" required><option value="">Choose a travel method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <button class="button" type="submit">Retrieve and import checklist</button>
          <p class="helper" id="participant-ebird-message" role="status" aria-live="polite"></p>
        </form>
      </details>
      <article class="card span-12">
        <div class="eyebrow">Ready to finish?</div><h2 style="margin-top:7px">Submit your completed count</h2>
        <p class="helper">When you submit, your draft will be sent to the count compiler for review and you will no longer be able to edit it unless it is returned for clarification.</p>
        <div class="actions"><button class="button" id="participant-final-submit" type="button">Submit final submission for review</button><span class="helper" id="participant-final-submit-message" role="status" aria-live="polite"></span></div>
      </article>
    </section>`;
  document.getElementById("back-dashboard")?.addEventListener("click", setupParticipantPortal);
  document.getElementById("participant-final-submit")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    const message = document.getElementById("participant-final-submit-message");
    const effortForm = document.getElementById("participant-effort-form");
    const partyForm = document.getElementById("participant-party-effort-form");
    if (!effortForm?.reportValidity() || !partyForm?.reportValidity()) {
      message.textContent = "Please complete Start Time, Stop Time, and both simultaneous party counts, then save each section before submitting.";
      return;
    }
    const [savedEffort, savedPartyCounts] = await Promise.all([
      supabase.from("effort").select("start_time,stop_time").eq("submission_id", submissionId).maybeSingle(),
      supabase.from("submission_party_counts").select("minimum_parties,maximum_parties").eq("submission_id", submissionId).maybeSingle()
    ]);
    if (savedEffort.error || savedPartyCounts.error) {
      message.textContent = "Could not verify required count effort: " + (savedEffort.error || savedPartyCounts.error).message;
      return;
    }
    if (!savedEffort.data?.start_time || !savedEffort.data?.stop_time ||
        savedPartyCounts.data?.minimum_parties == null || savedPartyCounts.data?.maximum_parties == null) {
      message.textContent = "Please save Count Effort, including Start Time, Stop Time, and Minimum and Maximum simultaneous parties, before submitting.";
      return;
    }
    if (!window.confirm("Submit this draft to the count compiler? You will not be able to edit it unless the compiler returns it for clarification.")) return;
    button.disabled = true;
    message.textContent = "Checking your checklists…";
    const { data: savedChecklists, error: checklistError } = await supabase.from("checklists").select("id").eq("submission_id", submissionId);
    if (checklistError) { message.textContent = checklistError.message; button.disabled = false; return; }
    if (!savedChecklists || savedChecklists.length === 0) { message.textContent = "Please create at least one checklist before submitting."; button.disabled = false; return; }
    message.textContent = "Submitting for compiler review…";
    const { data: updated, error: updateError } = await supabase.from("submissions").update({status:"pending"}).eq("id", submissionId).eq("status","draft").select("id,status").maybeSingle();
    if (updateError) { message.textContent = updateError.message; button.disabled = false; return; }
    if (!updated) { message.textContent = "This draft is no longer editable. Refreshing your submissions…"; await setupParticipantPortal(); return; }
    await setupParticipantPortal();
  });
  document.getElementById("participant-party-effort-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const minimum = Number(values.get("minimum_parties"));
    const maximum = Number(values.get("maximum_parties"));
    const message = document.getElementById("participant-party-effort-message");
    if (!Number.isInteger(minimum) || minimum < 0 || !Number.isInteger(maximum) || maximum < 0 || minimum > maximum) {
      message.textContent = "Enter whole numbers of zero or more. The minimum cannot exceed the maximum.";
      return;
    }
    message.textContent = "Saving party counts…";
    const { error } = await supabase.from("submission_party_counts").upsert({
      submission_id: submissionId,
      minimum_parties: minimum,
      maximum_parties: maximum
    }, {onConflict:"submission_id"});
    message.textContent = error ? "Could not save party counts: " + error.message : "Minimum and maximum party counts saved.";
  });
  const participantRows = document.getElementById("additional-participant-rows");
  const participantRowHtml = index => `<div class="additional-participant-row card" data-participant-row style="margin:10px 0;padding:14px">
    <div class="field"><label>Name</label><input name="participant_name" type="text" maxlength="160" required></div>
    <div class="field"><label>Email (optional)</label><input name="participant_email" type="email" maxlength="254"></div>
    <fieldset class="field"><legend>Receive the final report?</legend><label class="check-row"><input type="radio" name="participant_report_${index}" value="yes" checked> Yes</label><label class="check-row"><input type="radio" name="participant_report_${index}" value="no"> No</label></fieldset>
    <button class="button small secondary remove-additional-participant" type="button">Remove person</button>
  </div>`;
  document.getElementById("add-additional-participant")?.addEventListener("click", () => {
    const index = participantRows.querySelectorAll("[data-participant-row]").length + Date.now();
    participantRows.insertAdjacentHTML("beforeend", participantRowHtml(index));
  });
  participantRows?.addEventListener("click", event => {
    if (event.target.closest(".remove-additional-participant")) event.target.closest("[data-participant-row]")?.remove();
  });
  document.getElementById("save-additional-participants")?.addEventListener("click", async () => {
    const message = document.getElementById("additional-participants-message");
    const rows = [...participantRows.querySelectorAll("[data-participant-row]")];
    const records = rows.map(row => ({
      submission_id: submissionId,
      name: row.querySelector('[name="participant_name"]').value.trim(),
      email: row.querySelector('[name="participant_email"]').value.trim() || null,
      receive_final_report: row.querySelector('input[type="radio"]:checked')?.value === "yes",
      sort_order: rows.indexOf(row)
    }));
    if (records.some(row => !row.name)) { message.textContent = "Enter a name for each additional participant."; return; }
    message.textContent = "Saving participants…";
    const removed = await supabase.from("submission_participants").delete().eq("submission_id", submissionId);
    if (removed.error) { message.textContent = "Could not update participants: " + removed.error.message; return; }
    const saved = records.length ? await supabase.from("submission_participants").insert(records) : {error:null};
    message.textContent = saved.error ? "Could not save participants: " + saved.error.message : "Additional participants saved.";
  });
  document.getElementById("participant-weather-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const message = document.getElementById("participant-weather-message");
    const numericFields = ["low_temperature_c","high_temperature_c","wind_speed_kmh","beaufort_scale","snow_depth_cm"];
    const payload = {submission_id:submissionId};
    for (const field of numericFields) {
      const raw = values.get(field);
      payload[field] = raw === "" ? null : Number(raw);
      if (payload[field] !== null && !Number.isFinite(payload[field])) { message.textContent = "Check the numeric weather fields."; return; }
    }
    if (payload.low_temperature_c !== null && payload.high_temperature_c !== null && payload.low_temperature_c > payload.high_temperature_c) {
      message.textContent = "The low temperature cannot be higher than the high temperature."; return;
    }
    if (payload.wind_speed_kmh !== null && payload.wind_speed_kmh < 0 || payload.snow_depth_cm !== null && payload.snow_depth_cm < 0) {
      message.textContent = "Wind speed and snow depth cannot be negative."; return;
    }
    for (const field of ["temperature_changes","wind_direction","wind_notes","sky_conditions","precipitation_type","precipitation_pattern","ground_cover","water_conditions","water_notes","additional_notes"]) {
      payload[field] = String(values.get(field) || "").trim() || null;
    }
    message.textContent = "Saving weather observations…";
    const {error} = await supabase.from("submission_weather").upsert(payload,{onConflict:"submission_id"});
    message.textContent = error ? "Could not save weather: " + error.message : "Weather observations saved.";
  });
  document.getElementById("new-checklist-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const message = document.getElementById("checklist-message");
    message.textContent = "Creating checklist…";
    const durationMatch = String(values.get("duration") || "").trim().match(/^(\d{1,3}):([0-5]\d)$/);
    const durationHours = durationMatch ? Number(durationMatch[1]) + Number(durationMatch[2]) / 60 : NaN;
    const distanceKm = Number(values.get("distance_km"));
    const observerCount = Number(values.get("observer_count"));
    const travelMethod = String(values.get("travel_method") || "");
    if (!Number.isFinite(durationHours) || durationHours <= 0 || !Number.isFinite(distanceKm) || distanceKm < 0 ||
        !Number.isInteger(observerCount) || observerCount < 1 || !["foot", "vehicle", "other"].includes(travelMethod)) {
      message.textContent = "Enter a valid duration, distance, observer count, and travel method.";
      return;
    }
    const { data, error } = await supabase.from("checklists").insert({
      submission_id: submissionId, count_period: values.get("count_period"), observation_date: values.get("observation_date"),
      location_name: String(values.get("location_name") || "").trim(), duration_hours: durationHours, distance_km: distanceKm, observer_count: observerCount,
      travel_method: travelMethod, protocol_id: String(values.get("protocol_id") || "").trim() || null
    }).select("id").single();
    if (error) { message.textContent = error.message; return; }
    await showChecklistObservations(data.id, submissionId);
  });
  document.getElementById("participant-effort-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const message = document.getElementById("participant-effort-message");
    const payload = {start_time: values.get("start_time") || null, stop_time: values.get("stop_time") || null};
    for (const field of ["foot_hours", "vehicle_hours", "other_hours", "feeder_hours", "nocturnal_hours"]) {
      const raw = values.get(field);
      const match = raw ? String(raw).trim().match(/^(\d{1,3}):([0-5]\d)$/) : null;
      payload[field] = raw ? (match ? Number(match[1]) + Number(match[2]) / 60 : NaN) : null;
      if (Number.isNaN(payload[field])) { message.textContent = "Enter durations as HH:MM, for example 02:30."; return; }
    }
    for (const field of ["field_observers", "feeder_watchers"]) {
      const raw = values.get(field); const number = raw === "" ? null : Number(raw);
      if (number !== null && (!Number.isInteger(number) || number < 0)) { message.textContent = "Observer counts must be whole numbers of zero or more."; return; }
      payload[field] = number;
    }
    for (const field of ["foot_distance_km", "vehicle_distance_km", "other_distance_km", "nocturnal_distance_km"]) {
      const raw = values.get(field); const number = raw === "" ? null : Number(raw);
      if (number !== null && (!Number.isFinite(number) || number < 0)) { message.textContent = "Distances must be zero or greater."; return; }
      payload[field] = number;
    }
    message.textContent = "Saving additional effort…";
    const result = effort ? await supabase.from("effort").update(payload).eq("id", effort.id)
      : await supabase.from("effort").insert({...payload, party_id: submission.party_id, submission_id: submissionId});
    if (result.error) { message.textContent = result.error.message; return; }
    message.textContent = "Additional submission effort saved.";
  });
  document.getElementById("participant-ebird-import-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const message = document.getElementById("participant-ebird-message");
    const checklistId = String(values.get("checklist_id") || "").trim().toUpperCase();
    const countPeriod = String(values.get("count_period") || "");
    const transportMethod = String(values.get("ebird_transport_method") || "");

    if (!/^S\d{5,15}$/.test(checklistId)) {
      message.textContent = "Enter a valid eBird checklist ID beginning with S.";
      return;
    }
    if (!["count_day", "count_week", "nocturnal"].includes(countPeriod)) {
      message.textContent = "Choose a valid count period.";
      return;
    }
    if (!["foot", "vehicle", "other"].includes(transportMethod)) {
      message.textContent = "Choose how this checklist was recorded.";
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Retrieving checklist from eBird…";

    try {
      const { data, error } = await supabase.functions.invoke("ebird-checklist", {
        body: { checklistId, submissionId }
      });
      if (error) {
        let detail = error.message || "The eBird request failed.";
        if (error.context && typeof error.context.json === "function") {
          try {
            const responseBody = await error.context.json();
            if (responseBody?.error) detail = responseBody.error;
          } catch (_ignored) {}
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);

      const imported = data?.checklist;
      if (!imported || !Array.isArray(imported.observations)) {
        throw new Error("eBird returned an unexpected checklist format.");
      }
      if (imported.subId && imported.subId !== checklistId) {
        throw new Error("The returned checklist ID did not match the requested ID.");
      }

      const rawObservationDate = String(imported.isoObsDate || imported.obsDt || "").trim();
      const dateMatch = rawObservationDate.match(/^(\d{4}-\d{2}-\d{2})/);
      let observationDate = dateMatch ? dateMatch[1] : "";
      if (!observationDate && rawObservationDate) {
        const parsedObservationDate = new Date(rawObservationDate);
        if (Number.isFinite(parsedObservationDate.getTime())) {
          observationDate = parsedObservationDate.toISOString().slice(0, 10);
        }
      }
      const locationName = String(imported.locName || imported.loc?.name || imported.loc?.locName || "").trim();
      if (!observationDate) {
        const dateDebug = Object.entries(imported)
          .filter(([key, value]) => /date|time|obs|created|submission/i.test(key) && value !== null && value !== undefined)
          .map(([key, value]) => key + "=" + String(value).slice(0, 120))
          .join("; ");
        throw new Error("eBird date diagnostic — returned checklist fields: " + Object.keys(imported).join(", ") + ". Date-related values: " + (dateDebug || "none") + ". Please send me this complete message.");
      }
      if (!locationName) {
        const locationDebug = Object.entries(imported)
          .filter(([key, value]) => /loc|site|place|name|geo|coord/i.test(key) && value !== null && value !== undefined)
          .map(([key, value]) => key + "=" + (typeof value === "object" ? JSON.stringify(value).slice(0, 300) : String(value).slice(0, 160)))
          .join("; ");
        throw new Error("eBird location diagnostic — returned checklist fields: " + Object.keys(imported).join(", ") + ". Location-related values: " + (locationDebug || "none") + ". Please send me this complete message.");
      }

      const codes = [...new Set(imported.observations.map(item => item.speciesCode).filter(Boolean))];
      if (!codes.length) throw new Error("This checklist contains no importable species records.");

      message.textContent = "Matching eBird species to the CBC checklist…";
      const { data: matchedSpecies, error: speciesError } = await supabase
        .from("species").select("id,ebird_code,common_name").in("ebird_code", codes);
      if (speciesError) throw new Error(speciesError.message);

      const speciesMap = new Map((matchedSpecies || []).map(item => [item.ebird_code, item]));
      const matched = imported.observations.filter(item => speciesMap.has(item.speciesCode));
      const unmatched = imported.observations.filter(item => !speciesMap.has(item.speciesCode));
      if (!matched.length) {
        throw new Error("None of the eBird species codes matched the CBC species list. No checklist was created.");
      }

      const coordinates = cbcExtractChecklistCoordinates(imported, locationName);
      const sourceUrl = "https://ebird.org/checklist/" + encodeURIComponent(checklistId);
      message.textContent = "Creating the CBC checklist…";
      const { data: newChecklist, error: checklistError } = await supabase
        .from("checklists").insert({
          submission_id: submissionId,
          source_checklist_id: checklistId,
          count_period: countPeriod,
          observation_date: observationDate,
          location_name: locationName,
          ...coordinates,
          source_url: sourceUrl,
          ebird_transport_method: transportMethod,
          ebird_duration_hours: Number.isFinite(Number(imported.durationHrs)) ? Number(imported.durationHrs) : null,
          ebird_distance_km: Number.isFinite(Number(imported.effortDistanceKm)) ? Number(imported.effortDistanceKm) : null,
          ebird_observer_count: Number.isInteger(Number(imported.numObservers)) && Number(imported.numObservers) >= 0 ? Number(imported.numObservers) : null,
          ebird_protocol_id: imported.protocolId || null,
          duration_hours: Number.isFinite(Number(imported.durationHrs)) ? Number(imported.durationHrs) : null,
          distance_km: Number.isFinite(Number(imported.effortDistanceKm)) ? Number(imported.effortDistanceKm) : null,
          observer_count: Number.isInteger(Number(imported.numObservers)) && Number(imported.numObservers) >= 0 ? Number(imported.numObservers) : null,
          travel_method: transportMethod,
          protocol_id: imported.protocolId || null
        }).select("id").single();
      if (checklistError) throw new Error(checklistError.message);

      const records = matched.map(item => {
        const speciesRecord = speciesMap.get(item.speciesCode);
        const rawCount = item.howMany;
        const parsedCount = rawCount === null || rawCount === undefined || rawCount === ""
          ? NaN : Number(rawCount);
        const exactCount = Number.isInteger(parsedCount) && parsedCount > 0;
        return {
          checklist_id: newChecklist.id,
          species_id: speciesRecord.id,
          quantity: exactCount ? parsedCount : null,
          presence_only: !exactCount,
          feeder_observation: false,
          notes: !exactCount && rawCount !== null && rawCount !== undefined
            ? "eBird count requires compiler review: " + String(rawCount)
            : null
        };
      });

      const { error: insertError } = await supabase.from("observations").insert(records);
      if (insertError) {
        throw new Error("The checklist was created, but its observations could not be saved: " + insertError.message);
      }

      const notes = [];
      if (unmatched.length) notes.push(unmatched.length + " species code(s) were not found in the CBC taxonomy: " + [...new Set(unmatched.map(item => item.speciesCode))].join(", "));
      if (imported.allObsReported === false) notes.push("eBird marks this as an incomplete checklist.");
      if (records.some(item => item.presence_only)) notes.push("Some counts need compiler review.");

      message.textContent = "Imported " + records.length + " species record(s)." + (notes.length ? " Review: " + notes.join(" ") : " All species codes matched.");
      await openObservationEditor(submissionId, countYear);
    } catch (error) {
      message.textContent = error.message || "The checklist could not be imported.";
      button.disabled = false;
    }
  });
  document.getElementById("participant-ebird-trip-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const message = document.getElementById("participant-ebird-trip-message");
    const url = String(values.get("trip_report_url") || "").trim();
    const countPeriod = String(values.get("count_period") || "");
    const travelMethod = String(values.get("travel_method") || "");
    if (submission.status === "approved") {
      message.textContent = "Imports are disabled for approved submissions.";
      return;
    }
    if (!["count_day", "count_week", "nocturnal"].includes(countPeriod) ||
        !["foot", "vehicle", "other"].includes(travelMethod)) {
      message.textContent = "Choose a count period and travel method.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      message.textContent = "Looking up the Trip Report on eBird…";
      const { data, error } = await supabase.functions.invoke("ebird-trip-report", {
        body: { url, submissionId }
      });
      if (error) {
        let detail = error.message || "The Trip Report lookup failed.";
        if (error.context && typeof error.context.json === "function") {
          try {
            const responseBody = await error.context.json();
            if (responseBody?.error) detail = responseBody.error;
          } catch (_ignored) {}
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      if (!Array.isArray(data?.checklistData) || !data.checklistData.length) {
        throw new Error("eBird did not return checklist details for this Trip Report.");
      }

      const reportItems = data.checklistData.filter(item =>
        /^S\d{5,15}$/.test(String(item.subId || item.subID || ""))
      );
      if (!reportItems.length) throw new Error("No valid checklist IDs were found in the Trip Report.");

      const ids = [...new Set(reportItems.map(item => String(item.subId || item.subID).toUpperCase()))];
      const { data: existingRows, error: existingError } = await supabase
        .from("checklists")
        .select("source_checklist_id")
        .eq("submission_id", submissionId)
        .in("source_checklist_id", ids);
      if (existingError) throw new Error("Could not check for previously imported checklists: " + existingError.message);
      const existingIds = new Set((existingRows || []).map(row => row.source_checklist_id));
      const toImport = reportItems.filter(item => !existingIds.has(String(item.subId || item.subID).toUpperCase()));
      const duplicates = ids.filter(id => existingIds.has(id));

      if (!toImport.length) {
        message.textContent = "All " + ids.length + " checklist(s) in this Trip Report are already in this submission. Nothing was imported.";
        return;
      }

      let importedCount = 0;
      let speciesCount = 0;
      const failures = [];
      const reviewNotes = [];
      for (let index = 0; index < toImport.length; index++) {
        const item = toImport[index];
        const checklistId = String(item.subId || item.subID).toUpperCase();
        const observationDate = String(item.isoObsDate || "").slice(0, 10);
        const locationName = String(item.loc?.name || item.loc?.locName || "").trim();
        message.textContent = "Importing checklist " + (index + 1) + " of " + toImport.length + ": " + checklistId + "…";
        try {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(observationDate)) {
            throw new Error("Trip Report did not provide a usable observation date.");
          }
          if (!locationName) throw new Error("Trip Report did not provide a location name.");

          const { data: checklistData, error: checklistFetchError } = await supabase.functions.invoke("ebird-checklist", {
            body: { checklistId, submissionId }
          });
          if (checklistFetchError) {
            let detail = checklistFetchError.message || "The eBird checklist request failed.";
            if (checklistFetchError.context && typeof checklistFetchError.context.json === "function") {
              try {
                const responseBody = await checklistFetchError.context.json();
                if (responseBody?.error) detail = responseBody.error;
              } catch (_ignored) {}
            }
            throw new Error(detail);
          }
          if (checklistData?.error) throw new Error(checklistData.error);
          const imported = checklistData?.checklist;
          if (!imported || !Array.isArray(imported.observations)) {
            throw new Error("eBird returned an unexpected checklist format.");
          }
          if (imported.subId && imported.subId !== checklistId) {
            throw new Error("The returned checklist ID did not match the requested ID.");
          }

          const codes = [...new Set(imported.observations.map(obs => obs.speciesCode).filter(Boolean))];
          if (!codes.length) throw new Error("This checklist contains no importable species records.");
          const { data: matchedSpecies, error: speciesError } = await supabase
            .from("species").select("id,ebird_code,common_name").in("ebird_code", codes);
          if (speciesError) throw new Error(speciesError.message);
          const speciesMap = new Map((matchedSpecies || []).map(species => [species.ebird_code, species]));
          const matched = imported.observations.filter(obs => speciesMap.has(obs.speciesCode));
          const unmatched = imported.observations.filter(obs => !speciesMap.has(obs.speciesCode));
          if (!matched.length) throw new Error("No eBird species codes matched the CBC species list.");

          const coordinates = cbcExtractChecklistCoordinates(imported, item.loc, locationName);
          const duration = Number(imported.durationHrs);
          const distance = Number(imported.effortDistanceKm);
          const observers = Number(imported.numObservers);
          const sourceUrl = "https://ebird.org/checklist/" + encodeURIComponent(checklistId);
          const { data: newChecklist, error: createError } = await supabase
            .from("checklists").insert({
              submission_id: submissionId,
              source_checklist_id: checklistId,
              count_period: countPeriod,
              observation_date: observationDate,
              location_name: locationName,
              ...coordinates,
              source_url: sourceUrl,
              trip_report_url: url,
              ebird_transport_method: travelMethod,
              ebird_duration_hours: Number.isFinite(duration) ? duration : null,
              ebird_distance_km: Number.isFinite(distance) ? distance : null,
              ebird_observer_count: Number.isInteger(observers) && observers >= 0 ? observers : null,
              ebird_protocol_id: imported.protocolId || null,
              duration_hours: Number.isFinite(duration) ? duration : null,
              distance_km: Number.isFinite(distance) ? distance : null,
              observer_count: Number.isInteger(observers) && observers >= 0 ? observers : null,
              travel_method: travelMethod,
              protocol_id: imported.protocolId || null
            }).select("id").single();
          if (createError) throw new Error(createError.message);

          const records = matched.map(obs => {
            const rawCount = obs.howMany;
            const parsedCount = rawCount === null || rawCount === undefined || rawCount === "" ? NaN : Number(rawCount);
            const exactCount = Number.isInteger(parsedCount) && parsedCount > 0;
            return {
              checklist_id: newChecklist.id,
              species_id: speciesMap.get(obs.speciesCode).id,
              quantity: exactCount ? parsedCount : null,
              presence_only: !exactCount,
              feeder_observation: false,
              notes: !exactCount && rawCount !== null && rawCount !== undefined
                ? "eBird count requires compiler review: " + String(rawCount)
                : null
            };
          });
          const { error: observationError } = await supabase.from("observations").insert(records);
          if (observationError) throw new Error("Checklist saved, but observations could not be saved: " + observationError.message);

          importedCount++;
          speciesCount += records.length;
          if (unmatched.length) reviewNotes.push(checklistId + ": " + unmatched.length + " unmatched species (" + [...new Set(unmatched.map(obs => obs.speciesCode))].join(", ") + ").");
          if (imported.allObsReported === false) reviewNotes.push(checklistId + ": eBird marks this checklist incomplete.");
          if (records.some(record => record.presence_only)) reviewNotes.push(checklistId + ": one or more counts need compiler review.");
        } catch (error) {
          failures.push(checklistId + ": " + (error.message || "Import failed"));
        }
      }

      const summary = ["Imported " + importedCount + " of " + toImport.length + " new checklist(s), with " + speciesCount + " species record(s)."];
      if (duplicates.length) summary.push("Skipped " + duplicates.length + " already-imported checklist(s): " + duplicates.join(", ") + ".");
      if (failures.length) summary.push("Failed: " + failures.join(" | "));
      if (reviewNotes.length) summary.push("Review: " + reviewNotes.join(" "));
      message.textContent = summary.join(" ");
      await openObservationEditor(submissionId, countYear);
    } catch (error) {
      message.textContent = error.message || "Trip Report import failed.";
    } finally {
      button.disabled = false;
    }
  });
    document.querySelectorAll(".participant-delete-checklist").forEach(button => button.addEventListener("click", async () => {
    const label = button.dataset.checklistLabel || "this checklist";
    if (!window.confirm("Delete " + label + " and all of its observations? This cannot be undone.")) return;
    button.disabled = true;
    const { data, error } = await supabase.from("checklists").delete()
      .eq("id", button.dataset.checklistId).eq("submission_id", submissionId)
      .select("id").maybeSingle();
    if (error) {
      button.disabled = false;
      window.alert("Could not delete the checklist: " + error.message);
      return;
    }
    if (!data) {
      button.disabled = false;
      window.alert("The checklist was not deleted. It may already have been removed or you may not have permission.");
      return;
    }
    await openObservationEditor(submissionId, countYear);
  }));
  document.querySelectorAll(".view-checklist").forEach(button => button.addEventListener("click", () => showChecklistObservations(button.dataset.checklistId, submissionId)));
}

function setupSpeciesAutocomplete({input, hidden, results, includeUnusual, help, supabase}) {
  if (!input || !hidden || !results || !includeUnusual || !help) return;
  let sequence = 0;
  let activeIndex = -1;
  let matches = [];
  const close = () => {
    results.hidden = true;
    results.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
    activeIndex = -1;
  };
  const choose = item => {
    hidden.value = item.id;
    input.value = item.common_name;
    close();
    help.textContent = item.scientific_name
      ? item.common_name + " — " + item.scientific_name
      : "Selected: " + item.common_name;
  };
  const render = () => {
    results.innerHTML = matches.map((item, index) =>
      `<button type="button" class="species-suggestion${index === activeIndex ? " active" : ""}" role="option" aria-selected="${index === activeIndex}" data-index="${index}"><strong>${escapeHtml(item.common_name)}</strong>${item.scientific_name ? `<span>${escapeHtml(item.scientific_name)}</span>` : ""}</button>`
    ).join("");
    results.hidden = matches.length === 0;
    input.setAttribute("aria-expanded", matches.length ? "true" : "false");
    results.querySelectorAll(".species-suggestion").forEach(button => {
      button.addEventListener("click", () => choose(matches[Number(button.dataset.index)]));
    });
  };
  async function search() {
    const term = input.value.trim();
    hidden.value = "";
    const current = ++sequence;
    if (term.length < 2) {
      close();
      help.textContent = "Start typing at least 2 letters. Select a match from the list.";
      return;
    }
    help.textContent = "Searching…";
    const safeTerm = term.replace(/[%_(),]/g, " ").trim();
    let query = supabase.from("species")
      .select("id,common_name,scientific_name,ebird_code")
      .eq("is_active", true)
      .or(`common_name.ilike.%${safeTerm}%,scientific_name.ilike.%${safeTerm}%`)
      .order("common_name")
      .limit(50);
    if (!includeUnusual.checked) query = query.eq("is_ontario", true);
    const {data, error} = await query;
    if (current !== sequence) return;
    if (error) {
      close();
      help.textContent = "Search failed: " + error.message;
      return;
    }
    matches = data || [];
    activeIndex = -1;
    render();
    help.textContent = matches.length
      ? `${matches.length} match(es) shown${matches.length === 50 ? " (first 50)" : ""}. ${includeUnusual.checked ? "Full taxonomy" : "Ontario taxa"}.`
      : "No matches. Try another spelling or enable the expanded search.";
  }
  input.addEventListener("input", search);
  includeUnusual.addEventListener("change", search);
  input.addEventListener("keydown", event => {
    if (results.hidden) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = Math.min(activeIndex + 1, matches.length - 1);
      render();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
      render();
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      choose(matches[activeIndex]);
    } else if (event.key === "Escape") {
      close();
    }
  });
  input.addEventListener("blur", () => setTimeout(() => {
    if (!results.contains(document.activeElement)) close();
  }, 120));
  input.addEventListener("focus", () => {
    if (matches.length && !hidden.value) render();
  });
}

async function showChecklistObservations(checklistId, submissionId) {
  const supabase = window.cbcSupabase;
  const { data: checklist, error: checklistError } = await supabase.from("checklists").select("location_name,observation_date,count_period").eq("id", checklistId).single();
  if (checklistError) {
    app.innerHTML = `<section class="card"><p class="empty-note">${escapeHtml(checklistError.message)}</p><button class="button secondary" id="back-checklists" type="button">Back</button></section>`;
    document.getElementById("back-checklists")?.addEventListener("click", () => openObservationEditor(submissionId));
    return;
  }
  const { data: observations, error } = await supabase.from("observations")
    .select("id,quantity,presence_only,feeder_observation,notes,species_id")
    .eq("checklist_id", checklistId);
  if (error) {
    app.innerHTML = `<section class="card"><p class="empty-note">${escapeHtml(error.message)}</p><button class="button secondary" id="back-checklists" type="button">Back</button></section>`;
    document.getElementById("back-checklists")?.addEventListener("click", () => openObservationEditor(submissionId));
    return;
  }
  const observedIds = [...new Set((observations || []).map(item => item.species_id))];
  let observedSpecies = [];
  if (observedIds.length) {
    const speciesResult = await supabase.from("species").select("id,common_name").in("id", observedIds);
    if (speciesResult.error) {
      app.innerHTML = `<section class="card"><p class="empty-note">${escapeHtml(speciesResult.error.message)}</p><button class="button secondary" id="back-checklists" type="button">Back</button></section>`;
      document.getElementById("back-checklists")?.addEventListener("click", () => openObservationEditor(submissionId));
      return;
    }
    observedSpecies = speciesResult.data || [];
  }
  const speciesMap = new Map(observedSpecies.map(item => [item.id, item.common_name]));
  const rows = (observations || []).map(item => `
    <div class="observation-row"><div class="observation-name"><strong>${escapeHtml(speciesMap.get(item.species_id) || "Species")}</strong>
      <span class="helper">${item.presence_only ? "Presence only" : "Count: " + Number(item.quantity || 0).toLocaleString()}${item.feeder_observation ? " · Feeder" : ""}</span>
      ${item.notes ? `<span class="observation-note">${escapeHtml(item.notes)}</span>` : ""}</div></div>`).join("");
  app.innerHTML = `
    <section class="page-head observation-heading"><div><div class="eyebrow">Participant portal · checklist</div><h1>${escapeHtml(checklist.location_name || "Unnamed location")}</h1><p class="lede">${escapeHtml(checklist.observation_date)} · ${escapeHtml((checklist.count_period || "").replace("_"," "))} · Add observations below.</p></div><span class="pill">Saved checklist</span></section>
    <section class="grid observation-grid">
      <article class="card span-12 observation-entry-card">
        <div class="eyebrow">New observation</div><h2 style="margin-top:7px">Find a species</h2>
        <form id="observation-form" class="auth-form observation-form">
          <div class="field species-autocomplete"><label for="species-search">Species</label><input id="species-search" type="search" autocomplete="off" placeholder="Type a common or scientific name…" aria-autocomplete="list" aria-controls="species-suggestions" aria-expanded="false" required><input id="observation-species" type="hidden" name="species_id"><div id="species-suggestions" class="species-suggestions" role="listbox" hidden></div><span class="helper" id="species-search-help">Start typing at least 2 letters. Select a match from the list.</span></div>
          <label class="check-row"><input type="checkbox" id="include-unusual"> Include unusual and out-of-region taxa</label>
          <div class="observation-controls">
            <div class="field"><label for="observation-quantity">Exact number observed</label><input id="observation-quantity" name="quantity" type="number" min="1" step="1" value="1" inputmode="numeric"></div>
            <label class="check-row observation-check"><input type="checkbox" name="presence_only" id="presence-only"> Presence only (no count)</label>
            <label class="check-row observation-check"><input type="checkbox" name="feeder_observation"> Feeder observation</label>
          </div>
          <div class="field"><label for="observation-notes">Notes (optional)</label><textarea id="observation-notes" name="notes" rows="2" placeholder="Add any useful details…"></textarea></div>
          <button class="button" type="submit">Add to checklist</button><p class="helper" id="observation-message" role="status" aria-live="polite"></p>
        </form>
      </article>
      <article class="card span-12 observation-list-card">
        <div class="section-title"><div><div class="eyebrow">Your saved records</div><h2 style="margin-top:6px">Current checklist</h2></div><span class="helper">${(observations || []).length} observation(s)</span></div>
        <div class="observation-list">${rows || '<p class="empty-note">No species added yet. Search above to add your first observation.</p>'}</div>
        <div class="actions"><button class="button secondary" id="back-checklists" type="button">Back to checklists</button></div>
      </article>
    </section>`;
  document.getElementById("back-checklists")?.addEventListener("click", () => openObservationEditor(submissionId));
  setupSpeciesAutocomplete({
    input: document.getElementById("species-search"),
    hidden: document.getElementById("observation-species"),
    results: document.getElementById("species-suggestions"),
    includeUnusual: document.getElementById("include-unusual"),
    help: document.getElementById("species-search-help"),
    supabase
  });
  const presence = document.getElementById("presence-only");
  const quantity = document.getElementById("observation-quantity");
  presence?.addEventListener("change", () => { quantity.disabled = presence.checked; quantity.required = !presence.checked; });
  document.getElementById("observation-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const presenceOnly = values.get("presence_only") === "on";
    const qty = Number(values.get("quantity"));
    const message = document.getElementById("observation-message");
    if (!values.get("species_id")) {
      message.textContent = "Search for a species and select it from the matching list.";
      speciesSearch.focus();
      return;
    }
    if (!presenceOnly && (!Number.isInteger(qty) || qty < 1)) {
      message.textContent = "Enter a whole-number count greater than zero, or choose presence only.";
      return;
    }
    message.textContent = "Saving observation…";
    const { error: saveError } = await supabase.from("observations").insert({
      checklist_id: checklistId,
      species_id: values.get("species_id"),
      quantity: presenceOnly ? null : qty,
      presence_only: presenceOnly,
      feeder_observation: values.get("feeder_observation") === "on",
      notes: String(values.get("notes") || "").trim() || null
    });
    if (saveError) { message.textContent = saveError.message; return; }
    await showChecklistObservations(checklistId, submissionId);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

let authListenerInstalled = false;

async function setupParticipantPortal() {
  if (!window.cbcSupabase) return;
  const supabase = window.cbcSupabase;
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    app.innerHTML = `<section class="card"><p class="empty-note">Loading your participant dashboard…</p></section>`;
    const [profileResult, yearResult, areaResult, subareaResult, submissionResult] = await Promise.all([
      supabase.from("participants").select("id,display_name").eq("user_id", session.user.id).maybeSingle(),
      supabase.from("count_years").select("id,year,count_name,count_date").eq("is_active", true).maybeSingle(),
      supabase.from("areas").select("id,count_year_id,name,sort_order").order("sort_order"),
      supabase.from("subareas").select("id,area_id,name,sort_order").order("sort_order"),
      supabase.from("submissions").select("id,party_id,submission_type,status,created_at").eq("submitted_by", session.user.id).order("created_at", { ascending: false })
    ]);
    const failure = [profileResult, yearResult, areaResult, subareaResult, submissionResult].find(result => result.error);
    if (failure) {
      app.innerHTML = `<section class="card"><h2>Couldn't load your dashboard</h2><p class="empty-note">${escapeHtml(failure.error.message)}</p><button class="button secondary" id="dashboard-retry" type="button">Try again</button></section>`;
      document.getElementById("dashboard-retry")?.addEventListener("click", setupParticipantPortal);
      return;
    }
    let profile = profileResult.data;
    if (!profile) {
      const accountName = String(session.user.user_metadata?.display_name || "").trim();
      if (accountName) {
        const createdProfile = await supabase.from("participants")
          .insert({user_id: session.user.id, display_name: accountName})
          .select("id,display_name")
          .single();
        if (createdProfile.error) {
          app.innerHTML = `<section class="card"><h2>Couldn't create your participant profile</h2><p class="empty-note">${escapeHtml(createdProfile.error.message)}</p><button class="button secondary" id="dashboard-retry" type="button">Try again</button></section>`;
          document.getElementById("dashboard-retry")?.addEventListener("click", setupParticipantPortal);
          return;
        }
        profile = createdProfile.data;
      }
    }
    const countYear = yearResult.data;
    const areas = (areaResult.data || []).filter(area => !countYear || area.count_year_id === countYear.id);
    const subareas = subareaResult.data || [];
    const submissions = submissionResult.data || [];
    const partyIds = [...new Set(submissions.map(item => item.party_id))];
    let parties = [];
    if (partyIds.length) {
      const partyResult = await supabase.from("parties").select("id,party_name,area_id,subarea_id").in("id", partyIds);
      if (partyResult.error) {
        app.innerHTML = `<section class="card"><h2>Couldn't load your parties</h2><p class="empty-note">${escapeHtml(partyResult.error.message)}</p></section>`;
        return;
      }
      parties = partyResult.data || [];
    }
    app.innerHTML = participantSignedIn(session, profile, countYear, areas, subareas, submissions, parties);
    document.querySelectorAll(".open-observations").forEach(button => button.addEventListener("click", () => openObservationEditor(button.dataset.submissionId, countYear)));
  document.querySelectorAll(".review-approved").forEach(button => button.addEventListener("click", () => openObservationEditor(button.dataset.submissionId, countYear)));
    document.querySelectorAll(".participant-delete-submission").forEach(button => button.addEventListener("click", async () => {
      const submissionId = button.dataset.submissionId;
      const message = document.getElementById("submit-message-" + submissionId);
      if (!window.confirm("Permanently delete this draft and all of its checklists, observations, effort, participants, and weather? This cannot be undone.")) return;
      button.disabled = true;
      if (message) message.textContent = "Deleting draft…";
      try {
        const childDeletes = [
          ["checklists", "submission_id"],
          ["effort", "submission_id"],
          ["submission_party_counts", "submission_id"],
          ["submission_participants", "submission_id"],
          ["submission_weather", "submission_id"]
        ];
        for (const [table, column] of childDeletes) {
          const result = await supabase.from(table).delete().eq(column, submissionId);
          if (result.error) throw new Error(table + ": " + result.error.message);
        }
        const removed = await supabase.from("submissions").delete()
          .eq("id", submissionId).eq("status", "draft").select("id").maybeSingle();
        if (removed.error) throw new Error("submissions: " + removed.error.message);
        if (!removed.data) throw new Error("This submission is no longer a draft or you do not have permission to delete it.");
        await setupParticipantPortal();
      } catch (error) {
        button.disabled = false;
        if (message) message.textContent = "Could not delete draft: " + (error?.message || String(error));
      }
    }));
    document.querySelectorAll(".submit-review").forEach(button => button.addEventListener("click", async () => {
      const submissionId = button.dataset.submissionId;
      const message = document.getElementById("submit-message-" + submissionId);
      if (!window.confirm("Submit this draft to the count compiler? You will not be able to edit it unless the compiler returns it for clarification.")) return;
      button.disabled = true;
      message.textContent = "Checking your checklists…";
      const { data: checklists, error: checklistError } = await supabase.from("checklists")
        .select("id").eq("submission_id", submissionId);
      if (checklistError) {
        message.textContent = checklistError.message;
        button.disabled = false;
        return;
      }
      if (!checklists || checklists.length === 0) {
        message.textContent = "Please create at least one checklist before submitting.";
        button.disabled = false;
        return;
      }
      message.textContent = "Submitting for compiler review…";
      const { data: updated, error: updateError } = await supabase.from("submissions")
        .update({status: "pending"}).eq("id", submissionId).eq("status", "draft")
        .select("id,status").maybeSingle();
      if (updateError) {
        message.textContent = updateError.message;
        button.disabled = false;
        return;
      }
      if (!updated) {
        message.textContent = "This draft is no longer editable. Refreshing your submissions…";
        await setupParticipantPortal();
        return;
      }
      await setupParticipantPortal();
    }));
    const areaSelect = document.getElementById("area-select");
    const subareaSelect = document.getElementById("subarea-select");
    areaSelect?.addEventListener("change", () => {
      const matching = subareas.filter(item => item.area_id === areaSelect.value);
      subareaSelect.innerHTML = '<option value="">Choose a subarea</option>' + matching.map(item => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("");
      subareaSelect.disabled = matching.length === 0;
    });
    document.getElementById("new-submission-form")?.addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = document.getElementById("new-submission-message");
      const values = new FormData(form);
      const areaId = values.get("area_id");
      const subareaId = values.get("subarea_id");
      if (!profile || !countYear || !areaId || !subareaId) {
        message.textContent = "Please choose an area and subarea.";
        return;
      }
      message.textContent = "Creating your saved draft…";
      const { data: party, error: partyError } = await supabase.from("parties").insert({
        count_year_id: countYear.id,
        area_id: areaId,
        subarea_id: subareaId,
        party_name: String(values.get("party_name") || "").trim() || null,
        leader_id: profile.id
      }).select("id").single();
      if (partyError) {
        message.textContent = partyError.message;
        return;
      }
      const { error: submissionError } = await supabase.from("submissions").insert({
        party_id: party.id,
        submitted_by: session.user.id,
        submission_type: "manual",
        status: "draft"
      });
      if (submissionError) {
        message.textContent = "The party was created, but the draft could not be saved: " + submissionError.message;
        return;
      }
      await setupParticipantPortal();
    });
    document.getElementById("signout-button")?.addEventListener("click", async () => {
      const { error } = await supabase.auth.signOut();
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
      const { error } = await supabase.auth.signInWithPassword({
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
      const { data, error } = await supabase.auth.signUp({
        email: values.get("email"),
        password: values.get("password"),
        options: {
          data: { display_name: values.get("name").trim() },
          emailRedirectTo: "https://cambridgebirdcount.ca/#/submit"
        }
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
      const { error } = await supabase.auth.resetPasswordForEmail(values.get("email"), {
        redirectTo: window.location.origin + window.location.pathname + "#/submit"
      });
      message.textContent = error ? error.message : "If an account exists for that email, a password reset link has been sent.";
    });
  }
}

function adminPage() {
  return `
    <section class="page-head"><div><div class="eyebrow">Compiler workspace</div><h1>Count review.</h1><p class="lede">Review incoming submissions before they are included in the Cambridge circle totals.</p></div><span class="pill">Restricted access</span></section>
    <section class="card"><p class="empty-note">Checking your compiler access…</p></section>`;
}

function makeCompilerWindowsCollapsible() {
  app.querySelectorAll("article.card").forEach(card => {
    const heading = card.querySelector(".section-title h2, h2, .eyebrow");
    const label = heading?.textContent.trim() ||
      (card.querySelector(".stat-row") ? "Submission summary" : "Compiler tools");

    const panel = document.createElement("details");
    panel.className = card.className + " collapse-card compiler-window";
    panel.open = false;

    const summary = document.createElement("summary");
    summary.textContent = label;

    const content = document.createElement("div");
    content.className = "compiler-window-content";

    while (card.firstChild) content.appendChild(card.firstChild);
    panel.append(summary, content);
    card.replaceWith(panel);
  });
}

function makeCompilerNavigation(items) {
  const pageHead=app.querySelector(".page-head"),content=app.querySelector(".grid");if(!pageHead||!content)return;
  items.forEach((item,index)=>{const target=app.querySelector(item.selector);if(target){const navTarget=target.closest(".card")||target;navTarget.id="compiler-nav-"+index;}item.id="compiler-nav-"+index;});
  const layout=document.createElement("div");layout.className="compiler-layout";
  const sidebar=document.createElement("aside");sidebar.className="compiler-sidebar";sidebar.setAttribute("aria-label","Compiler navigation");
  sidebar.innerHTML=`<div class="compiler-sidebar-title">Workspace</div><nav>${items.filter(item=>app.querySelector("#"+item.id)).map(item=>`<a href="#${item.id}" data-target="${item.id}">${escapeHtml(item.label)}</a>`).join("")}</nav>`;
  const main=document.createElement("div");main.className="compiler-content";app.insertBefore(layout,pageHead);layout.append(sidebar,main);main.append(pageHead,content);
  sidebar.querySelectorAll("a[data-target]").forEach(link=>link.addEventListener("click",event=>{event.preventDefault();const target=document.getElementById(link.dataset.target);if(!target)return;target.scrollIntoView({behavior:"smooth",block:"start"});sidebar.querySelectorAll("a").forEach(item=>item.classList.toggle("active",item===link));}));
}


function cbcDownloadCsv(filename, rows, fields) {
  const cell = value => {
    if (value === null || value === undefined) return "";
    const valueText = String(value);
    return /[",\r\n]/.test(valueText) ? '"' + valueText.replace(/"/g, '""') + '"' : valueText;
  };
  const csv = "\uFEFF" + [fields.join(","), ...rows.map(row => fields.map(field => cell(row[field])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
async function cbcExportData(kind) {
  const status=document.getElementById("compiler-export-status");
  const buttons=[...document.querySelectorAll("[data-export-kind]")];
  buttons.forEach(b=>b.disabled=true);
  const say=message=>{if(status)status.textContent=message;};
  try {
    say("Preparing export…");
    const db=window.cbcSupabase;
    const yr=await db.from("count_years").select("id,year").eq("is_active",true).maybeSingle();
    if(yr.error)throw yr.error;
    if(!yr.data)throw new Error("No active count year.");
    const [ar,sr]=await Promise.all([db.from("areas").select("id,name").eq("count_year_id",yr.data.id),db.from("submissions").select("id,party_id,status").eq("status","approved")]);
    if(ar.error)throw ar.error;if(sr.error)throw sr.error;
    const areas=ar.data||[], areaMap=new Map(areas.map(x=>[x.id,x.name]));
    const pids=[...new Set((sr.data||[]).map(x=>x.party_id).filter(Boolean))];
    const pr=pids.length?await db.from("parties").select("id,party_name,area_id,subarea_id,count_year_id,leader_id").in("id",pids):{data:[],error:null};
    if(pr.error)throw pr.error;
    const parties=(pr.data||[]).filter(x=>x.count_year_id===yr.data.id&&areaMap.has(x.area_id));
    const partyMap=new Map(parties.map(x=>[x.id,x]));
    const submissions=(sr.data||[]).filter(x=>partyMap.has(x.party_id)), ids=submissions.map(x=>x.id);
    if(!ids.length)throw new Error("No approved submissions for the active count year.");
    const subids=[...new Set(parties.map(x=>x.subarea_id).filter(Boolean))];
    const subr=subids.length?await db.from("subareas").select("id,name").in("id",subids):{data:[],error:null};
    if(subr.error)throw subr.error;
    const subMap=new Map((subr.data||[]).map(x=>[x.id,x.name]));
    const base=id=>{const sub=submissions.find(x=>x.id===id)||{},p=partyMap.get(sub.party_id)||{};return {submission_id:id,party_name:p.party_name||"",area:areaMap.get(p.area_id)||"",subarea:subMap.get(p.subarea_id)||"",status:sub.status||""};};
    const all=async(table,select)=>{let out=[];for(let i=0;i<ids.length;i+=100){const r=await db.from(table).select(select).in("submission_id",ids.slice(i,i+100));if(r.error)throw r.error;out.push(...(r.data||[]));}return out;};
    const year=String(yr.data.year||"count");
    if(kind==="effort"){
      const [eff,cl]=await Promise.all([all("effort","*"),all("checklists","id,submission_id,count_period,observation_date,location_name,include_checklist_effort,travel_method,duration_hours,distance_km,observer_count")]);
      const fields=["record_type","submission_id","party_name","area","subarea","start_time","stop_time","field_observers","feeder_watchers","foot_hours","foot_distance_km","vehicle_hours","vehicle_distance_km","other_hours","other_distance_km","feeder_hours","nocturnal_hours","nocturnal_distance_km","checklist_id","count_period","observation_date","location_name","include_checklist_effort","travel_method","duration_hours","distance_km","observer_count"];
      const rows=eff.map(x=>({...base(x.submission_id),...x,record_type:"Submission effort"})).concat(cl.filter(x=>x.include_checklist_effort).map(x=>({...base(x.submission_id),...x,checklist_id:x.id,record_type:"Included checklist effort"})));
      cbcDownloadCsv("CBC_"+year+"_effort.csv",rows,fields);
    } else if(kind==="participants"){
      const leaders=[...new Set(parties.map(x=>x.leader_id).filter(Boolean))];
      const [leadersResult,extra]=await Promise.all([leaders.length?db.from("participants").select("id,display_name").in("id",leaders):{data:[],error:null},all("submission_participants","submission_id,name,email,receive_final_report,sort_order")]);
      if(leadersResult.error)throw leadersResult.error;
      const names=new Map((leadersResult.data||[]).map(x=>[x.id,x.display_name]));
      const rows=[];
      submissions.forEach(x=>{const p=partyMap.get(x.party_id)||{};rows.push({...base(x.id),participant_name:names.get(p.leader_id)||"Submitting participant",participant_type:"Submitting participant",email:"",receive_final_report:""});});
      extra.forEach(x=>rows.push({...base(x.submission_id),participant_name:x.name,participant_type:"Additional participant",email:x.email||"",receive_final_report:x.receive_final_report?"Yes":"No"}));
      cbcDownloadCsv("CBC_"+year+"_participants.csv",rows,["participant_name","participant_type","email","receive_final_report","party_name","area","subarea","submission_id","status"]);
    } else if(kind==="weather"){
      const weather=await all("submission_weather","*");
      const fields=["submission_id","party_name","area","subarea","low_temperature_c","high_temperature_c","temperature_changes","wind_speed_kmh","beaufort_scale","wind_direction","wind_notes","sky_conditions","precipitation_type","precipitation_pattern","snow_depth_cm","ground_cover","water_conditions","water_notes","additional_notes"];
      cbcDownloadCsv("CBC_"+year+"_weather.csv",weather.map(x=>({...base(x.submission_id),...x})),fields);
    } else if(kind==="species"){
      const cl=await all("checklists","id,submission_id,count_period,observation_date,location_name,source_checklist_id");
      const clMap=new Map(cl.map(x=>[x.id,x])), clids=cl.map(x=>x.id), obs=[];
      for(let i=0;i<clids.length;i+=100){const r=await db.from("observations").select("id,checklist_id,species_id,quantity,presence_only,feeder_observation,notes").in("checklist_id",clids.slice(i,i+100));if(r.error)throw r.error;obs.push(...(r.data||[]));}
      const spids=[...new Set(obs.map(x=>x.species_id).filter(Boolean))], species=[];
      for(let i=0;i<spids.length;i+=500){const r=await db.from("species").select("id,common_name,scientific_name,ebird_code,taxonomic_order").in("id",spids.slice(i,i+500));if(r.error)throw r.error;species.push(...(r.data||[]));}
      const sm=new Map(species.map(x=>[x.id,x]));
      const rows=obs.map(x=>{const c=clMap.get(x.checklist_id)||{},t=sm.get(x.species_id)||{};return {...base(c.submission_id),taxonomic_order:t.taxonomic_order,common_name:t.common_name||"",scientific_name:t.scientific_name||"",ebird_code:t.ebird_code||"",quantity:x.quantity,presence_only:x.presence_only,feeder_observation:x.feeder_observation,count_period:c.count_period,observation_date:c.observation_date,location_name:c.location_name,source_checklist_id:c.source_checklist_id,checklist_id:x.checklist_id,notes:x.notes||""};}).sort((a,b)=>(Number(a.taxonomic_order)||Infinity)-(Number(b.taxonomic_order)||Infinity)||a.common_name.localeCompare(b.common_name));
      cbcDownloadCsv("CBC_"+year+"_species_observations_taxonomic_order.csv",rows,["taxonomic_order","common_name","scientific_name","ebird_code","quantity","presence_only","feeder_observation","count_period","observation_date","area","subarea","party_name","location_name","source_checklist_id","submission_id","checklist_id","notes"]);
    }
    say("Export downloaded.");
  } catch(error) { say("Export failed: "+(error?.message||String(error))); }
  finally {buttons.forEach(b=>b.disabled=false);}
}

async function setupCompilerPortal() {
  const supabase = window.cbcSupabase;
  if (!supabase) {
    app.innerHTML = '<section class="card"><h2>Database unavailable</h2><p class="empty-note">The compiler workspace cannot connect to the database.</p></section>';
    return;
  }
  app.innerHTML = '<section class="card"><p class="empty-note">Checking your compiler access…</p></section>';
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    app.innerHTML = '<section class="card"><h2>Compiler sign-in required</h2><p class="empty-note">Please sign in with an authorized compiler account to view submissions.</p><a class="button" href="#/submit">Go to sign in</a></section>';
    return;
  }
  const { data: roles, error: roleError } = await supabase.from("user_roles").select("role").eq("user_id", session.user.id);
  if (roleError) {
    app.innerHTML = `<section class="card"><h2>Couldn't verify access</h2><p class="empty-note">${escapeHtml(roleError.message)}</p></section>`;
    return;
  }
  const allowed = (roles || []).some(item => item.role === "admin" || item.role === "compiler");
  if (!allowed) {
    app.innerHTML = '<section class="card"><h2>Access not authorized</h2><p class="empty-note">This account does not have compiler or administrator privileges.</p><a class="button secondary" href="#/submit">Return to participant portal</a></section>';
    return;
  }

  app.innerHTML = '<section class="card"><p class="empty-note">Loading the submission queue…</p></section>';
  const { data: submissions, error: submissionError } = await supabase.from("submissions")
    .select("id,party_id,submitted_by,submission_type,status,source_url,submitted_at,created_at")
    .order("created_at", { ascending: false });
  if (submissionError) {
    app.innerHTML = `<section class="card"><h2>Couldn't load submissions</h2><p class="empty-note">${escapeHtml(submissionError.message)}</p><button class="button secondary" id="compiler-retry" type="button">Try again</button></section>`;
    document.getElementById("compiler-retry")?.addEventListener("click", setupCompilerPortal);
    return;
  }

  const items = submissions || [];
  const submitterIds = [...new Set(items.map(item => item.submitted_by).filter(Boolean))];
  let submitterProfiles = [];
  if (submitterIds.length) {
    const result = await supabase.from("participants")
      .select("user_id,display_name")
      .in("user_id", submitterIds);
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load submitting participant names</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    submitterProfiles = result.data || [];
  }
  const submitterMap = new Map(submitterProfiles.map(person => [person.user_id, person.display_name]));
  const partyIds = [...new Set(items.map(item => item.party_id).filter(Boolean))];
  let parties = [];
  if (partyIds.length) {
    const { data, error } = await supabase.from("parties").select("id,party_name,area_id,subarea_id,count_year_id,leader_id").in("id", partyIds);
    if (error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load party details</h2><p class="empty-note">${escapeHtml(error.message)}</p></section>`;
      return;
    }
    parties = data || [];
  }
  const [areaResult, yearResult] = await Promise.all([
    supabase.from("areas").select("id,name,count_year_id").order("sort_order"),
    supabase.from("count_years").select("id,year,count_name").eq("is_active", true).maybeSingle()
  ]);
  const referenceError = areaResult.error || yearResult.error;
  if (referenceError) {
    app.innerHTML = `<section class="card"><h2>Couldn't load count areas</h2><p class="empty-note">${escapeHtml(referenceError.message)}</p></section>`;
    return;
  }
  const activeYear = yearResult.data;
  const activeAreas = (areaResult.data || []).filter(item => activeYear && item.count_year_id === activeYear.id);
  const activeAreaIds = activeAreas.map(item => item.id);
  let activeSubareas = [];
  let submissionPartyCounts = [];
  if (activeAreaIds.length) {
    const result = await supabase.from("subareas").select("id,name,area_id").in("area_id", activeAreaIds).order("sort_order");
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load subareas</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    activeSubareas = result.data || [];
  }
  const summarySubmissionIds = items.filter(item => item.status === "pending" || item.status === "approved").map(item => item.id);
  if (summarySubmissionIds.length) {
    const result = await supabase.from("submission_party_counts")
      .select("submission_id,minimum_parties,maximum_parties")
      .in("submission_id", summarySubmissionIds);
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load submitted party counts</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    submissionPartyCounts = result.data || [];
  }
  const partyMap = new Map(parties.map(item => [item.id, item]));
  const areaMap = new Map((areaResult.data || []).map(item => [item.id, item.name]));
  const subareaMap = new Map(activeSubareas.map(item => [item.id, item.name]));

  // Build a participant-by-area roster for the active count year.
  const activePartyIds = new Set(
    parties.filter(party => activeYear && party.count_year_id === activeYear.id).map(party => party.id)
  );
  const activeSubmissionItems = items.filter(item => activePartyIds.has(item.party_id));
  const activeSubmissionIds = activeSubmissionItems.map(item => item.id);
  let compilerMapChecklists = [];
  if (activeSubmissionIds.length) {
    const result = await supabase.from("checklists")
      .select("id,submission_id,observation_date,count_period,location_name,source_checklist_id,source_url,latitude,longitude,coordinate_status")
      .in("submission_id", activeSubmissionIds)
      .order("observation_date");
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load checklist map data</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    compilerMapChecklists = result.data || [];
  }
  const activeLeaderIds = [...new Set(
    parties.filter(party => activePartyIds.has(party.id)).map(party => party.leader_id).filter(Boolean)
  )];

  let primaryParticipants = [];
  if (activeLeaderIds.length) {
    const result = await supabase.from("participants")
      .select("id,display_name").in("id", activeLeaderIds);
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load participant names</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    primaryParticipants = result.data || [];
  }

  let additionalParticipants = [];
  if (activeSubmissionIds.length) {
    const result = await supabase.from("submission_participants")
      .select("id,submission_id,name,sort_order")
      .in("submission_id", activeSubmissionIds)
      .order("sort_order");
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load additional participants</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    additionalParticipants = result.data || [];
  }

  const primaryParticipantMap = new Map(
    primaryParticipants.map(person => [person.id, person.display_name])
  );
  const participantRoster = activeSubmissionItems.flatMap(item => {
    const party = partyMap.get(item.party_id);
    if (!party) return [];
    const area = areaMap.get(party.area_id) || "Area not found";
    const subarea = subareaMap.get(party.subarea_id) || "Subarea not found";
    const leaderName = primaryParticipantMap.get(party.leader_id) || "Submitting participant";
    const additional = additionalParticipants.filter(person => person.submission_id === item.id);
    return [
      {name:leaderName,kind:"Submitting participant",party:party.party_name||"—",area,subarea,status:item.status,submissionId:item.id},
      ...additional.map(person => ({name:person.name,kind:"Additional participant",party:party.party_name||"—",area,subarea,status:item.status,submissionId:item.id,participantId:person.id}))
    ];
  });
  const participantRosterRows = participantRoster.map(person => `
    <tr data-participant-name="${escapeHtml(person.name.toLowerCase())}" data-party-name="${escapeHtml(person.party.toLowerCase())}" data-area-name="${escapeHtml(person.area.toLowerCase())}">
      <td><strong>${escapeHtml(person.name)}</strong><div class="helper">${escapeHtml(person.kind)}</div></td>
      <td>${escapeHtml(person.party)}</td>
      <td>${escapeHtml(person.area)}</td>
      <td>${escapeHtml(person.subarea)}</td>
      <td><span class="status ${person.status === "approved" ? "ok" : person.status === "pending" ? "review" : ""}">${escapeHtml(person.status || "unknown")}</span></td>
      <td>${person.participantId ? `<button class="button small secondary compiler-delete-participant" data-participant-id="${person.participantId}" data-participant-name="${escapeHtml(person.name)}" type="button">Delete</button>` : "—"}</td>
    </tr>`).join("") || '<tr><td colspan="6" class="empty-note">No participant names have been recorded for the active count year yet.</td></tr>';

  const submissionMap = new Map(items.map(item => [item.id, item]));
  const submittedSubareaTotals = new Map();
  submissionPartyCounts.forEach(row => {
    const submission = submissionMap.get(row.submission_id);
    const party = submission ? partyMap.get(submission.party_id) : null;
    if (!party) return;
    const total = submittedSubareaTotals.get(party.subarea_id) || {minimum:0,maximum:0};
    total.minimum += Number(row.minimum_parties) || 0;
    total.maximum += Number(row.maximum_parties) || 0;
    submittedSubareaTotals.set(party.subarea_id, total);
  });
  const pending = items.filter(item => item.status === "pending").length;
  const drafts = items.filter(item => item.status === "draft").length;
  const approved = items.filter(item => item.status === "approved").length;
  const coverageRows = activeSubareas.length ? activeSubareas.map(subarea => {
    const total = submittedSubareaTotals.get(subarea.id) || {minimum:0,maximum:0};
    const areaName = areaMap.get(subarea.area_id) || "Area";
    return `<tr>
      <td><strong>${escapeHtml(areaName)} · ${escapeHtml(subarea.name)}</strong></td>
      <td>${total.minimum.toLocaleString()}</td>
      <td>${total.maximum.toLocaleString()}</td>
      <td>${total.minimum || total.maximum ? "Reported" : "—"}</td>
    </tr>`;
  }).join("") : '<tr><td colspan="4" class="empty-note">No subareas are configured for the active count year.</td></tr>';
  const rows = items.length ? items.map(item => {
    const party = partyMap.get(item.party_id);
    const area = party ? areaMap.get(party.area_id) : "";
    const subarea = party ? subareaMap.get(party.subarea_id) : "";
    const location = [area, subarea].filter(Boolean).join(" · ") || "Area not found";
    const label = party?.party_name || location;
    const date = item.submitted_at || item.created_at;
    return `<tr data-queue-party="${escapeHtml((party?.party_name || "").toLowerCase())}" data-queue-area="${escapeHtml(location.toLowerCase())}" data-queue-status="${escapeHtml((item.status || "unknown").toLowerCase())}"><td><strong>${escapeHtml(label)}</strong><div class="helper">${escapeHtml(location)}</div><div class="helper">Submitted by: ${escapeHtml(submitterMap.get(item.submitted_by) || "Name unavailable")}</div></td><td>${escapeHtml((item.submission_type || "unknown").replaceAll("_", " "))}</td><td><span class="status ${item.status === "approved" ? "ok" : item.status === "pending" ? "review" : ""}">${escapeHtml(item.status || "unknown")}</span></td><td>${date ? new Date(date).toLocaleDateString() : "—"}</td><td><div class="actions"><button class="button small secondary compiler-open" data-submission-id="${item.id}" type="button">Review</button>${item.status === "draft" || item.status === "approved" ? `<button class="button small secondary compiler-send-pending" data-submission-id="${item.id}" data-current-status="${item.status}" data-submission-label="${escapeHtml(label)}" type="button">Send to pending</button>` : ""}<button class="button small secondary compiler-delete" data-submission-id="${item.id}" data-submission-label="${escapeHtml(label)}" type="button">Delete</button></div><p class="helper compiler-delete-status" id="delete-status-${item.id}" role="status" aria-live="polite"></p></td></tr>`;
  }).join("") : '<tr><td colspan="5" class="empty-note">No submissions have been created yet.</td></tr>';

  app.innerHTML = `
    <section class="page-head"><div><div class="eyebrow">Compiler workspace</div><h1>Count review.</h1><p class="lede">Incoming records from participants, organized by count area and review status.</p></div><span class="pill">Authorized compiler</span></section>
    <section class="grid">
      <article class="card span-12"><div class="stat-row">
        <div class="stat"><div class="metric">${items.length}</div><div class="metric-label">All submissions</div></div>
        <div class="stat"><div class="metric">${pending}</div><div class="metric-label">Pending review</div></div>
        <div class="stat"><div class="metric">${drafts}</div><div class="metric-label">Saved drafts</div></div>
        <div class="stat"><div class="metric">${approved}</div><div class="metric-label">Approved</div></div>
      </div></article>
      <article class="card span-12">
        <div class="section-title"><div><h2>Checklist locations</h2><span class="helper">Pins are coloured by count area and subarea.</span></div></div>
        <p class="helper" id="compiler-map-summary">Loading checklist locations…</p>
        <div class="actions compiler-boundary-actions"><button class="button secondary small" id="compiler-boundary-save" type="button" disabled>Save boundary changes</button><button class="button secondary small" id="compiler-boundary-cancel" type="button" disabled>Discard unsaved edits</button><button class="button secondary small" id="compiler-boundary-labels" type="button" aria-pressed="false">Show boundary labels</button><button class="button secondary small" id="compiler-area-labels" type="button" aria-pressed="true">Hide area/subarea labels</button><span class="helper" id="compiler-boundary-status" role="status" aria-live="polite">Loading editable boundaries…</span></div>
        <p class="helper">Use the map’s draw tool to add a boundary line, the edit tool to move its vertices, or the delete tool to remove a line. The green and brown reference markers are not editable.</p>
        <div id="compiler-checklist-map" class="compiler-checklist-map" role="region" aria-label="Map of checklist locations"></div>
        <div id="compiler-map-legend" class="compiler-map-legend"></div>
        <div id="compiler-unlocated-list" class="compiler-unlocated-list"></div>
      </article>
      <article class="card span-12"><div class="section-title"><h2>Submission queue</h2><button class="button secondary" id="compiler-refresh" type="button">Refresh queue</button></div>
        <p class="helper">Use “Send to pending” to move a saved draft into the review queue, or to reopen an approved submission for review. Reopened submissions are removed from public totals until approved again.</p>
        <div class="actions"><label for="compiler-queue-sort">Sort submissions by</label><select id="compiler-queue-sort" class="input"><option value="party">Party</option><option value="area">Area</option><option value="status">Status</option></select></div>
        <div class="table-wrap"><table><thead><tr><th>Party / area</th><th>Source</th><th>Status</th><th>Created</th><th>Review</th></tr></thead><tbody id="compiler-submission-queue">${rows}</tbody></table></div>
      </article>
      <article class="card span-12">
        <div class="section-title"><div><h2>Participants by count area</h2><span class="helper">${activeYear ? escapeHtml(activeYear.count_name || String(activeYear.year)) : "No active count year"}</span></div></div>
        <p class="helper">Everyone listed on submissions for the active count year. Additional participant entries can be deleted here; submitting participant accounts are protected.</p>
        <div class="actions"><label for="compiler-participant-sort">Sort participants by</label><select id="compiler-participant-sort" class="input"><option value="name">Name</option><option value="party">Party</option><option value="area">Area</option></select></div>
        <div class="table-wrap"><table><thead><tr><th>Participant</th><th>Party / team</th><th>Area</th><th>Subarea</th><th>Submission status</th><th>Manage</th></tr></thead><tbody id="compiler-participant-roster">${participantRosterRows}</tbody></table></div>
        <p class="helper" id="compiler-participant-status" role="status" aria-live="polite"></p>
      </article>
      <article class="card span-12">
        <div class="section-title"><div><h2>Subarea party coverage</h2><span class="helper">${activeYear ? escapeHtml(activeYear.count_name || String(activeYear.year)) : "No active count year"}</span></div></div>
        <p class="helper">These totals add the minimum and maximum figures from each pending or approved participant submission in the subarea. Drafts are excluded. The public results page uses approved submissions only.</p>
        <div class="table-wrap"><table><thead><tr><th>Subarea</th><th>Minimum parties</th><th>Maximum parties</th><th>Status</th></tr></thead><tbody>${coverageRows}</tbody></table></div>
      </article>
      <article class="card span-12"><div class="section-title"><h2>Export count data</h2></div><p class="helper">Download approved records for the active count year. Species observations are sorted by eBird taxonomic order.</p><div class="actions"><button class="button secondary" data-export-kind="species" type="button">Species observations</button><button class="button secondary" data-export-kind="effort" type="button">Effort</button><button class="button secondary" data-export-kind="participants" type="button">Participants</button><button class="button secondary" data-export-kind="weather" type="button">Weather</button></div><p class="helper" id="compiler-export-status" role="status" aria-live="polite"></p></article>
      <article class="card span-12"><div class="section-title"><h2>Compiler account</h2></div><p class="empty-note">Select Review beside a submission to inspect and edit its observations.</p><button class="button secondary" id="compiler-signout" type="button">Sign out</button><p class="helper" id="compiler-message" role="status" aria-live="polite"></p></article>
    </section>`;
  const mapHost = document.getElementById("compiler-checklist-map");
  const mapSummary = document.getElementById("compiler-map-summary");
  const mapLegend = document.getElementById("compiler-map-legend");
  const locatedChecklists = compilerMapChecklists.filter(item =>
    Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude)) &&
    item.latitude !== null && item.longitude !== null
  );
  const unlocatedChecklists = compilerMapChecklists.filter(item =>
    item.latitude === null || item.longitude === null ||
    item.latitude === undefined || item.longitude === undefined
  );
  const unlocatedCount = unlocatedChecklists.length;
  const unlocatedList = document.getElementById("compiler-unlocated-list");
  if (unlocatedList) {
    if (!unlocatedChecklists.length) {
      unlocatedList.innerHTML = '<p class="helper">All checklists have coordinates.</p>';
    } else {
      const submissionPartyMap = new Map(activeSubmissionItems.map(item => [item.id, partyMap.get(item.party_id)]));
      unlocatedList.innerHTML = '<div class="section-title"><div><h3>Checklists without coordinates (' + unlocatedChecklists.length + ')</h3><span class="helper">These checklists still need a map pin. Open each eBird checklist to copy its map link, then use the coordinate recovery field in the submission review.</span></div></div>' +
        '<ul class="compiler-unlocated-items">' + unlocatedChecklists.map(checklist => {
          const party = submissionPartyMap.get(checklist.submission_id);
          const areaName = party ? areaMap.get(party.area_id) || "Area" : "Area unknown";
          const subareaName = party ? subareaMap.get(party.subarea_id) || "Subarea" : "Subarea unknown";
          const period = String(checklist.count_period || "").replaceAll("_", " ");
          const detail = [checklist.observation_date, period, areaName + " · " + subareaName].filter(Boolean).join(" · ");
          return '<li class="compiler-coordinate-row"><div><strong>' + escapeHtml(checklist.location_name || "Location not provided") + '</strong><div class="helper">' + escapeHtml(detail) + (checklist.source_checklist_id ? ' · ' + escapeHtml(checklist.source_checklist_id) : '') + '</div>' +
            '<div class="field" style="margin-top:8px"><label>Google Maps link</label><input class="compiler-coordinate-link" type="url" inputmode="url" placeholder="Paste Google Maps link here" autocomplete="off"></div><div class="field" style="margin-top:8px"><label>Or enter coordinates directly (latitude, longitude)</label><input class="compiler-coordinate-pair" type="text" inputmode="decimal" placeholder="43.33876303161779, -80.27830981710119" autocomplete="off"></div>' +
            '<div class="actions"><button class="button secondary small compiler-save-coordinates" type="button" data-checklist-id="' + escapeHtml(checklist.id) + '" data-checklist-label="' + escapeHtml(checklist.source_checklist_id || checklist.location_name || "checklist") + '">Save coordinates</button><span class="helper compiler-coordinate-message" role="status" aria-live="polite"></span></div></div>' +
            (checklist.source_url ? '<a href="' + escapeHtml(checklist.source_url) + '" target="_blank" rel="noopener noreferrer">Open eBird</a>' : '') + '</li>';
        }).join("") + '</ul>';
    }
  }
  unlocatedList?.addEventListener("click", async event => {
    const button = event.target.closest(".compiler-save-coordinates");
    if (!button || !unlocatedList.contains(button)) return;
    const row = button.closest(".compiler-coordinate-row");
    const input = row?.querySelector(".compiler-coordinate-link");
    const directInput = row?.querySelector(".compiler-coordinate-pair");
    const message = row?.querySelector(".compiler-coordinate-message");
    const rawLink = String(input?.value || "").trim();
    const rawCoordinates = String(directInput?.value || "").trim();
    if (!rawLink && !rawCoordinates) {
      if (message) message.textContent = "Enter coordinates or paste a Google Maps link first.";
      return;
    }
    let latitude, longitude;
    try {
      let pair;
      if (rawCoordinates) {
        pair = rawCoordinates.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
        if (!pair) throw new Error("Enter coordinates as latitude, longitude (for example: 43.33876303161779, -80.27830981710119).");
      } else {
        const parsedUrl = new URL(rawLink);
        const query = parsedUrl.searchParams.get("query") || parsedUrl.searchParams.get("q");
        const queryPair = query && query.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
        const pathPair = parsedUrl.pathname.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
        pair = queryPair || pathPair;
        if (!/^https?:$/.test(parsedUrl.protocol) || !/(^|\.)google\.[^/]+$/.test(parsedUrl.hostname) || !parsedUrl.pathname.toLowerCase().includes("maps")) {
          throw new Error("Please paste the Google Maps link copied from the eBird map icon.");
        }
        if (!pair) throw new Error("No latitude and longitude were found in that link.");
      }
      latitude = Number(pair[1]);
      longitude = Number(pair[2]);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new Error("The coordinates are outside valid latitude/longitude ranges.");
      }
    } catch (error) {
      if (message) message.textContent = error?.message || "Please check the coordinates or Google Maps link.";
      return;
    }
    const checklistId = button.dataset.checklistId;
    const checklistLabel = button.dataset.checklistLabel || "this checklist";
    if (!window.confirm("Save exact coordinates for " + checklistLabel + "?\\n\\nLatitude: " + latitude + "\\nLongitude: " + longitude)) return;
    button.disabled = true;
    if (message) message.textContent = "Saving exact coordinates…";
    try {
      const { data, error } = await supabase.from("checklists").update({
        latitude,
        longitude,
        coordinate_source: rawCoordinates ? "manual_entry" : "ebird_map_link",
        coordinate_status: "exact"
      }).eq("id", checklistId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("No checklist was updated. Check compiler permissions and try again.");
      if (message) message.textContent = "Coordinates saved. Refreshing map…";
      await setupCompilerPortal();
    } catch (error) {
      if (message) message.textContent = "Could not save coordinates: " + (error?.message || String(error));
      button.disabled = false;
    }
  });

  if (mapSummary) {
    mapSummary.textContent = locatedChecklists.length + " of " + compilerMapChecklists.length +
      " checklists have coordinates" + (unlocatedCount ? "; " + unlocatedCount + " still need a location pin." : ".");
  }
  if (mapHost) {
    if (typeof L === "undefined") {
      mapHost.innerHTML = '<p class="empty-note">The map library could not be loaded. Refresh the page to try again.</p>';
    } else {
      const checklistMap = L.map(mapHost, { scrollWheelZoom: false }).setView([43.36, -80.32], 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
      }).addTo(checklistMap);

      // Editable count-circle and area-boundary lines. Reference markers and checklist pins remain separate.
      const boundaryFeatureGroup = L.featureGroup().addTo(checklistMap);
      const boundaryEditStatus = document.getElementById("compiler-boundary-status");
      const boundarySaveButton = document.getElementById("compiler-boundary-save");
      const boundaryCancelButton = document.getElementById("compiler-boundary-cancel");
      const boundaryLabelsButton = document.getElementById("compiler-boundary-labels");
      const areaLabelsButton = document.getElementById("compiler-area-labels");
      let boundaryLabelsVisible = false;
      let areaLabelsVisible = true;
      const areaLabelMarkers = [];
      let boundaryRows = [];
      let boundaryChanged = false;
      let boundarySaving = false;
      const setBoundaryStatus = message => { if (boundaryEditStatus) boundaryEditStatus.textContent = message; };
      const markBoundaryChanged = () => {
        boundaryChanged = true;
        if (boundarySaveButton) boundarySaveButton.disabled = false;
        if (boundaryCancelButton) boundaryCancelButton.disabled = false;
        setBoundaryStatus("Unsaved map changes. Select Save boundary changes to keep them.");
      };
      const decodePolyline = encoded => {
        let index = 0, lat = 0, lng = 0;
        const points = [];
        const readValue = () => {
          let result = 0, shift = 0, byte;
          do {
            if (index >= encoded.length) throw new Error("Incomplete boundary geometry.");
            byte = encoded.charCodeAt(index++) - 63;
            result |= (byte & 0x1f) << shift;
            shift += 5;
          } while (byte >= 0x20);
          return (result & 1) ? ~(result >> 1) : (result >> 1);
        };
        while (index < encoded.length) {
          lat += readValue();
          lng += readValue();
          points.push([lat / 1e5, lng / 1e5]);
        }
        return points;
      };
      const validBoundaryPoints = points => Array.isArray(points) && points.length >= 2 &&
        points.every(point => Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])) &&
          Number(point[0]) >= 42 && Number(point[0]) <= 45 &&
          Number(point[1]) >= -82 && Number(point[1]) <= -78);
      const boundaryStyle = name => name === "12km Radius Circle"
        ? { color: "#b33b32", weight: 4, opacity: 0.9 }
        : { color: "#315f91", weight: 2.5, opacity: 0.85, dashArray: "7 5" };
      const bindBoundaryPopup = layer => {
        const displayName = layer._cbcBoundaryName === "12km Radius Circle" ? "12 km Count Circle" : layer._cbcBoundaryName;
        layer.unbindTooltip();
        if (layer._cbcBoundaryFeatureType === "marker") {
          layer.setIcon(markerIcon(layer._cbcBoundaryName));
          layer.bindTooltip(escapeHtml(displayName), { permanent: areaLabelsVisible, direction: "top", offset: [0, -8] });
        } else {
          layer.bindTooltip(escapeHtml(displayName), { permanent: boundaryLabelsVisible, direction: "center", className: "cbc-boundary-label", opacity: 0.96 });
        }
        layer.bindPopup("<strong>" + escapeHtml(displayName) + "</strong><br><button type=\"button\" class=\"button secondary compiler-rename-boundary\">Rename " + (layer._cbcBoundaryFeatureType === "marker" ? "marker" : "boundary") + "</button>");
        layer.off("popupopen");
        layer.on("popupopen", event => {
          const renameButton = event.popup.getElement()?.querySelector(".compiler-rename-boundary");
          renameButton?.addEventListener("click", () => {
            const currentName = layer._cbcBoundaryName || "Boundary";
            const nextName = window.prompt("Enter a name for this " + (layer._cbcBoundaryFeatureType === "marker" ? "marker" : "boundary") + ":", currentName);
            if (nextName === null) return;
            const cleanName = nextName.trim();
            if (!cleanName) { window.alert("Please enter a name."); return; }
            layer._cbcBoundaryName = cleanName;
            if (layer._cbcBoundaryFeatureType === "line") layer.setStyle(boundaryStyle(cleanName));
            bindBoundaryPopup(layer);
            layer.openPopup();
            markBoundaryChanged();
          });
        });
      };
      boundaryLabelsButton?.addEventListener("click", () => {
        boundaryLabelsVisible = !boundaryLabelsVisible;
        boundaryFeatureGroup.eachLayer(layer => bindBoundaryPopup(layer));
        boundaryLabelsButton.textContent = boundaryLabelsVisible ? "Hide boundary labels" : "Show boundary labels";
        boundaryLabelsButton.setAttribute("aria-pressed", String(boundaryLabelsVisible));
      });
      const markerIcon = name => L.divIcon({
        className: "cbc-editable-reference-icon",
        html: '<span class="' + (/^[0-9]+[a-z]$/i.test(name || "") ? "subarea" : "area") + '"></span>',
        iconSize: [18, 18], iconAnchor: [9, 9]
      });
      const addBoundaryLayer = (id, name, points) => {
        if (!validBoundaryPoints(points)) throw new Error("Invalid line coordinates for " + name);
        const layer = L.polyline(points, boundaryStyle(name)).addTo(boundaryFeatureGroup);
        layer._cbcBoundaryId = id; layer._cbcBoundaryName = name; layer._cbcBoundaryFeatureType = "line";
        bindBoundaryPopup(layer);
        return layer;
      };
      const addEditableMarker = (id, name, point) => {
        if (!validBoundaryPoints([point, point])) throw new Error("Invalid marker coordinates for " + name);
        const layer = L.marker(point, { icon: markerIcon(name) }).addTo(boundaryFeatureGroup);
        layer._cbcBoundaryId = id; layer._cbcBoundaryName = name; layer._cbcBoundaryFeatureType = "marker";
        bindBoundaryPopup(layer);
        return layer;
      };
      const renderBoundaryFeatures = rows => {
        boundaryFeatureGroup.clearLayers();
        rows.forEach(row => {
          if (row.feature_type === "marker" && row.geometry?.type === "Point") {
            addEditableMarker(row.id, row.name, [Number(row.geometry.coordinates[1]), Number(row.geometry.coordinates[0])]);
          } else if (row.geometry?.type === "LineString") {
            addBoundaryLayer(row.id, row.name, row.geometry.coordinates.map(point => [Number(point[1]), Number(point[0])]));
          }
        });
      };
      const refreshBoundaryButtons = () => {
        if (boundarySaveButton) boundarySaveButton.disabled = !boundaryChanged || boundarySaving;
        if (boundaryCancelButton) boundaryCancelButton.disabled = !boundaryChanged || boundarySaving;
      };
      const getCurrentBoundaryRows = () => {
        const rows = [];
        boundaryFeatureGroup.eachLayer(layer => {
          const id = layer._cbcBoundaryId || ("boundary-" + crypto.randomUUID());
          const name = layer._cbcBoundaryName || "New boundary";
          if (layer._cbcBoundaryFeatureType === "marker") {
            const point = layer.getLatLng();
            if (!validBoundaryPoints([[point.lat, point.lng], [point.lat, point.lng]])) throw new Error("A marker has invalid coordinates.");
            rows.push({ id, name, feature_type: "marker", geometry: { type: "Point", coordinates: [point.lng, point.lat] } });
          } else {
            const points = layer.getLatLngs().map(point => [point.lat, point.lng]);
            if (!validBoundaryPoints(points)) throw new Error("A boundary line has invalid or out-of-circle coordinates.");
            rows.push({ id, name, feature_type: "line", geometry: { type: "LineString", coordinates: points.map(point => [point[1], point[0]]) } });
          }
        });
        return rows;
      };
      try {
        const response = await fetch("./data/cbc-count-boundaries.compact.json", { cache: "no-cache" });
        if (!response.ok) throw new Error("Boundary file could not be loaded (" + response.status + ").");
        const boundaryData = await response.json();
        const baseRows = (boundaryData.features || []).filter(feature => feature.l).map((feature, index) => ({
          id: "boundary-" + (index + 1),
          name: feature.n || ("Boundary " + (index + 1)),
          feature_type: "line",
          geometry: { type: "LineString", coordinates: decodePolyline(feature.l).map(point => [point[1], point[0]]) }
        }));
        const baseMarkerRows = (boundaryData.features || []).filter(feature => Array.isArray(feature.p) && feature.p.length === 2).map((feature, index) => ({
          id: "marker-reference-" + (index + 1),
          name: feature.n || ("Reference marker " + (index + 1)),
          feature_type: "marker",
          geometry: { type: "Point", coordinates: [Number(feature.p[1]), Number(feature.p[0])] }
        }));
        const { data: savedRows, error: savedError } = await supabase.from("cbc_map_features")
          .select("id,name,feature_type,geometry").order("id");
        if (savedError) throw savedError;
        boundaryRows = savedRows || [];
        if (!boundaryRows.length) {
          const initialRows = [...baseRows, ...baseMarkerRows];
          const { data: seededRows, error: seedError } = await supabase.from("cbc_map_features")
            .upsert(initialRows.map(row => ({ ...row, updated_by: session.user.id })), { onConflict: "id" })
            .select("id,name,feature_type,geometry");
          if (seedError) throw seedError;
          boundaryRows = seededRows || initialRows;
          setBoundaryStatus("Original boundaries and area markers loaded. You can now edit them or draw additional features.");
        } else {
          const existingIds = new Set(boundaryRows.map(row => row.id));
          const missingMarkers = baseMarkerRows.filter(row => !existingIds.has(row.id));
          if (missingMarkers.length) {
            const { data: addedMarkers, error: markerSeedError } = await supabase.from("cbc_map_features")
              .upsert(missingMarkers.map(row => ({ ...row, updated_by: session.user.id })), { onConflict: "id" })
              .select("id,name,feature_type,geometry");
            if (markerSeedError) throw markerSeedError;
            boundaryRows = [...boundaryRows, ...(addedMarkers || missingMarkers)];
          }
          setBoundaryStatus("Saved boundaries and editable area markers loaded. Edit, add, or remove features, then save your changes.");
        }
        renderBoundaryFeatures(boundaryRows);
        const boundaryBounds = [];
        boundaryFeatureGroup.eachLayer(layer => {
          if (layer._cbcBoundaryFeatureType === "marker") boundaryBounds.push(layer.getLatLng());
          else boundaryBounds.push(...layer.getLatLngs());
        });
        const drawnMarkers = boundaryRows.filter(row => row.feature_type === "marker").length;
        areaLabelsButton?.addEventListener("click", () => {
          areaLabelsVisible = !areaLabelsVisible;
          boundaryFeatureGroup.eachLayer(layer => {
            if (layer._cbcBoundaryFeatureType === "marker") bindBoundaryPopup(layer);
          });
          areaLabelsButton.textContent = areaLabelsVisible ? "Hide area/subarea labels" : "Show area/subarea labels";
          areaLabelsButton.setAttribute("aria-pressed", String(areaLabelsVisible));
        });
        if (boundaryBounds.length) checklistMap.fitBounds(L.latLngBounds(boundaryBounds), { padding: [24, 24], maxZoom: 12 });
        if (mapSummary) mapSummary.textContent += " Boundary overlay: " + boundaryRows.filter(row => row.feature_type === "line").length + " editable lines and " + drawnMarkers + " editable area/subarea markers displayed.";
        if (typeof L.Control.Draw === "undefined") {
          setBoundaryStatus("Map editing tools could not be loaded. Refresh the page to try again.");
        } else {
          const drawControl = new L.Control.Draw({
            position: "topleft",
            draw: { polyline: { shapeOptions: { color: "#315f91", weight: 2.5, dashArray: "7 5" }, allowIntersection: false }, marker: { icon: markerIcon("New subarea") }, polygon: false, rectangle: false, circle: false, circlemarker: false },
            edit: { featureGroup: boundaryFeatureGroup, remove: true }
          });
          checklistMap.addControl(drawControl);
          checklistMap.on(L.Draw.Event.CREATED, event => {
            const layer = event.layer;
            const isMarker = event.layerType === "marker";
            layer._cbcBoundaryId = (isMarker ? "marker-" : "boundary-") + crypto.randomUUID();
            const enteredName = isMarker ? window.prompt("Name this area/subarea marker (for example 1b):", "New subarea") : "New boundary";
            layer._cbcBoundaryName = (enteredName || (isMarker ? "New subarea" : "New boundary")).trim();
            layer._cbcBoundaryFeatureType = isMarker ? "marker" : "line";
            if (!isMarker) layer.setStyle(boundaryStyle(layer._cbcBoundaryName));
            bindBoundaryPopup(layer);
            boundaryFeatureGroup.addLayer(layer);
            markBoundaryChanged();
          });
          checklistMap.on(L.Draw.Event.EDITED, markBoundaryChanged);
          checklistMap.on(L.Draw.Event.DELETED, markBoundaryChanged);
        }
        boundarySaveButton?.addEventListener("click", async () => {
          if (!boundaryChanged || boundarySaving) return;
          boundarySaving = true; refreshBoundaryButtons(); setBoundaryStatus("Saving boundary changes…");
          try {
            const currentRows = getCurrentBoundaryRows();
            const currentIds = currentRows.map(row => row.id);
            const removedIds = boundaryRows.map(row => row.id).filter(id => !currentIds.includes(id));
            if (currentRows.length) {
              const { error } = await supabase.from("cbc_map_features").upsert(
                currentRows.map(row => ({ ...row, updated_by: session.user.id, updated_at: new Date().toISOString() })),
                { onConflict: "id" }
              );
              if (error) throw error;
            }
            if (removedIds.length) {
              const { error } = await supabase.from("cbc_map_features").delete().in("id", removedIds);
              if (error) throw error;
            }
            boundaryRows = currentRows;
            boundaryChanged = false;
            setBoundaryStatus("Boundary changes saved.");
          } catch (saveError) {
            setBoundaryStatus("Could not save boundaries: " + (saveError.message || String(saveError)));
          } finally { boundarySaving = false; refreshBoundaryButtons(); }
        });
        boundaryCancelButton?.addEventListener("click", () => {
          if (!boundaryChanged || boundarySaving) return;
          if (!confirm("Discard all unsaved boundary edits?")) return;
          renderBoundaryFeatures(boundaryRows);
          boundaryChanged = false;
          setBoundaryStatus("Unsaved edits discarded.");
          refreshBoundaryButtons();
        });
        refreshBoundaryButtons();
      } catch (boundaryError) {
        console.error("CBC boundary overlay:", boundaryError);
        setBoundaryStatus("Boundary map unavailable: " + (boundaryError.message || "unknown error"));
        if (mapSummary) mapSummary.textContent += " Boundary overlay unavailable: " + (boundaryError.message || "unknown error");
      }
      const subareaOrder = new Map(activeSubareas.map((item, index) => [item.id, index]));
      const areaOrder = new Map(activeAreas.map((item, index) => [item.id, index]));
      const partyBySubmission = new Map(activeSubmissionItems.map(item => [item.id, partyMap.get(item.party_id)]));
      const colourFor = party => {
        const areaIndex = areaOrder.get(party?.area_id) ?? 0;
        const subIndex = subareaOrder.get(party?.subarea_id) ?? 0;
        const hue = (areaIndex * 37 + 125) % 360;
        const lightness = subIndex % 3 === 0 ? 38 : subIndex % 3 === 1 ? 52 : 64;
        return "hsl(" + hue + ", 55%, " + lightness + "%)";
      };
      const bounds = [];
      const legendEntries = new Map();
      locatedChecklists.forEach(checklist => {
        const party = partyBySubmission.get(checklist.submission_id);
        if (!party) return;
        const areaName = areaMap.get(party.area_id) || "Area not assigned";
        const subareaName = subareaMap.get(party.subarea_id) || "Subarea not assigned";
        const colour = colourFor(party);
        const point = [Number(checklist.latitude), Number(checklist.longitude)];
        bounds.push(point);
        const label = areaName + " · " + subareaName;
        legendEntries.set(label, colour);
        const popup = '<strong>' + escapeHtml(checklist.location_name || "Checklist location") + '</strong><br>' +
          escapeHtml(checklist.observation_date || "") + '<br>' + escapeHtml(label) + '<br>' +
          escapeHtml(checklist.count_period || "").replaceAll("_", " ") +
          (checklist.source_checklist_id ? '<br>' + escapeHtml(checklist.source_checklist_id) : "") +
          (checklist.source_url ? '<br><a href="' + escapeHtml(checklist.source_url) + '" target="_blank" rel="noopener noreferrer">Open eBird checklist</a>' : "");
        L.circleMarker(point, {
          radius: 8, color: colour, weight: 2, fillColor: colour, fillOpacity: 0.85
        }).addTo(checklistMap).bindPopup(popup);
      });
      if (bounds.length > 1) checklistMap.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
      else if (bounds.length === 1) checklistMap.setView(bounds[0], 14);
      if (mapLegend) mapLegend.innerHTML = [...legendEntries].map(([label, colour]) =>
        '<span class="compiler-map-legend-item"><i style="background:' + colour + '"></i>' + escapeHtml(label) + '</span>'
      ).join("");
      setTimeout(() => checklistMap.invalidateSize(), 150);
    }
  }
  makeCompilerNavigation([{label:"Overview",selector:".stat-row"},{label:"Submission queue",selector:".compiler-open"},{label:"Participants",selector:"h2:has(+ .helper)"},{label:"Subarea coverage",selector:"h2"}]);
  makeCompilerWindowsCollapsible();
  const queueSort = document.getElementById("compiler-queue-sort");
  queueSort?.addEventListener("change", () => {
    const tbody = document.getElementById("compiler-submission-queue");
    const rows = [...(tbody?.querySelectorAll("tr[data-queue-party]") || [])];
    const key = queueSort.value === "area" ? "queueArea" : queueSort.value === "status" ? "queueStatus" : "queueParty";
    rows.sort((a,b) => (a.dataset[key] || "").localeCompare(b.dataset[key] || ""));
    rows.forEach(row => tbody.appendChild(row));
  });
  const participantSort = document.getElementById("compiler-participant-sort");
  participantSort?.addEventListener("change", () => {
    const tbody = document.getElementById("compiler-participant-roster");
    const rows = [...(tbody?.querySelectorAll("tr[data-participant-name]") || [])];
    const key = participantSort.value === "party" ? "partyName" : participantSort.value === "area" ? "areaName" : "participantName";
    rows.sort((a,b) => (a.dataset[key] || "").localeCompare(b.dataset[key] || ""));
    rows.forEach(row => tbody.appendChild(row));
  });
  document.querySelectorAll(".compiler-delete-participant").forEach(button => button.addEventListener("click", async () => {
    const participantId = button.dataset.participantId;
    const participantName = button.dataset.participantName || "this additional participant";
    if (!window.confirm("Remove " + participantName + " from this submission? This will not delete a participant account or the submission.")) return;
    const status = document.getElementById("compiler-participant-status");
    button.disabled = true;
    if (status) status.textContent = "Removing " + participantName + "…";
    try {
      const result = await supabase.from("submission_participants").delete().eq("id", participantId).select("id").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("No participant entry was deleted. Check compiler permissions.");
      if (status) status.textContent = participantName + " removed.";
      await setupCompilerPortal();
    } catch (error) {
      button.disabled = false;
      if (status) status.textContent = "Could not remove participant: " + (error?.message || String(error));
    }
  }));
  document.querySelectorAll(".compiler-open").forEach(button => button.addEventListener("click", () => openCompilerSubmission(button.dataset.submissionId)));
  document.querySelectorAll(".compiler-send-pending").forEach(button => button.addEventListener("click", async () => {
    const submissionId = button.dataset.submissionId;
    const currentStatus = button.dataset.currentStatus;
    const label = button.dataset.submissionLabel || "this submission";
    const confirmation = currentStatus === "approved"
      ? "Move " + label + " from approved back to pending review? It will be removed from public count totals until it is approved again."
      : "Move " + label + " from draft to pending review?";
    if (!window.confirm(confirmation)) return;
    const status = document.getElementById("delete-status-" + submissionId);
    button.disabled = true;
    if (status) status.textContent = "Moving submission to pending…";
    const { data, error } = await supabase.from("submissions")
      .update({status:"pending"})
      .eq("id", submissionId)
      .eq("status", currentStatus)
      .select("id,status")
      .maybeSingle();
    if (error) {
      button.disabled = false;
      if (status) status.textContent = "Could not update status: " + error.message;
      return;
    }
    if (!data) {
      if (status) status.textContent = "The status changed elsewhere. Refreshing queue…";
      await setupCompilerPortal();
      return;
    }
    await setupCompilerPortal();
  }));

  document.querySelectorAll(".compiler-delete").forEach(button => button.addEventListener("click", async () => {
    const submissionId = button.dataset.submissionId;
    const label = button.dataset.submissionLabel || "this submission";
    if (!window.confirm("Permanently delete " + label + " and all checklists, observations, effort, participant details, and weather records attached to it? This cannot be undone.")) return;
    const status = document.getElementById("delete-status-" + submissionId);
    const setStatus = text => { if (status) status.textContent = text; };
    button.disabled = true;
    setStatus("Deleting submission…");
    try {
      const childDeletes = [
        ["checklists", "submission_id"],
        ["effort", "submission_id"],
        ["submission_party_counts", "submission_id"],
        ["submission_participants", "submission_id"],
        ["submission_weather", "submission_id"]
      ];
      for (const [table, column] of childDeletes) {
        setStatus("Deleting " + table + "…");
        const result = await supabase.from(table).delete().eq(column, submissionId);
        if (result.error) throw new Error(table + ": " + result.error.message);
      }
      setStatus("Deleting submission record…");
      const removed = await supabase.from("submissions").delete().eq("id", submissionId).select("id").maybeSingle();
      if (removed.error) throw new Error("submissions: " + removed.error.message);
      if (!removed.data) throw new Error("No submission was deleted. Check compiler permissions.");
      setStatus("Deleted. Refreshing queue…");
      await setupCompilerPortal();
    } catch (error) {
      button.disabled = false;
      setStatus("Deletion failed: " + (error?.message || String(error)));
    }
  }));

  document.querySelectorAll("[data-export-kind]").forEach(button => button.addEventListener("click", () => cbcExportData(button.dataset.exportKind)));
  document.getElementById("compiler-refresh")?.addEventListener("click", setupCompilerPortal);
  document.getElementById("compiler-signout")?.addEventListener("click", async () => {
    const { error } = await supabase.auth.signOut();
    const message = document.getElementById("compiler-message");
    if (error) message.textContent = error.message;
    else app.innerHTML = '<section class="card"><p class="empty-note">Signed out. <a href="#/submit">Return to sign in</a>.</p></section>';
  });
}

async function openCompilerSubmission(submissionId) {
  const supabase = window.cbcSupabase;
  app.innerHTML = '<section class="card"><p class="empty-note">Loading submission details…</p></section>';
  const [submissionResult, checklistResult] = await Promise.all([
    supabase.from("submissions").select("id,party_id,status,submission_type,source_url,compiler_notes,created_at").eq("id", submissionId).single(),
    supabase.from("checklists").select("id,observation_date,count_period,location_name,source_url,trip_report_url,source_checklist_id,latitude,longitude,coordinate_source,coordinate_status,duration_hours,distance_km,observer_count,protocol_id,travel_method,include_checklist_effort").eq("submission_id", submissionId).order("observation_date")
  ]);
  const failure = submissionResult.error || checklistResult.error;
  if (failure) {
    app.innerHTML = `<section class="card"><h2>Couldn't open submission</h2><p class="empty-note">${escapeHtml(failure.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const submission = submissionResult.data;
  const queueResult = await supabase.from("submissions").select("id,created_at").order("created_at", { ascending: false });
  const reviewQueue = queueResult.error ? [] : (queueResult.data || []);
  const currentQueueIndex = reviewQueue.findIndex(item => item.id === submissionId);
  const previousSubmissionId = currentQueueIndex > 0 ? reviewQueue[currentQueueIndex - 1].id : null;
  const nextSubmissionId = currentQueueIndex >= 0 && currentQueueIndex < reviewQueue.length - 1 ? reviewQueue[currentQueueIndex + 1].id : null;
  const partyResult = await supabase.from("parties")
    .select("id,party_name,area_id,subarea_id").eq("id", submission.party_id).single();
  if (partyResult.error) {
    app.innerHTML = `<section class="card"><h2>Couldn't load reporting party</h2><p class="empty-note">${escapeHtml(partyResult.error.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const party = partyResult.data;
  const additionalParticipantsResult = await supabase.from("submission_participants")
    .select("id,name,sort_order").eq("submission_id", submissionId).order("sort_order");
  if (additionalParticipantsResult.error) {
    app.innerHTML = `<section class="card"><h2>Couldn't load additional participants</h2><p class="empty-note">${escapeHtml(additionalParticipantsResult.error.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const additionalParticipants = additionalParticipantsResult.data || [];
  const [compilerAreasResult, compilerSubareasResult] = await Promise.all([
    supabase.from("areas").select("id,name,count_year_id,sort_order").order("sort_order"),
    supabase.from("subareas").select("id,name,area_id,sort_order").order("sort_order")
  ]);
  const locationFailure = compilerAreasResult.error || compilerSubareasResult.error;
  if (locationFailure) {
    app.innerHTML = `<section class="card"><h2>Couldn't load count areas</h2><p class="empty-note">${escapeHtml(locationFailure.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const compilerAreas = compilerAreasResult.data || [];
  const compilerSubareas = compilerSubareasResult.data || [];
  const effortResult = await supabase.from("effort").select("*").eq("submission_id", submissionId).maybeSingle();
  if (effortResult.error) {
    app.innerHTML = `<section class="card"><h2>Couldn't load effort details</h2><p class="empty-note">${escapeHtml(effortResult.error.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const effort = effortResult.data;
  const durationToInput = value => {
    if (value === null || value === undefined || value === "") return "";
    const minutes = Math.round(Number(value) * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };
  const durationFromInput = value => {
    if (!value) return null;
    const match = String(value).trim().match(/^(\d{1,3}):([0-5]\d)$/);
    return match ? Number(match[1]) + Number(match[2]) / 60 : NaN;
  };
  const checklists = checklistResult.data || [];
  const observationResults = await Promise.all(checklists.map(checklist =>
    supabase.from("observations").select("id,checklist_id,species_id,quantity,presence_only,feeder_observation,notes").eq("checklist_id", checklist.id)
  ));
  const observationFailure = observationResults.find(result => result.error);
  if (observationFailure) {
    app.innerHTML = `<section class="card"><h2>Couldn't load observations</h2><p class="empty-note">${escapeHtml(observationFailure.error.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const observations = observationResults.flatMap(result => result.data || []);
  const speciesIds = [...new Set(observations.map(item => item.species_id))];
  let species = [];
  if (speciesIds.length) {
    const result = await supabase.from("species").select("id,common_name,scientific_name").in("id", speciesIds);
    if (result.error) {
      app.innerHTML = `<section class="card"><h2>Couldn't load species names</h2><p class="empty-note">${escapeHtml(result.error.message)}</p></section>`;
      return;
    }
    species = result.data || [];
  }
  const speciesMap = new Map(species.map(item => [item.id, item.common_name]));
  const checklistSections = checklists.map(checklist => {
    const rows = observations.filter(item => item.checklist_id === checklist.id);
    const body = rows.length ? rows.map(item => `
      <tr>
        <td><strong>${escapeHtml(speciesMap.get(item.species_id) || "Unknown species")}</strong></td>
        <td><input class="compiler-quantity" type="number" min="1" step="1" value="${item.quantity ?? 1}" ${item.presence_only ? "disabled" : ""} aria-label="Quantity"></td>
        <td><input class="compiler-presence" type="checkbox" ${item.presence_only ? "checked" : ""} aria-label="Presence only"></td>
        <td><input class="compiler-feeder" type="checkbox" ${item.feeder_observation ? "checked" : ""} aria-label="Feeder observation"></td>
        <td><input class="compiler-notes" type="text" value="${escapeHtml(item.notes || "")}" aria-label="Observation notes"></td>
        <td><button class="button small secondary compiler-save-observation" data-observation-id="${item.id}" type="button">Save</button></td>
      </tr>`).join("") : '<tr><td colspan="6" class="empty-note">No observations on this checklist.</td></tr>';
    return `
      <article class="card span-12 compiler-checklist" data-checklist-id="${checklist.id}">
        <div class="section-title"><div><h2>${escapeHtml(checklist.location_name || "Location not provided")} · ${escapeHtml(checklist.observation_date)} · ${escapeHtml((checklist.count_period || "").replaceAll("_"," "))}</h2><span class="helper">${rows.length} observation(s)</span></div>
          ${checklist.source_url ? `<a href="${escapeHtml(checklist.source_url)}" target="_blank" rel="noopener noreferrer">Source checklist</a>` : ""}
          ${checklist.trip_report_url ? `<a href="${escapeHtml(checklist.trip_report_url)}" target="_blank" rel="noopener noreferrer">Trip report</a>` : ""}
        </div>
        <form class="auth-form compiler-checklist-effort-form" data-checklist-id="${checklist.id}">
          <div class="eyebrow">${checklist.source_checklist_id ? "eBird checklist " + escapeHtml(checklist.source_checklist_id) : "Checklist details and effort"}</div>
          <div class="form-grid">
            <div class="field"><label>Checklist title / location</label><input name="location_name" type="text" maxlength="160" value="${escapeHtml(checklist.location_name || "")}" required></div>
            <div class="field"><label>Checklist type</label><select name="count_period" required><option value="count_day" ${checklist.count_period === "count_day" ? "selected" : ""}>Count Day</option><option value="count_week" ${checklist.count_period === "count_week" ? "selected" : ""}>Count Week</option><option value="nocturnal" ${checklist.count_period === "nocturnal" ? "selected" : ""}>Nocturnal / Owling</option></select></div>
            <div class="field"><label>Duration (HH:MM)</label><input name="duration" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${escapeHtml(durationToInput(checklist.duration_hours))}" required></div>
            <div class="field"><label>Distance (km)</label><input name="distance_km" type="number" min="0" step="0.1" value="${checklist.distance_km ?? ""}" required></div>
            <div class="field"><label>Number of observers</label><input name="observer_count" type="number" min="0" step="1" value="${checklist.observer_count ?? ""}"></div>
            <div class="field"><label>Travel method</label><select name="travel_method" required><option value="">Choose a method</option><option value="foot" ${checklist.travel_method === "foot" ? "selected" : ""}>On foot</option><option value="vehicle" ${checklist.travel_method === "vehicle" ? "selected" : ""}>By vehicle</option><option value="other" ${checklist.travel_method === "other" ? "selected" : ""}>Other</option></select></div>
            <div class="field"><label>Protocol (optional)</label><input name="protocol_id" type="text" value="${escapeHtml(checklist.protocol_id || "")}"></div>
          </div>
          <div class="actions"><button class="button secondary small" type="submit">Save checklist details and effort</button><span class="helper compiler-checklist-effort-message" role="status" aria-live="polite"></span></div>
        </form>
        <label class="check-row" style="margin:0 0 14px"><input class="compiler-include-checklist-effort" type="checkbox" data-checklist-id="${checklist.id}" ${checklist.include_checklist_effort ? "checked" : ""}> Include this checklist&#39;s effort in count totals</label>${checklist.source_checklist_id && (checklist.latitude == null || checklist.longitude == null) ? `<div class="compiler-coordinate-entry" style="margin:0 0 14px;padding:12px;border:1px solid var(--line);border-radius:10px;background:#fffdf6"><strong>Recover exact coordinates</strong><p class="helper">Open the eBird checklist, copy the link from its map icon, and paste it below.</p><div class="field"><label>Google Maps link</label><input class="compiler-coordinate-link" type="url" inputmode="url" placeholder="https://www.google.com/maps/search/?api=1&query=43.123,-80.456" autocomplete="off"></div><div class="field"><label>Or enter coordinates directly (latitude, longitude)</label><input class="compiler-coordinate-pair" type="text" inputmode="decimal" placeholder="43.33876303161779, -80.27830981710119" autocomplete="off"></div><div class="actions"><button class="button secondary small compiler-save-coordinates" type="button" data-checklist-id="${checklist.id}">Save coordinates</button><span class="helper compiler-coordinate-message" role="status" aria-live="polite"></span></div></div>` : checklist.source_checklist_id ? `<p class="helper" style="margin:0 0 12px">Coordinates: ${Number(checklist.latitude).toFixed(5)}, ${Number(checklist.longitude).toFixed(5)}${checklist.coordinate_status === "approximate" ? " (approximate)" : checklist.coordinate_status === "exact" ? " (exact)" : ""}</p>` : ""}<button class="button secondary small compiler-delete-checklist" type="button" data-checklist-id="${checklist.id}" data-checklist-label="${escapeHtml(checklist.source_checklist_id || checklist.source_url || (checklist.observation_date + " checklist"))}">${checklist.source_checklist_id ? "Delete imported eBird checklist" : "Delete checklist"}</button>
        <div class="table-wrap"><table><thead><tr><th>Species</th><th>Count</th><th>Presence only</th><th>Feeder</th><th>Notes</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
        <details class="compiler-add-observation">
          <summary class="button secondary small">Add species observation</summary>
          <form class="auth-form compiler-observation-form" data-checklist-id="${checklist.id}">
            <div class="field species-autocomplete"><label>Species</label><input class="compiler-species-search" type="search" autocomplete="off" placeholder="Type a common or scientific name…" aria-autocomplete="list" required><input class="compiler-species-select" type="hidden" name="species_id"><div class="compiler-species-suggestions species-suggestions" role="listbox" hidden></div><span class="helper compiler-species-help">Start typing at least 2 letters. Select a match from the list.</span></div>
            <label class="check-row"><input class="compiler-include-unusual" type="checkbox"> Include unusual and out-of-region taxa</label>
            <div class="observation-controls">
              <div class="field"><label>Exact number observed</label><input class="compiler-new-quantity" name="quantity" type="number" min="1" step="1" value="1"></div>
              <label class="check-row observation-check"><input class="compiler-new-presence" name="presence_only" type="checkbox"> Presence only</label>
              <label class="check-row observation-check"><input name="feeder_observation" type="checkbox"> Feeder observation</label>
            </div>
            <div class="field"><label>Notes (optional)</label><textarea name="notes" rows="2" placeholder="Add any useful details…"></textarea></div>
            <button class="button" type="submit">Add to checklist</button><p class="helper compiler-add-message" role="status" aria-live="polite"></p>
          </form>
        </details>
      </article>`;
  }).join("");
  const activeYearResult = await supabase.from("count_years").select("id,count_date").eq("is_active", true).maybeSingle();
  const activeCountYear = activeYearResult.data;
  const [compilerPartyEffortResult, compilerParticipantsResult, compilerWeatherResult] = await Promise.all([
    supabase.from("submission_party_counts").select("minimum_parties,maximum_parties").eq("submission_id", submissionId).maybeSingle(),
    supabase.from("submission_participants").select("name,email,receive_final_report,sort_order").eq("submission_id", submissionId).order("sort_order"),
    supabase.from("submission_weather").select("*").eq("submission_id", submissionId).maybeSingle()
  ]);
  if (compilerParticipantsResult.error || compilerWeatherResult.error) {
    const detailError = compilerParticipantsResult.error || compilerWeatherResult.error;
    app.innerHTML = `<section class="card"><h2>Could not load participant or weather details</h2><p class="empty-note">${escapeHtml(detailError.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const compilerParticipants = compilerParticipantsResult.data || [];
  const compilerWeather = compilerWeatherResult.data || {};
  if (compilerPartyEffortResult.error) {
    app.innerHTML = `<section class="card"><h2>Could not load subarea party counts</h2><p class="empty-note">${escapeHtml(compilerPartyEffortResult.error.message)}</p><button class="button secondary" id="compiler-back" type="button">Back to queue</button></section>`;
    document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
    return;
  }
  const compilerPartyEffort = compilerPartyEffortResult.data;
  const defaultChecklistDate = activeCountYear?.count_date || "";
  app.innerHTML = `
    <section class="page-head"><div><div class="eyebrow">Compiler review · ${escapeHtml(submission.status)}</div><h1>Submission details.</h1><p class="lede">Review the source records and make corrections where needed. Changes are saved to the database.</p></div><div class="actions compiler-review-nav"><button class="button secondary" id="compiler-dashboard" type="button">Dashboard</button><button class="button secondary" id="compiler-previous" type="button" ${previousSubmissionId ? "" : "disabled"}>Previous</button><button class="button secondary" id="compiler-next" type="button" ${nextSubmissionId ? "" : "disabled"}>Next</button></div></section>
    <section class="grid">
      <article class="card span-12">
        <div class="eyebrow">Submission information</div><h2 style="margin-top:7px">Title and count location</h2>
        <p class="helper">The compiler can correct the submission title, area, and subarea. Changing the area will update the available subareas.</p>
        <form id="compiler-submission-location-form" class="auth-form">
          <div class="field"><label for="compiler-submission-title">Submission title</label><input id="compiler-submission-title" name="party_name" type="text" value="${escapeHtml(party.party_name || "")}" placeholder="e.g. Riverside morning team"></div>
          <div class="field"><label for="compiler-submission-area">Area</label><select id="compiler-submission-area" name="area_id" required><option value="">Choose an area</option>${compilerAreas.map(area => `<option value="${area.id}" ${area.id === party.area_id ? "selected" : ""}>${escapeHtml(area.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="compiler-submission-subarea">Subarea</label><select id="compiler-submission-subarea" name="subarea_id" required><option value="">Choose a subarea</option>${compilerSubareas.filter(item => item.area_id === party.area_id).map(item => `<option value="${item.id}" ${item.id === party.subarea_id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></div>
          <div class="actions"><button class="button" type="submit">Save submission information</button><span class="helper" id="compiler-submission-location-message" role="status" aria-live="polite"></span></div>
        </form>
      </article>
      <article class="card span-12">
        <div class="eyebrow">Participant details</div><h2 style="margin-top:7px">Additional participants</h2>
        <p class="helper">Edit the other people included in this party's submission, excluding the submitting participant. Enter one name per line. Leave the box empty if there are no additional participants.</p>
        <form id="compiler-additional-participants-form" class="auth-form">
          <div class="field"><label for="compiler-additional-participant-names">Participant names</label><textarea id="compiler-additional-participant-names" name="participant_names" rows="5" placeholder="One participant name per line">${escapeHtml(additionalParticipants.map(person => person.name).join("\n"))}</textarea></div>
          <div class="actions"><button class="button" type="submit">Save additional participants</button><span class="helper" id="compiler-additional-participants-message" role="status" aria-live="polite"></span></div>
        </form>
      </article>
      ${checklistSections || '<article class="card span-12"><p class="empty-note">No checklists have been added to this submission.</p></article>'}
      <article class="card span-12">
        <div class="eyebrow">Count effort</div><h2 style="margin-top:7px">Additional submission effort (excluding checklist effort)</h2>
        <p class="helper">Review effort not already reported on individual checklists. Do not duplicate checklist time or distance. All duration fields are entered as <strong>HH:MM</strong> (hours:minutes), for example 02:30. Distances are in kilometres.</p>
        <form id="compiler-party-effort-form" class="auth-form">
          <div class="field"><label for="compiler-minimum-parties">Minimum simultaneous parties</label><input id="compiler-minimum-parties" name="minimum_parties" type="number" min="0" step="1" value="${compilerPartyEffort?.minimum_parties ?? ""}" required></div>
          <div class="field"><label for="compiler-maximum-parties">Maximum simultaneous parties</label><input id="compiler-maximum-parties" name="maximum_parties" type="number" min="0" step="1" value="${compilerPartyEffort?.maximum_parties ?? ""}" required></div>
          <div class="actions"><button class="button" type="submit">Save simultaneous party counts</button><span class="helper" id="compiler-party-effort-message" role="status" aria-live="polite"></span></div>
        </form>
        <form id="compiler-effort-form" class="auth-form">
          <div class="field"><label for="effort-start-time">Start time</label><input id="effort-start-time" name="start_time" type="time" value="${escapeHtml(effort?.start_time || "")}" required></div>
          <div class="field"><label for="effort-stop-time">Stop time</label><input id="effort-stop-time" name="stop_time" type="time" value="${escapeHtml(effort?.stop_time || "")}" required></div>
          <div class="field"><label for="effort-field-observers">Total field observers</label><input id="effort-field-observers" name="field_observers" type="number" min="0" step="1" value="${effort?.field_observers ?? ""}"></div>
          <div class="field"><label for="effort-feeder-watchers">Observers at feeders</label><input id="effort-feeder-watchers" name="feeder_watchers" type="number" min="0" step="1" value="${effort?.feeder_watchers ?? ""}"></div>
          <div class="field"><label for="effort-foot-hours">Foot hours (HH:MM)</label><input id="effort-foot-hours" name="foot_hours" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.foot_hours)}"></div>
          <div class="field"><label for="effort-foot-distance">Foot distance (km)</label><input id="effort-foot-distance" name="foot_distance_km" type="number" min="0" step="0.1" value="${effort?.foot_distance_km ?? ""}"></div>
          <div class="field"><label for="effort-vehicle-hours">Car hours (HH:MM)</label><input id="effort-vehicle-hours" name="vehicle_hours" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.vehicle_hours)}"></div>
          <div class="field"><label for="effort-vehicle-distance">Car distance (km)</label><input id="effort-vehicle-distance" name="vehicle_distance_km" type="number" min="0" step="0.1" value="${effort?.vehicle_distance_km ?? ""}"></div>
          <div class="field"><label for="effort-other-hours">Other transport hours (HH:MM)</label><input id="effort-other-hours" name="other_hours" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.other_hours)}"></div>
          <div class="field"><label for="effort-other-distance">Other transport distance (km)</label><input id="effort-other-distance" name="other_distance_km" type="number" min="0" step="0.1" value="${effort?.other_distance_km ?? ""}"></div>
          <div class="field"><label for="effort-feeder-hours">Feeder hours (HH:MM)</label><input id="effort-feeder-hours" name="feeder_hours" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.feeder_hours)}"></div>
          <div class="field"><label for="effort-nocturnal-hours">Nocturnal hours (HH:MM)</label><input id="effort-nocturnal-hours" name="nocturnal_hours" type="text" inputmode="numeric" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" value="${durationToInput(effort?.nocturnal_hours)}"></div>
          <div class="field"><label for="effort-nocturnal-distance">Nocturnal distance (km)</label><input id="effort-nocturnal-distance" name="nocturnal_distance_km" type="number" min="0" step="0.1" value="${effort?.nocturnal_distance_km ?? ""}"></div>
          <div class="actions"><button class="button" type="submit">Save additional submission effort</button><span class="helper" id="compiler-effort-message" role="status" aria-live="polite"></span></div>
        </form>
      </article>
      <article class="card span-12">
        <div class="eyebrow">eBird import</div><h2 style="margin-top:7px">Import an eBird checklist</h2>
        <p class="helper">Enter the checklist ID from its eBird URL. Imported records are added to this submission for compiler review. Unmatched species are reported and must be added manually.</p>
        <form id="compiler-ebird-import-form" class="auth-form">
          <div class="field"><label for="compiler-ebird-id">eBird checklist ID</label><input id="compiler-ebird-id" name="checklist_id" type="text" placeholder="S123456789" pattern="S[0-9]{5,15}" required></div>
          <div class="field"><label for="compiler-ebird-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="compiler-ebird-period" name="count_period"><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="compiler-ebird-transport">How was this checklist recorded?</label><select id="compiler-ebird-transport" name="ebird_transport_method" required><option value="">Choose a travel method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <button class="button" type="submit" ${submission.status === "approved" ? "disabled" : ""}>Retrieve and import checklist</button>
          <p class="helper" id="compiler-ebird-message" role="status" aria-live="polite">${submission.status === "approved" ? "This submission is approved. Create or select an unapproved submission before importing." : ""}</p>
        </form>
      </article>
      <details class="card span-12 collapse-card"><summary>Import an eBird Trip Report</summary>
        <div class="eyebrow">eBird Trip Report</div><h2 style="margin-top:7px">Import an eBird Trip Report</h2>
        <p class="helper">Paste a public or link-only eBird Trip Report URL. Every checklist will be imported separately with its own observation date and eBird location. Choose the count period and travel method that apply to this report.</p>
        <form id="compiler-ebird-trip-form" class="auth-form">
          <div class="field"><label for="compiler-ebird-trip-url">Trip Report URL</label><input id="compiler-ebird-trip-url" name="trip_report_url" type="url" placeholder="https://ebird.org/tripreport/442051" required></div>
          <div class="field"><label for="compiler-ebird-trip-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="compiler-ebird-trip-period" name="count_period" required><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="compiler-ebird-trip-transport">Travel method for these checklists</label><select id="compiler-ebird-trip-transport" name="travel_method" required><option value="">Choose a travel method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <button class="button" type="submit" ${submission.status === "approved" ? "disabled" : ""}>Import all report checklists</button>
          <p class="helper" id="compiler-ebird-trip-message" role="status" aria-live="polite"></p>
        </form>
      </details>
      <article class="card span-12">
        <div class="eyebrow">Compiler entry</div><h2 style="margin-top:7px">Create a new checklist</h2>
        <p class="helper">Add a separate count-day or count-week list to this submission.</p>
        ${submission.status === "approved" ? '<p class="helper"><strong>Note:</strong> This submission is already approved. A new checklist and its observations will be included in public totals as soon as they are saved.</p>' : ""}
        <form id="compiler-new-checklist-form" class="auth-form">
          <div class="field"><label for="compiler-checklist-period">Count period (Count Day, Count Week, Nocturnal/Owling)</label><select id="compiler-checklist-period" name="count_period" required><option value="count_day">Count day</option><option value="count_week">Count week</option><option value="nocturnal">Nocturnal</option></select></div>
          <div class="field"><label for="compiler-checklist-date">Observation date</label><input id="compiler-checklist-date" name="observation_date" type="date" value="${escapeHtml(defaultChecklistDate)}" required></div>
          <div class="field"><label>Location/Name</label><input name="location_name" type="text" maxlength="160" required></div>
          <div class="field"><label>Duration (HH:MM)</label><input name="duration" type="text" placeholder="HH:MM" pattern="[0-9]{1,3}:[0-5][0-9]" required></div>
          <div class="field"><label>Distance (km)</label><input name="distance_km" type="number" min="0" step="0.1" required></div>
          <div class="field"><label>Number of observers</label><input name="observer_count" type="number" min="1" step="1" required></div>
          <div class="field"><label>Travel method</label><select name="travel_method" required><option value="">Choose a method</option><option value="foot">On foot</option><option value="vehicle">By vehicle</option><option value="other">Other</option></select></div>
          <div class="field"><label>Protocol (optional)</label><input name="protocol_id" type="text"></div>
          <div class="field"><label for="compiler-checklist-source">Source checklist URL (optional)</label><input id="compiler-checklist-source" name="source_url" type="url" placeholder="https://…"></div>
          <button class="button" type="submit">Create checklist</button><p class="helper" id="compiler-checklist-message" role="status" aria-live="polite"></p>
        </form>
      </article>
      <article class="card span-12"><div class="section-title"><h2>Submission notes</h2><button class="button secondary" id="compiler-back" type="button">Back to queue</button></div>
        <div class="field"><label for="compiler-notes-field">Private compiler notes</label><textarea id="compiler-notes-field" rows="3">${escapeHtml(submission.compiler_notes || "")}</textarea></div>
        <div class="actions"><button class="button secondary" id="save-compiler-notes" type="button">Save compiler notes</button><span class="helper" id="compiler-detail-message" role="status" aria-live="polite"></span></div>
        ${submission.status === "pending" ? '<div class="divider"></div><h3>Review decision</h3><p class="helper">Approve this submission when its records are ready for the official count, or return it to the participant as a draft for further work.</p><div class="actions"><button class="button" id="approve-submission" type="button">Approve submission</button><button class="button secondary" id="return-submission" type="button">Return to participant</button></div>' : submission.status === "approved" ? '<p class="helper">This submission is approved and can contribute to official totals.</p>' : '<p class="helper">This submission is not currently awaiting review.</p>'}
      </article>
    </section>`;
  document.getElementById("compiler-back")?.addEventListener("click", setupCompilerPortal);
  document.getElementById("compiler-dashboard")?.addEventListener("click", setupCompilerPortal);
  document.getElementById("compiler-previous")?.addEventListener("click", () => { if (previousSubmissionId) openCompilerSubmission(previousSubmissionId); });
  document.getElementById("compiler-next")?.addEventListener("click", () => { if (nextSubmissionId) openCompilerSubmission(nextSubmissionId); });
  makeCompilerNavigation([{label:"Checklists",selector:".compiler-checklist"},{label:"Party counts",selector:"#compiler-party-effort-form"},{label:"Effort",selector:"#compiler-effort-form"},{label:"eBird checklist",selector:"#compiler-ebird-import-form"},{label:"Trip report",selector:"#compiler-ebird-trip-form"},{label:"New checklist",selector:"#compiler-new-checklist-form"},{label:"Notes & decision",selector:"#compiler-notes-field"}]);
  makeCompilerWindowsCollapsible();
  document.getElementById("compiler-party-effort-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const minimum = Number(values.get("minimum_parties"));
    const maximum = Number(values.get("maximum_parties"));
    const message = document.getElementById("compiler-party-effort-message");
    if (!Number.isInteger(minimum) || minimum < 0 || !Number.isInteger(maximum) || maximum < 0 || minimum > maximum) {
      message.textContent = "Enter whole numbers of zero or more. The minimum cannot exceed the maximum.";
      return;
    }
    message.textContent = "Saving party counts…";
    const { error } = await supabase.from("submission_party_counts").upsert({
      submission_id: submissionId,
      minimum_parties: minimum,
      maximum_parties: maximum
    }, {onConflict:"submission_id"});
    message.textContent = error ? "Could not save party counts: " + error.message : "Minimum and maximum party counts saved.";
  });
  document.getElementById("compiler-effort-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const message = document.getElementById("compiler-effort-message");
    const durationFields = ["foot_hours", "vehicle_hours", "other_hours", "feeder_hours", "nocturnal_hours"];
    const payload = {
      start_time: values.get("start_time") || null,
      stop_time: values.get("stop_time") || null
    };
    for (const field of durationFields) {
      const converted = durationFromInput(values.get(field));
      if (Number.isNaN(converted)) {
        message.textContent = "Enter every duration as HH:MM, for example 02:30.";
        return;
      }
      payload[field] = converted;
    }
    const integerFields = ["field_observers", "feeder_watchers"];
    for (const field of integerFields) {
      const raw = values.get(field);
      const number = raw === "" ? null : Number(raw);
      if (number !== null && (!Number.isInteger(number) || number < 0)) {
        message.textContent = "Observer counts must be whole numbers of zero or more.";
        return;
      }
      payload[field] = number;
    }
    const distanceFields = ["foot_distance_km", "vehicle_distance_km", "other_distance_km", "nocturnal_distance_km"];
    for (const field of distanceFields) {
      const raw = values.get(field);
      const number = raw === "" ? null : Number(raw);
      if (number !== null && (!Number.isFinite(number) || number < 0)) {
        message.textContent = "Distances must be zero or greater.";
        return;
      }
      payload[field] = number;
    }
    message.textContent = "Saving effort…";
    const result = effort
      ? await supabase.from("effort").update(payload).eq("id", effort.id)
      : await supabase.from("effort").insert({...payload, party_id: party.id, submission_id: submissionId});
    if (result.error) {
      message.textContent = result.error.message;
      return;
    }
    message.textContent = "Additional submission effort saved.";
  });
  document.getElementById("compiler-ebird-import-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const message = document.getElementById("compiler-ebird-message");
    if (submission.status === "approved") {
      message.textContent = "Imports are disabled for approved submissions.";
      return;
    }
    const checklistId = String(values.get("checklist_id") || "").trim().toUpperCase();
    if (!/^S\d{5,15}$/.test(checklistId)) {
      message.textContent = "Enter a valid eBird checklist ID beginning with S.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Retrieving checklist from eBird…";
    try {
      const { data, error } = await supabase.functions.invoke("ebird-checklist", {
        body: { checklistId, submissionId }
      });
      if (error) {
        let detail = error.message || "The eBird request failed.";
        if (error.context && typeof error.context.json === "function") {
          try {
            const responseBody = await error.context.json();
            if (responseBody?.error) detail = responseBody.error;
          } catch (_ignored) {}
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      const imported = data?.checklist;
      if (!imported || !Array.isArray(imported.observations)) {
        throw new Error("eBird returned an unexpected checklist format.");
      }
      if (imported.subId && imported.subId !== checklistId) {
        throw new Error("The returned checklist ID did not match the requested ID.");
      }
      const rawObservationDate = String(imported.isoObsDate || imported.obsDt || "").trim();
      const dateMatch = rawObservationDate.match(/^(\d{4}-\d{2}-\d{2})/);
      let observationDate = dateMatch ? dateMatch[1] : "";
      if (!observationDate && rawObservationDate) {
        const parsedObservationDate = new Date(rawObservationDate);
        if (Number.isFinite(parsedObservationDate.getTime())) {
          observationDate = parsedObservationDate.toISOString().slice(0, 10);
        }
      }
      const locationName = String(imported.locName || imported.loc?.name || imported.loc?.locName || "").trim();
      const coordinates = cbcExtractChecklistCoordinates(imported, locationName);
      if (!observationDate) {
        throw new Error("eBird did not provide a usable observation date for this checklist.");
      }
      if (!locationName) {
        const locationDebug = Object.entries(imported)
          .filter(([key, value]) => /loc|site|place|name|geo|coord/i.test(key) && value !== null && value !== undefined)
          .map(([key, value]) => key + "=" + (typeof value === "object" ? JSON.stringify(value).slice(0, 300) : String(value).slice(0, 160)))
          .join("; ");
        throw new Error("eBird location diagnostic — returned checklist fields: " + Object.keys(imported).join(", ") + ". Location-related values: " + (locationDebug || "none") + ". Please send me this complete message.");
      }
      const codes = [...new Set(imported.observations.map(item => item.speciesCode).filter(Boolean))];
      if (!codes.length) throw new Error("This checklist contains no importable species records.");
      message.textContent = "Matching eBird species to the CBC checklist…";
      const { data: matchedSpecies, error: speciesError } = await supabase
        .from("species").select("id,ebird_code,common_name").in("ebird_code", codes);
      if (speciesError) throw new Error(speciesError.message);
      const speciesMap = new Map((matchedSpecies || []).map(item => [item.ebird_code, item]));
      const matched = imported.observations.filter(item => speciesMap.has(item.speciesCode));
      const unmatched = imported.observations.filter(item => !speciesMap.has(item.speciesCode));
      if (!matched.length) {
        throw new Error("None of the eBird species codes matched the CBC species list. No checklist was created.");
      }
      const sourceUrl = "https://ebird.org/checklist/" + encodeURIComponent(checklistId);
      message.textContent = "Creating the CBC checklist…";
      const { data: newChecklist, error: checklistError } = await supabase
        .from("checklists").insert({
          submission_id: submissionId,
          source_checklist_id: checklistId,
          count_period: values.get("count_period"),
          observation_date: observationDate,
          location_name: locationName,
          ...coordinates,
          source_url: sourceUrl,
          ebird_transport_method: values.get("ebird_transport_method"),
          ebird_duration_hours: Number.isFinite(Number(imported.durationHrs)) ? Number(imported.durationHrs) : null,
          ebird_distance_km: Number.isFinite(Number(imported.effortDistanceKm)) ? Number(imported.effortDistanceKm) : null,
          ebird_observer_count: Number.isInteger(Number(imported.numObservers)) && Number(imported.numObservers) >= 0 ? Number(imported.numObservers) : null,
          ebird_protocol_id: imported.protocolId || null,
          duration_hours: Number.isFinite(Number(imported.durationHrs)) ? Number(imported.durationHrs) : null,
          distance_km: Number.isFinite(Number(imported.effortDistanceKm)) ? Number(imported.effortDistanceKm) : null,
          observer_count: Number.isInteger(Number(imported.numObservers)) && Number(imported.numObservers) >= 0 ? Number(imported.numObservers) : null,
          travel_method: values.get("ebird_transport_method"),
          protocol_id: imported.protocolId || null
        }).select("id").single();
      if (checklistError) throw new Error(checklistError.message);
      const records = matched.map(item => {
        const speciesRecord = speciesMap.get(item.speciesCode);
        const rawCount = item.howMany;
        const parsedCount = rawCount === null || rawCount === undefined || rawCount === ""
          ? NaN : Number(rawCount);
        const exactCount = Number.isInteger(parsedCount) && parsedCount > 0;
        return {
          checklist_id: newChecklist.id,
          species_id: speciesRecord.id,
          quantity: exactCount ? parsedCount : null,
          presence_only: !exactCount,
          feeder_observation: false,
          notes: !exactCount && rawCount !== null && rawCount !== undefined
            ? "eBird count requires compiler review: " + String(rawCount)
            : null
        };
      });
      const { error: insertError } = await supabase.from("observations").insert(records);
      if (insertError) {
        throw new Error("The checklist was created, but its observations could not be saved: " + insertError.message);
      }
      const notes = [];
      if (unmatched.length) notes.push(unmatched.length + " species code(s) were not found in the CBC taxonomy: " + [...new Set(unmatched.map(item => item.speciesCode))].join(", "));
      if (imported.allObsReported === false) notes.push("eBird marks this as an incomplete checklist.");
      if (records.some(item => item.presence_only)) notes.push("Some counts need compiler review.");
      message.textContent = "Imported " + records.length + " species record(s)." + (notes.length ? " Review: " + notes.join(" ") : " All species codes matched.");
      await openCompilerSubmission(submissionId);
    } catch (error) {
      message.textContent = error.message || "The checklist could not be imported.";
      button.disabled = false;
    }
  });
  document.getElementById("compiler-ebird-trip-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const message = document.getElementById("compiler-ebird-trip-message");
    const url = String(values.get("trip_report_url") || "").trim();
    const countPeriod = String(values.get("count_period") || "");
    const travelMethod = String(values.get("travel_method") || "");
    if (submission.status === "approved") {
      message.textContent = "Imports are disabled for approved submissions.";
      return;
    }
    if (!["count_day", "count_week", "nocturnal"].includes(countPeriod) ||
        !["foot", "vehicle", "other"].includes(travelMethod)) {
      message.textContent = "Choose a count period and travel method.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      message.textContent = "Looking up the Trip Report on eBird…";
      const { data, error } = await supabase.functions.invoke("ebird-trip-report", {
        body: { url }
      });
      if (error) {
        let detail = error.message || "The Trip Report lookup failed.";
        if (error.context && typeof error.context.json === "function") {
          try {
            const responseBody = await error.context.json();
            if (responseBody?.error) detail = responseBody.error;
          } catch (_ignored) {}
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      if (!Array.isArray(data?.checklistData) || !data.checklistData.length) {
        throw new Error("eBird did not return checklist details for this Trip Report.");
      }

      const reportItems = data.checklistData.filter(item =>
        /^S\d{5,15}$/.test(String(item.subId || item.subID || ""))
      );
      if (!reportItems.length) throw new Error("No valid checklist IDs were found in the Trip Report.");

      const ids = [...new Set(reportItems.map(item => String(item.subId || item.subID).toUpperCase()))];
      const { data: existingRows, error: existingError } = await supabase
        .from("checklists")
        .select("source_checklist_id")
        .eq("submission_id", submissionId)
        .in("source_checklist_id", ids);
      if (existingError) throw new Error("Could not check for previously imported checklists: " + existingError.message);
      const existingIds = new Set((existingRows || []).map(row => row.source_checklist_id));
      const toImport = reportItems.filter(item => !existingIds.has(String(item.subId || item.subID).toUpperCase()));
      const duplicates = ids.filter(id => existingIds.has(id));

      if (!toImport.length) {
        message.textContent = "All " + ids.length + " checklist(s) in this Trip Report are already in this submission. Nothing was imported.";
        return;
      }

      let importedCount = 0;
      let speciesCount = 0;
      const failures = [];
      const reviewNotes = [];
      for (let index = 0; index < toImport.length; index++) {
        const item = toImport[index];
        const checklistId = String(item.subId || item.subID).toUpperCase();
        const observationDate = String(item.isoObsDate || "").slice(0, 10);
        const locationName = String(item.loc?.name || item.loc?.locName || "").trim();
        message.textContent = "Importing checklist " + (index + 1) + " of " + toImport.length + ": " + checklistId + "…";
        try {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(observationDate)) {
            throw new Error("Trip Report did not provide a usable observation date.");
          }
          if (!locationName) throw new Error("Trip Report did not provide a location name.");

          const { data: checklistData, error: checklistFetchError } = await supabase.functions.invoke("ebird-checklist", {
            body: { checklistId }
          });
          if (checklistFetchError) {
            let detail = checklistFetchError.message || "The eBird checklist request failed.";
            if (checklistFetchError.context && typeof checklistFetchError.context.json === "function") {
              try {
                const responseBody = await checklistFetchError.context.json();
                if (responseBody?.error) detail = responseBody.error;
              } catch (_ignored) {}
            }
            throw new Error(detail);
          }
          if (checklistData?.error) throw new Error(checklistData.error);
          const imported = checklistData?.checklist;
          if (!imported || !Array.isArray(imported.observations)) {
            throw new Error("eBird returned an unexpected checklist format.");
          }
          if (imported.subId && imported.subId !== checklistId) {
            throw new Error("The returned checklist ID did not match the requested ID.");
          }

          const codes = [...new Set(imported.observations.map(obs => obs.speciesCode).filter(Boolean))];
          if (!codes.length) throw new Error("This checklist contains no importable species records.");
          const { data: matchedSpecies, error: speciesError } = await supabase
            .from("species").select("id,ebird_code,common_name").in("ebird_code", codes);
          if (speciesError) throw new Error(speciesError.message);
          const speciesMap = new Map((matchedSpecies || []).map(species => [species.ebird_code, species]));
          const matched = imported.observations.filter(obs => speciesMap.has(obs.speciesCode));
          const unmatched = imported.observations.filter(obs => !speciesMap.has(obs.speciesCode));
          if (!matched.length) throw new Error("No eBird species codes matched the CBC species list.");

          const coordinates = cbcExtractChecklistCoordinates(imported, item.loc, locationName);
          const duration = Number(imported.durationHrs);
          const distance = Number(imported.effortDistanceKm);
          const observers = Number(imported.numObservers);
          const sourceUrl = "https://ebird.org/checklist/" + encodeURIComponent(checklistId);
          const { data: newChecklist, error: createError } = await supabase
            .from("checklists").insert({
              submission_id: submissionId,
              source_checklist_id: checklistId,
              count_period: countPeriod,
              observation_date: observationDate,
              location_name: locationName,
              ...coordinates,
              source_url: sourceUrl,
              trip_report_url: url,
              ebird_transport_method: travelMethod,
              ebird_duration_hours: Number.isFinite(duration) ? duration : null,
              ebird_distance_km: Number.isFinite(distance) ? distance : null,
              ebird_observer_count: Number.isInteger(observers) && observers >= 0 ? observers : null,
              ebird_protocol_id: imported.protocolId || null,
              duration_hours: Number.isFinite(duration) ? duration : null,
              distance_km: Number.isFinite(distance) ? distance : null,
              observer_count: Number.isInteger(observers) && observers >= 0 ? observers : null,
              travel_method: travelMethod,
              protocol_id: imported.protocolId || null
            }).select("id").single();
          if (createError) throw new Error(createError.message);

          const records = matched.map(obs => {
            const rawCount = obs.howMany;
            const parsedCount = rawCount === null || rawCount === undefined || rawCount === "" ? NaN : Number(rawCount);
            const exactCount = Number.isInteger(parsedCount) && parsedCount > 0;
            return {
              checklist_id: newChecklist.id,
              species_id: speciesMap.get(obs.speciesCode).id,
              quantity: exactCount ? parsedCount : null,
              presence_only: !exactCount,
              feeder_observation: false,
              notes: !exactCount && rawCount !== null && rawCount !== undefined
                ? "eBird count requires compiler review: " + String(rawCount)
                : null
            };
          });
          const { error: observationError } = await supabase.from("observations").insert(records);
          if (observationError) throw new Error("Checklist saved, but observations could not be saved: " + observationError.message);

          importedCount++;
          speciesCount += records.length;
          if (unmatched.length) reviewNotes.push(checklistId + ": " + unmatched.length + " unmatched species (" + [...new Set(unmatched.map(obs => obs.speciesCode))].join(", ") + ").");
          if (imported.allObsReported === false) reviewNotes.push(checklistId + ": eBird marks this checklist incomplete.");
          if (records.some(record => record.presence_only)) reviewNotes.push(checklistId + ": one or more counts need compiler review.");
        } catch (error) {
          failures.push(checklistId + ": " + (error.message || "Import failed"));
        }
      }

      const summary = ["Imported " + importedCount + " of " + toImport.length + " new checklist(s), with " + speciesCount + " species record(s)."];
      if (duplicates.length) summary.push("Skipped " + duplicates.length + " already-imported checklist(s): " + duplicates.join(", ") + ".");
      if (failures.length) summary.push("Failed: " + failures.join(" | "));
      if (reviewNotes.length) summary.push("Review: " + reviewNotes.join(" "));
      message.textContent = summary.join(" ");
      await openCompilerSubmission(submissionId);
    } catch (error) {
      message.textContent = error.message || "Trip Report import failed.";
    } finally {
      button.disabled = false;
    }
  });
    document.getElementById("compiler-new-checklist-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const message = document.getElementById("compiler-checklist-message");
    const durationMatch = String(values.get("duration") || "").trim().match(/^(\d{1,3}):([0-5]\d)$/);
    const durationHours = durationMatch ? Number(durationMatch[1]) + Number(durationMatch[2]) / 60 : NaN;
    const distanceKm = Number(values.get("distance_km"));
    const observerCount = Number(values.get("observer_count"));
    const travelMethod = String(values.get("travel_method") || "");
    if (!Number.isFinite(durationHours) || durationHours <= 0 || !Number.isFinite(distanceKm) || distanceKm < 0 ||
        !Number.isInteger(observerCount) || observerCount < 1 || !["foot", "vehicle", "other"].includes(travelMethod)) {
      message.textContent = "Enter a valid duration, distance, observer count, and travel method.";
      return;
    }
    message.textContent = "Creating checklist…";
    const { error } = await supabase.from("checklists").insert({
      submission_id: submissionId,
      count_period: values.get("count_period"),
      observation_date: values.get("observation_date"),
      location_name: String(values.get("location_name") || "").trim(), duration_hours: durationHours,
      distance_km: distanceKm,
      observer_count: observerCount,
      travel_method: travelMethod,
      protocol_id: String(values.get("protocol_id") || "").trim() || null,
      source_url: String(values.get("source_url") || "").trim() || null
    });
    if (error) { message.textContent = error.message; return; }
    await openCompilerSubmission(submissionId);
  });
  document.querySelectorAll(".compiler-observation-form").forEach(form => {
    setupSpeciesAutocomplete({
      input: form.querySelector(".compiler-species-search"),
      hidden: form.querySelector(".compiler-species-select"),
      results: form.querySelector(".compiler-species-suggestions"),
      includeUnusual: form.querySelector(".compiler-include-unusual"),
      help: form.querySelector(".compiler-species-help"),
      supabase
    });
    const presence = form.querySelector(".compiler-new-presence");
    const quantity = form.querySelector(".compiler-new-quantity");
    presence.addEventListener("change", () => {
      quantity.disabled = presence.checked;
      quantity.required = !presence.checked;
    });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const values = new FormData(form);
      const presenceOnly = values.get("presence_only") === "on";
      const count = Number(values.get("quantity"));
      const message = form.querySelector(".compiler-add-message");
      if (!presenceOnly && (!Number.isInteger(count) || count < 1)) {
        message.textContent = "Enter a whole-number count greater than zero, or choose presence only.";
        return;
      }
      if (!values.get("species_id")) { message.textContent = "Choose a species first."; return; }
      message.textContent = "Saving observation…";
      const { error } = await supabase.from("observations").insert({
        checklist_id: form.dataset.checklistId,
        species_id: values.get("species_id"),
        quantity: presenceOnly ? null : count,
        presence_only: presenceOnly,
        feeder_observation: values.get("feeder_observation") === "on",
        notes: String(values.get("notes") || "").trim() || null
      });
      if (error) { message.textContent = error.message; return; }
      await openCompilerSubmission(submissionId);
    });
  });
  document.getElementById("save-compiler-notes")?.addEventListener("click", async () => {
    const message = document.getElementById("compiler-detail-message");
    message.textContent = "Saving…";
    const { error } = await supabase.from("submissions").update({compiler_notes: document.getElementById("compiler-notes-field").value.trim() || null}).eq("id", submissionId);
    message.textContent = error ? error.message : "Compiler notes saved.";
  });
  async function changeSubmissionStatus(nextStatus, confirmation) {
    if (!window.confirm(confirmation)) return;
    const message = document.getElementById("compiler-detail-message");
    const buttons = [document.getElementById("approve-submission"), document.getElementById("return-submission")].filter(Boolean);
    buttons.forEach(button => button.disabled = true);
    message.textContent = "Updating submission status…";
    const { data, error } = await supabase.from("submissions")
      .update({status: nextStatus}).eq("id", submissionId).eq("status", "pending")
      .select("id,status").maybeSingle();
    if (error) {
      message.textContent = error.message;
      buttons.forEach(button => button.disabled = false);
      return;
    }
    if (!data) {
      message.textContent = "The submission status changed elsewhere. Returning to the queue…";
      await setupCompilerPortal();
      return;
    }
    await setupCompilerPortal();
  }
  document.getElementById("approve-submission")?.addEventListener("click", () =>
    changeSubmissionStatus("approved", "Approve this submission? Its observations will be eligible for the official count."));
  document.getElementById("return-submission")?.addEventListener("click", () =>
    changeSubmissionStatus("draft", "Return this submission to the participant as a draft? They will be able to edit it again."));

  document.querySelectorAll(".compiler-save-coordinates").forEach(button => button.addEventListener("click", async () => {
    const card = button.closest(".compiler-coordinate-row") || button.closest(".compiler-checklist");
    const input = card?.querySelector(".compiler-coordinate-link");
    const directInput = card?.querySelector(".compiler-coordinate-pair");
    const message = row?.querySelector(".compiler-coordinate-message");
    const rawLink = String(input?.value || "").trim();
    const rawCoordinates = String(directInput?.value || "").trim();
    if (!rawLink && !rawCoordinates) {
      if (message) message.textContent = "Enter coordinates or paste a Google Maps link first.";
      return;
    }
    let latitude, longitude;
    try {
      let pair;
      if (rawCoordinates) {
        pair = rawCoordinates.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
        if (!pair) throw new Error("Enter coordinates as latitude, longitude (for example: 43.33876303161779, -80.27830981710119).");
      } else {
        const parsedUrl = new URL(rawLink);
        const query = parsedUrl.searchParams.get("query") || parsedUrl.searchParams.get("q");
        const queryPair = query && query.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
        const pathPair = parsedUrl.pathname.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
        pair = queryPair || pathPair;
        if (!/^https?:$/.test(parsedUrl.protocol) || !/(^|\.)google\.[^/]+$/.test(parsedUrl.hostname) || !parsedUrl.pathname.toLowerCase().includes("maps")) {
          throw new Error("Please paste the Google Maps link copied from the eBird map icon.");
        }
        if (!pair) throw new Error("No latitude and longitude were found in that link.");
      }
      latitude = Number(pair[1]);
      longitude = Number(pair[2]);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new Error("The coordinates are outside valid latitude/longitude ranges.");
      }
    } catch (error) {
      if (message) message.textContent = error?.message || "Please check the coordinates or Google Maps link.";
      return;
    }
    const checklistId = button.dataset.checklistId;
    const sourceId = button.dataset.checklistLabel || card?.querySelector(".eyebrow")?.textContent?.replace(/^eBird checklist\s*/i, "").trim() || "this checklist";
    if (!window.confirm("Save exact coordinates for " + sourceId + "?\n\nLatitude: " + latitude + "\nLongitude: " + longitude)) return;
    button.disabled = true;
    if (message) message.textContent = "Saving exact coordinates…";
    try {
      const { data, error } = await supabase.from("checklists").update({
        latitude,
        longitude,
        coordinate_source: "ebird_map_link",
        coordinate_status: "exact"
      }).eq("id", checklistId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("No checklist was updated. Check compiler permissions and try again.");
      if (message) message.textContent = "Coordinates saved. Refreshing checklist…";
      await openCompilerSubmission(submissionId);
    } catch (error) {
      if (message) message.textContent = "Could not save coordinates: " + (error?.message || String(error));
      button.disabled = false;
    }
  }));

  document.querySelectorAll(".compiler-delete-checklist").forEach(button => button.addEventListener("click", async () => {
    const checklistId = button.dataset.checklistId;
    const checklistLabel = button.dataset.checklistLabel || "this checklist";
    const imported = button.textContent.includes("imported eBird");
    const description = imported ? "imported eBird checklist " : "checklist ";
    if (!window.confirm("Permanently delete " + description + checklistLabel + " and all of its observations? This cannot be undone.")) return;
    button.disabled = true;
    const message = document.getElementById("compiler-detail-message");
    message.textContent = "Deleting checklist…";
    const { data, error } = await supabase.from("checklists")
      .delete().eq("id", checklistId).select("id").maybeSingle();
    if (error) {
      button.disabled = false;
      message.textContent = "Could not delete the checklist: " + error.message;
      return;
    }
    if (!data) {
      button.disabled = false;
      message.textContent = "The checklist was not deleted. It may already have been removed or you may not have permission.";
      return;
    }
    await openCompilerSubmission(submissionId);
  }));

  const compilerAreaSelect = document.getElementById("compiler-submission-area");
  const compilerSubareaSelect = document.getElementById("compiler-submission-subarea");
  compilerAreaSelect?.addEventListener("change", () => {
    const matching = compilerSubareas.filter(item => item.area_id === compilerAreaSelect.value);
    compilerSubareaSelect.innerHTML = '<option value="">Choose a subarea</option>' + matching.map(item =>
      `<option value="${item.id}">${escapeHtml(item.name)}</option>`
    ).join("");
  });
  document.getElementById("compiler-additional-participants-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = document.getElementById("compiler-additional-participants-message");
    const button = form.querySelector('button[type="submit"]');
    const names = String(new FormData(form).get("participant_names") || "")
      .split(/\r?\n/)
      .map(name => name.trim())
      .filter(Boolean);
    const uniqueNames = [...new Set(names.map(name => name.toLocaleLowerCase()))];
    if (names.length > 100) {
      message.textContent = "Please enter no more than 100 additional participants.";
      return;
    }
    if (uniqueNames.length !== names.length) {
      message.textContent = "Please remove duplicate names before saving.";
      return;
    }
    if (names.some(name => name.length > 160)) {
      message.textContent = "Each participant name must be 160 characters or fewer.";
      return;
    }
    button.disabled = true;
    message.textContent = "Saving additional participants…";
    try {
      const removed = await supabase.from("submission_participants")
        .delete().eq("submission_id", submissionId).select("id");
      if (removed.error) throw removed.error;
      const records = names.map((name, index) => ({
        submission_id: submissionId,
        name,
        sort_order: index
      }));
      if (records.length) {
        const saved = await supabase.from("submission_participants").insert(records);
        if (saved.error) throw saved.error;
      }
      message.textContent = "Additional participants saved.";
    } catch (error) {
      message.textContent = "Could not save additional participants: " + (error?.message || String(error)) + ". If the list was cleared, please re-enter the names and try again.";
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("compiler-submission-location-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const areaId = String(values.get("area_id") || "");
    const subareaId = String(values.get("subarea_id") || "");
    const validSubarea = compilerSubareas.some(item => item.id === subareaId && item.area_id === areaId);
    const message = document.getElementById("compiler-submission-location-message");
    if (!validSubarea) {
      message.textContent = "Choose a subarea belonging to the selected area.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Saving submission information…";
    const { error } = await supabase.from("parties").update({
      party_name: String(values.get("party_name") || "").trim() || null,
      area_id: areaId,
      subarea_id: subareaId
    }).eq("id", party.id);
    button.disabled = false;
    message.textContent = error ? "Could not save submission information: " + error.message : "Submission information saved.";
  });
  document.querySelectorAll(".compiler-checklist-effort-form").forEach(form => form.addEventListener("submit", async event => {
    event.preventDefault();
    const values = new FormData(form);
    const message = form.querySelector(".compiler-checklist-effort-message");
    const durationHours = durationFromInput(values.get("duration"));
    const distanceKm = Number(values.get("distance_km"));
    const observerRaw = String(values.get("observer_count") || "").trim();
    const observerCount = observerRaw === "" ? null : Number(observerRaw);
    const travelMethod = String(values.get("travel_method") || "");
    const locationName = String(values.get("location_name") || "").trim();
    const countPeriod = String(values.get("count_period") || "");
    if (!locationName || !["count_day", "count_week", "nocturnal"].includes(countPeriod) ||
        !Number.isFinite(durationHours) || durationHours < 0 ||
        !Number.isFinite(distanceKm) || distanceKm < 0 ||
        (observerCount !== null && (!Number.isInteger(observerCount) || observerCount < 0)) ||
        !["foot", "vehicle", "other"].includes(travelMethod)) {
      message.textContent = "Enter a valid duration, distance, observer count, and travel method.";
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Saving checklist effort…";
    const { error } = await supabase.from("checklists").update({
      location_name: locationName,
      count_period: countPeriod,
      duration_hours: durationHours,
      distance_km: distanceKm,
      observer_count: observerCount,
      travel_method: travelMethod,
      protocol_id: String(values.get("protocol_id") || "").trim() || null
    }).eq("id", form.dataset.checklistId);
    button.disabled = false;
    message.textContent = error ? "Could not save checklist details and effort: " + error.message : "Checklist details and effort saved.";
  }));
  document.querySelectorAll(".compiler-include-checklist-effort").forEach(input => input.addEventListener("change", async () => {
    input.disabled = true;
    const message = document.getElementById("compiler-detail-message");
    const { error } = await supabase.from("checklists")
      .update({include_checklist_effort: input.checked})
      .eq("id", input.dataset.checklistId);
    input.disabled = false;
    if (error) {
      input.checked = !input.checked;
      message.textContent = "Could not save checklist effort decision: " + error.message;
    } else {
      message.textContent = input.checked
        ? "Checklist effort will be included in count totals."
        : "Checklist effort will be excluded from count totals.";
    }
  }));
  document.querySelectorAll(".compiler-presence").forEach(input => input.addEventListener("change", () => {
    const quantity = input.closest("tr").querySelector(".compiler-quantity");
    quantity.disabled = input.checked;
    if (input.checked) quantity.value = "";
    else if (!quantity.value) quantity.value = "1";
  }));
  document.querySelectorAll(".compiler-save-observation").forEach(button => button.addEventListener("click", async () => {
    const row = button.closest("tr");
    const presenceOnly = row.querySelector(".compiler-presence").checked;
    const quantity = Number(row.querySelector(".compiler-quantity").value);
    const message = document.getElementById("compiler-detail-message");
    if (!presenceOnly && (!Number.isInteger(quantity) || quantity < 1)) {
      message.textContent = "Enter a whole-number count greater than zero, or choose presence only.";
      return;
    }
    button.disabled = true;
    const { error } = await supabase.from("observations").update({
      quantity: presenceOnly ? null : quantity,
      presence_only: presenceOnly,
      feeder_observation: row.querySelector(".compiler-feeder").checked,
      notes: row.querySelector(".compiler-notes").value.trim() || null
    }).eq("id", button.dataset.observationId);
    button.disabled = false;
    message.textContent = error ? error.message : "Observation saved.";
  }));
}


function publicMapPage() {
  return `
    <section class="page-head">
      <div><div class="eyebrow">Cambridge Christmas Bird Count</div><h1>Find your area.</h1>
      <p class="lede">View the count circle and area boundaries. Use Find Me to see your current location on the map.</p></div>
    </section>
    <section class="grid">
      <article class="card span-12">
        <div class="section-title"><div><h2>Count area map</h2><span class="helper">Your location is shown only on this device and is not saved.</span></div></div>
        <div class="actions"><button class="button" id="public-map-find-me" type="button">Find Me</button><button class="button secondary" id="public-map-clear-location" type="button" disabled>Clear location</button></div>
        <p class="helper" id="public-map-status" role="status" aria-live="polite">Map loading…</p>
        <div id="public-area-map" class="public-area-map" role="region" aria-label="Public map of the Cambridge Christmas Bird Count circle and area boundaries"></div>
        <p class="helper">The blue dot shows your current location. Compare it with the area boundaries to determine whether you are inside your assigned area. Location access requires your permission.</p>
      </article>
    </section>`;
}

async function setupPublicAreaMap() {
  const host = document.getElementById("public-area-map");
  const status = document.getElementById("public-map-status");
  const findButton = document.getElementById("public-map-find-me");
  const clearButton = document.getElementById("public-map-clear-location");
  if (!host || typeof L === "undefined") {
    if (status) status.textContent = "The map library could not be loaded. Please refresh the page.";
    return;
  }
  const map = L.map(host, { scrollWheelZoom: false }).setView([43.36, -80.32], 11);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
  }).addTo(map);
  const featureGroup = L.featureGroup().addTo(map);
  let locationMarker = null;
  const validPoint = point => Array.isArray(point) && point.length >= 2 &&
    Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])) &&
    Number(point[0]) >= 42 && Number(point[0]) <= 45 &&
    Number(point[1]) >= -82 && Number(point[1]) <= -78;
  const decodeLine = encoded => {
    let index = 0, lat = 0, lng = 0;
    const points = [];
    const read = () => {
      let result = 0, shift = 0, byte;
      do {
        if (index >= encoded.length) throw new Error("Incomplete boundary line.");
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      return (result & 1) ? ~(result >> 1) : (result >> 1);
    };
    while (index < encoded.length) {
      lat += read();
      lng += read();
      points.push([lat / 1e5, lng / 1e5]);
    }
    return points;
  };
  const addRows = rows => {
    const bounds = [];
    (rows || []).forEach(row => {
      const geometry = row.geometry || {};
      // Use the GeoJSON geometry itself rather than feature_type; this matches
      // the compiler map and tolerates older saved rows with legacy type labels.
      if (geometry.type === "Point") {
        const point = [Number(geometry.coordinates?.[1]), Number(geometry.coordinates?.[0])];
        if (!validPoint(point)) return;
        const label = row.name || "Area reference point";
        L.circleMarker(point, {
          radius: 6, color: "#244d36", weight: 2,
          fillColor: "#f1e6c8", fillOpacity: 1
        }).addTo(featureGroup).bindTooltip(escapeHtml(label), {
          permanent: true, direction: "top", offset: [0, -7], opacity: 1
        });
        bounds.push(point);
      } else if (geometry.type === "LineString" && Array.isArray(geometry.coordinates)) {
        const points = geometry.coordinates.map(point => [Number(point[1]), Number(point[0])]);
        if (points.length < 2 || !points.every(validPoint)) return;
        const label = String(row.name || "");
        const isCircle = /12\s*km.*radius|radius.*12\s*km/i.test(label);
        L.polyline(points, {
          color: isCircle ? "#b33b32" : "#315f91",
          weight: isCircle ? 4 : 3,
          opacity: 1,
          dashArray: isCircle ? null : "7 5"
        }).addTo(featureGroup);
        bounds.push(...points);
      }
    });
    return bounds;
  };
  try {
    let bounds = [];
    let usedSavedRows = false;
    if (window.cbcSupabase) {
      const { data, error } = await window.cbcSupabase.from("cbc_map_features")
        .select("id,name,feature_type,geometry").order("id");
      if (!error && Array.isArray(data) && data.length) {
        bounds = addRows(data);
        usedSavedRows = bounds.length > 0;
      }
    }
    if (!usedSavedRows) {
      // Static KML-derived geometry is a public fallback if anonymous table
      // access is unavailable or the saved table has not been populated.
      const response = await fetch("./data/cbc-count-boundaries.compact.json", { cache: "no-cache" });
      if (!response.ok) throw new Error("Boundary file could not be loaded (" + response.status + ").");
      const boundaryData = await response.json();
      const rows = (boundaryData.features || []).map((feature, index) => {
        if (feature.l) return {
          id: "static-line-" + index, name: feature.n || ("Boundary " + (index + 1)),
          geometry: { type: "LineString", coordinates: decodeLine(feature.l).map(point => [point[1], point[0]]) }
        };
        if (Array.isArray(feature.p) && feature.p.length === 2) return {
          id: "static-point-" + index, name: feature.n || "Area reference point",
          geometry: { type: "Point", coordinates: [Number(feature.p[1]), Number(feature.p[0])] }
        };
        return null;
      }).filter(Boolean);
      bounds = addRows(rows);
      if (!bounds.length) throw new Error("No usable boundary lines or area labels were found.");
      status.textContent = "Showing the original public boundary map. Saved edits could not be loaded.";
    } else {
      status.textContent = "Map ready. Select Find Me to show your current location.";
    }
    if (bounds.length) map.fitBounds(L.latLngBounds(bounds), { padding: [22, 22], maxZoom: 12 });
  } catch (error) {
    status.textContent = "Could not load the map: " + (error?.message || String(error));
  }
  findButton?.addEventListener("click", () => {
    if (!navigator.geolocation) {
      status.textContent = "This browser does not support location services.";
      return;
    }
    findButton.disabled = true;
    status.textContent = "Finding your location… Please allow location access if prompted.";
    navigator.geolocation.getCurrentPosition(position => {
      const point = [position.coords.latitude, position.coords.longitude];
      if (locationMarker) map.removeLayer(locationMarker);
      locationMarker = L.circleMarker(point, {
        radius: 9, color: "#ffffff", weight: 3, fillColor: "#1677e8", fillOpacity: 1
      }).addTo(map).bindPopup("Your current location");
      map.setView(point, Math.max(map.getZoom(), 13));
      locationMarker.openPopup();
      clearButton.disabled = false;
      findButton.disabled = false;
      status.textContent = "Your location is shown as a blue dot. It has not been saved.";
    }, error => {
      const messages = {
        1: "Location permission was denied. Allow location access in your browser settings and try again.",
        2: "Your location is currently unavailable. Try again in a moment.",
        3: "The location request timed out. Please try again."
      };
      status.textContent = messages[error.code] || "Could not get your location. Please try again.";
      findButton.disabled = false;
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
  clearButton?.addEventListener("click", () => {
    if (locationMarker) map.removeLayer(locationMarker);
    locationMarker = null;
    clearButton.disabled = true;
    status.textContent = "Location marker cleared.";
  });
  // Leaflet needs a size refresh after the mobile layout has settled.
  requestAnimationFrame(() => map.invalidateSize());
  setTimeout(() => map.invalidateSize(), 350);
}

function render() {
  const route = location.hash.replace(/^#\/?/, "") || "results";
  const pages = {results:resultsPage, submit:submitPage, admin:adminPage, map:publicMapPage};
  const selected = pages[route] ? route : "results";
  app.innerHTML = pages[selected]();
  document.querySelectorAll("[data-route]").forEach(link => {
    link.classList.toggle("active", link.dataset.route === selected);
  });
  nav.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
  if (selected === "results") setupPublicResults();
  if (selected === "map") setupPublicAreaMap();
  if (selected === "submit") setupParticipantPortal();
  if (selected === "admin") setupCompilerPortal();
}


async function checkDatabaseConnection() {
  const status = document.getElementById("connection-status");
  if (!status) return;
  if (!window.cbcSupabase) {
    status.textContent = "Database client did not load · refresh the page";
    status.setAttribute("data-state", "error");
    return;
  }
  status.textContent = "Checking database…";
  let timeoutId;
  try {
    const query = window.cbcSupabase
      .from("count_years")
      .select("year,count_name")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error("The database did not respond within 12 seconds. Check your connection and try refreshing.")), 12000);
    });
    const { data, error } = await Promise.race([query, timeout]);
    if (error) throw error;
    status.textContent = data
      ? `Database connected · ${data.count_name || data.year}`
      : "Database connected · no active count year found";
    status.setAttribute("data-state", "ok");
  } catch (error) {
    console.error("CBC database connection check failed:", error);
    status.textContent = error.message?.includes("12 seconds")
      ? "Database check timed out · refresh to retry"
      : "Database check failed · review Supabase access settings";
    status.setAttribute("data-state", "error");
    status.title = error.message || "Unknown database error";
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

window.addEventListener("hashchange", render);
menuToggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(open));
});
render();

checkDatabaseConnection();

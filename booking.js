// Per-rider riding booking UX. The server recalculates every amount.
(() => {
  const form = document.getElementById("publicBookingForm");
  if (!form) return;

  const paxInput = document.getElementById("pax");
  const serviceInput = document.getElementById("service");
  const join = document.getElementById("annualConsent");
  const annualSummary = document.getElementById("annualSummary");
  const prices = {"single":150,"coach-5":675,"coach-10":1250,"club-5":550,"club-10":1000};
  const labels = {"single":"Single class","coach-5":"5 classes","coach-10":"10 classes","club-5":"Club · 5 classes","club-10":"Club · 10 classes"};
  const container = document.getElementById("ridersContainer");
  const riderJsonInput = document.getElementById("ridersJson");
  const message = document.getElementById("bookingMessage");
  const submit = form.querySelector('button[type="submit"]');
  const currency = new Intl.NumberFormat("en-MY", {style: "currency", currency: "MYR", minimumFractionDigits: 0, maximumFractionDigits: 0});

  const escape = value => String(value).replace(/[&<>"']/g, c =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const maxRiders = 10;

  function currentRiders() {
    return [...container.querySelectorAll(".rider-card")].map(card => ({
      name: card.querySelector('[data-rider="name"]').value.trim(),
      phone: card.querySelector('[data-rider="phone"]').value.trim(),
      email: card.querySelector('[data-rider="email"]').value.trim().toLowerCase(),
      weight: card.querySelector('[data-rider="weight"]').value,
      experience: card.querySelector('[data-rider="experience"]').value,
      helmet: card.querySelector('[data-rider="helmet"]').checked
    }));
  }

  function riderCard(index, data) {
    const n = index + 1;
    const select = ['Beginner','Intermediate','Experienced'].map(level =>
      '<option value="' + level + '"' + (data.experience === level ? ' selected' : '') + '>' + level + '</option>').join('');
    return '<section class="rider-card" aria-labelledby="rider-heading-' + n + '">' +
      '<h3 id="rider-heading-' + n + '">Rider ' + n + '</h3>' +
      '<div class="rider-grid">' +
      '<div><label for="rider-name-' + n + '">Full name</label><input id="rider-name-' + n + '" data-rider="name" autocomplete="off" maxlength="120" required value="' + escape(data.name || '') + '" placeholder="Name on ID"></div>' +
      '<div><label for="rider-phone-' + n + '">Mobile number</label><input id="rider-phone-' + n + '" data-rider="phone" type="tel" inputmode="tel" autocomplete="off" maxlength="24" required value="' + escape(data.phone || '') + '" placeholder="+60 12-345 6789"></div>' +
      '<div><label for="rider-email-' + n + '">Student login email</label><input id="rider-email-' + n + '" data-rider="email" type="email" maxlength="254" autocomplete="off" required value="' + escape(data.email || '') + '" placeholder="Rider’s own email"></div>' +
      '<div><label for="rider-weight-' + n + '">Weight (kg)</label><input id="rider-weight-' + n + '" data-rider="weight" type="number" min="20" max="250" step="0.1" inputmode="decimal" required value="' + escape(data.weight || '') + '" placeholder="e.g. 65"></div>' +
      '<div><label for="rider-exp-' + n + '">Riding experience</label><select id="rider-exp-' + n + '" data-rider="experience" required><option value="">Select experience</option>' + select + '</select></div>' +
      '</div><div class="rental-options"><label><input type="checkbox" data-rider="helmet"' + (data.helmet ? ' checked' : '') + '> Helmet rental <span>+RM15</span></label>' +
      '</div>' +
      '</section>';
  }

  function updateSummary() {
    const riders = currentRiders();
    const helmetCount = riders.filter(r => r.helmet).length;
    const base = riders.length * prices[serviceInput.value];
    const club = serviceInput.value.startsWith("club-");
    document.getElementById("clubOffer").hidden = !club;
    join.disabled = !club;
    if (!club) join.checked = false;
    const total = base + helmetCount * 15 + (join.checked ? 60 : 0);
    annualSummary.hidden = !join.checked;
    annualSummary.textContent = join.checked ? "Includes RM60 membership today. RM60 renews annually until cancelled." : "";
    submit.textContent = join.checked ? "Review package and annual subscription" : "Review booking and continue to Stripe";
    document.getElementById("bookingTotal").textContent = currency.format(total) + " total";
    document.getElementById("paxPriceText").textContent = riders.length + " rider(s) × " + labels[serviceInput.value] +
      " · " + currency.format(base);
    document.getElementById("rentalPriceText").textContent =
      "Helmets: " + helmetCount + " × RM15 (first visit)";
    document.getElementById("calculatedTotal").value = String(total);
    riderJsonInput.value = JSON.stringify(riders);

  }

  function render() {
    const previous = currentRiders();
    const desired = Number(paxInput.value);
    const count = Number.isInteger(desired) ? Math.max(1, Math.min(maxRiders, desired)) : 1;
    paxInput.value = String(count);
    container.innerHTML = Array.from({length: count}, (_, i) =>
      riderCard(i, previous[i] || {})).join("");
    updateSummary();
  }
  join.addEventListener("change", updateSummary);
  paxInput.addEventListener("change", render);
  container.addEventListener("input", updateSummary);
  container.addEventListener("change", updateSummary);
  serviceInput.addEventListener("change", () => {
    updateSummary();
  });

  form.addEventListener("submit", event => {
    message.textContent = "";
    if (!form.checkValidity()) {
      event.preventDefault();
      form.reportValidity();
      return;
    }
    const riders = currentRiders();
    if (join.checked && (riders.length !== 1 || riders[0].email !== document.getElementById("bookingEmail").value.trim().toLowerCase())) {
      event.preventDefault();
      message.textContent = "To join, check out one rider at a time and use the same receipt and student email.";
      return;
    }
    if (new Set(riders.map(r=>r.email)).size !== riders.length) {
      event.preventDefault();
      message.textContent = "Each rider needs a separate email address for student login.";
      return;
    }
    if (riders.length !== Number(paxInput.value) || riders.some(r =>
      !r.name || !/^\+?[0-9 ()-]{7,24}$/.test(r.phone) ||
      !Number.isFinite(Number(r.weight)) || Number(r.weight) < 20 ||
      Number(r.weight) > 250 || !r.experience)) {
      event.preventDefault();
      message.textContent = "Please complete the details for every rider.";
      return;
    }
    if (form.querySelector('[name="flowerpot"]').value.trim()) {
      event.preventDefault();
      message.textContent = "Unable to submit this booking.";
      return;
    }
    const endpoint = form.action;
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/?#]+\/exec$/.test(endpoint)) {
      event.preventDefault();
      message.textContent = "Secure checkout is not configured yet. Please call +60 19-258 4291 to book.";
      return;
    }
    updateSummary();
    submit.disabled = true;
    submit.textContent = "Preparing secure checkout…";
    message.textContent = "Saving rider details and preparing your Stripe payment.";
  });
  const requested = new URLSearchParams(window.location.search).get("service");
  if (Object.prototype.hasOwnProperty.call(prices, requested)) serviceInput.value = requested;
  render();
})();

